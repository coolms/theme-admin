import { vi } from 'vitest';
import { Dialog } from '@angular/cdk/dialog';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { of, throwError, type Observable } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import {
    CmsFilePickerDialogComponent, KeyboardScopeService, ToastService, UnsavedChangesService, VfsTreeService,
    type FilePickerDialogData, type VfsNodeDto,
} from '@coolms/ui-angular';
import { bpmnLiteModelToJson, type ActionSetting, type BpmnLiteEditor } from '@coolms/designer/bpmn-lite';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { DesignerService, type WorkflowHandlerEntry } from './designer.service';
import { DesignerI18nService } from './designer-i18n.service';
import { ActionFormHost } from './shared/action-form-host';
import { declaredActionsOf, stepRefusalsOf } from './shared/declared-actions';
import { FolderDialogComponent } from './shared/folder-dialog.component';

const LETTER: WorkflowHandlerEntry = {
    key: 'print:letter',
    label: 'Print a letter',
    group: 'Post',
    icon: 'bi-envelope',
    settings: [{ name: 'form', label: 'Form', kind: 'file', required: true, extensions: ['tpl'] }],
    outputs: [{ name: 'letterId', label: 'Letter' }],
};

function refusal(body: unknown, status = 422): HttpErrorResponse {
    return new HttpErrorResponse({ status, error: body });
}

const REFUSED = refusal({
    type: '/errors/workflow/step-refused',
    status: 422,
    detail: '1 step cannot go live.',
    refusals: [{ elementId: 'letter', message: 'The form of this step is not there any more.' }],
});

describe('What the list of actions declares', () => {
    it('is an action with a form where settings are given, and nothing where they are not', () => {
        const actions = declaredActionsOf([{ key: 'other', label: 'other' }, LETTER]);
        expect(actions).toEqual([{
            key: 'print:letter', label: 'Print a letter', group: 'Post', iconClass: 'bi bi-envelope',
            settings: LETTER.settings, outputs: LETTER.outputs,
        }]);
    });

    it('takes only a name of the icon font as an icon', () => {
        expect(declaredActionsOf([{ ...LETTER, icon: 'bi-x" onclick="' }])[0]?.iconClass).toBeUndefined();
    });
});

describe('The steps a deploy refuses', () => {
    it('are read from the declared refusal alone', () => {
        expect(stepRefusalsOf(REFUSED)).toEqual([{ elementId: 'letter', message: 'The form of this step is not there any more.' }]);
        expect(stepRefusalsOf(refusal({ type: '/errors/other', refusals: [{ elementId: 'a', message: 'b' }] }))).toBeNull();
        expect(stepRefusalsOf(refusal({ type: '/errors/workflow/step-refused' }))).toBeNull();
        expect(stepRefusalsOf(refusal({ error: 'No start event.' }, 400))).toBeNull();
        expect(stepRefusalsOf(new Error('x'))).toBeNull();
    });
});

describe('What the form of an action asks the admin', () => {
    const file: ActionSetting = LETTER.settings![0]!;
    const folder: ActionSetting = { name: 'shelf', label: 'Shelf', kind: 'folder' };
    const node = (name: string, id = 'n1') => ({ id, name, path: `/docs/${name}` }) as VfsNodeDto;
    const open = vi.fn();
    const resolvePath = vi.fn();
    let host: ActionFormHost;
    let http: HttpTestingController;

    beforeEach(() => {
        open.mockReset();
        resolvePath.mockReset();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(),
                { provide: Dialog, useValue: { open } },
                { provide: VfsTreeService, useValue: { resolvePath } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/own/v1' }) } },
            ],
        });
        host = TestBed.inject(ActionFormHost);
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    it('keeps the id of the file chosen, and offers only files that fit', async () => {
        open.mockReturnValue({ closed: of(['/docs/Reminder.tpl']) });
        resolvePath.mockReturnValue(of(node('Reminder.tpl', '7')));
        expect(await host.choose(file, '')).toEqual({ value: '7', label: 'Reminder.tpl' });
        expect(open.mock.calls[0]?.[0]).toBe(CmsFilePickerDialogComponent);
        const { data } = open.mock.calls[0]?.[1] as { data: FilePickerDialogData };
        expect(data.selectableWhen?.(node('Reminder.TPL'))).toBe(true);
        expect(data.selectableWhen?.(node('tpl'))).toBe(false);
    });

    it.each([[undefined], [[]]])('changes nothing when no file was chosen: %s', async (picked) => {
        open.mockReturnValue({ closed: of(picked) });
        expect(await host.choose(file, '7')).toBeNull();
        expect(resolvePath).not.toHaveBeenCalled();
    });

    it('keeps the path of the folder chosen, starting from the one kept', async () => {
        open.mockReturnValue({ closed: of('/docs') });
        expect(await host.choose(folder, '/old')).toEqual({ value: '/docs', label: '/docs' });
        expect(open).toHaveBeenCalledWith(FolderDialogComponent, { data: { title: 'Choose: Shelf', value: '/old' } });
        expect(await host.describe(folder, '/docs')).toBe('/docs');
    });

    it.each([
        ['/offers/{var:customer}', '/offers'], ['/offers/For {var:customer}/2027', '/offers'],
        ['/{var:customer}', ''], ['{var:folder}', ''], ['', ''],
    ])('opens the folders at the part before a process value: %s', async (typed, opened) => {
        open.mockReturnValue({ closed: of(undefined) });
        expect(await host.choose(folder, typed)).toBeNull();
        expect(open).toHaveBeenCalledWith(FolderDialogComponent, { data: { title: 'Choose: Shelf', value: opened } });
    });

    it('says the name of a kept file, and nothing of one it cannot see', async () => {
        const known = host.describe(file, '7');
        http.expectOne('/own/v1/vfs/files/7/place').flush({ entry: { name: 'Reminder.tpl' } });
        expect(await known).toBe('Reminder.tpl');
        const unknown = host.describe(file, '8');
        http.expectOne('/own/v1/vfs/files/8/place').flush({}, { status: 404, statusText: 'Not Found' });
        expect(await unknown).toBeNull();
    });

    it('lists the fields at the address, each once', async () => {
        const read = host.fieldsAt('/api/v1/forms/7/fields');
        http.expectOne('/api/v1/forms/7/fields').flush({
            groups: [{ fields: [{ name: 'customer', label: 'Customer' }, { name: 'sum', label: '' }] }, { fields: [{ name: 'customer', label: 'Again' }] }],
        });
        expect(await read).toEqual({ fields: [{ name: 'customer', label: 'Customer' }, { name: 'sum', label: 'sum' }] });
    });

    it('says why there are none', async () => {
        const read = host.fieldsAt('/api/v1/forms/7/fields');
        http.expectOne('/api/v1/forms/7/fields')
            .flush({ type: '/errors/forbidden', detail: 'You may not read this form.' }, { status: 403, statusText: 'Forbidden' });
        const { fields, note } = await read;
        expect(fields).toEqual([]);
        expect(note).toContain('Fields can be added by name.');
    });

    it.each([
        'https://elsewhere.example.test/api/v1/x', '//elsewhere.example.test/api/x', `${location.origin}/api/v1/x`, '/admin', 'api/v1/x',
        '/api/../', '/api/../x', '/api/v1/forms/../fields', '/api/v1/../../x', '/api/v1/%2e%2e/x', '/api/v1/./x', '/api/\\..\\x', '/api/v1/x#y',
    ])(
        'asks no address outside this server\'s API: %s',
        async (address) => expect((await host.fieldsAt(address)).fields).toEqual([]),
    );
});

describe('The process editor with an action that declares a form', () => {
    const elements = [{
        id: 'letter', type: 'task', variant: 'serviceTask', label: 'Send the letter', implementation: 'print:letter',
        position: { x: 10, y: 10 }, size: { width: 100, height: 80 },
    }];

    async function page(deploy: Observable<unknown> = of({ version: 2 })): Promise<ComponentFixture<BpmnEditorPage>> {
        const body = bpmnLiteModelToJson({ processId: 'claim', elements, flows: [] } as Parameters<typeof bpmnLiteModelToJson>[0]);
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
                { provide: DesignerService, useValue: {
                    getWorkflowDraft: () => of({ body, lastModifiedAt: null, latestVersionSource: null, moduleLock: false }),
                    saveWorkflowDraft: () => of({ lastModifiedAt: null }),
                    deployWorkflow: () => deploy,
                    listWorkflowHandlers: () => of({ member: [LETTER] }),
                    listForms: () => of({ member: [] }),
                    listDecisions: () => of({ member: [] }),
                } },
                { provide: ActionFormHost, useValue: {} },
                { provide: ElevationService, useValue: { refresh: () => of({ elevated: true, mayElevate: true }), offerFor: () => of(true), elevated: () => true } },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                { provide: DesignerI18nService, useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k } },
                { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), info: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPanelState: () => null, setPanelState: () => undefined } },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
        const f = TestBed.createComponent(BpmnEditorPage);
        f.componentRef.setInput('key', 'claim');
        f.detectChanges();
        for (let i = 0; i < 200 && f.componentInstance.isLoading(); i++) {
            await new Promise(r => setTimeout(r, 5));
        }
        await new Promise(r => setTimeout(r, 0));
        f.detectChanges();
        return f;
    }

    const root = (f: ComponentFixture<BpmnEditorPage>) => f.nativeElement as HTMLElement;
    const inside = (f: ComponentFixture<BpmnEditorPage>) =>
        f.componentInstance as unknown as {
            bpmnEditor: BpmnLiteEditor;
            shellEditor: { canvasGroup: SVGGElement; viewport: { state: { panY: number; zoom: number }; panBy(dx: number, dy: number): void } };
            onDeploy(): Promise<void>;
        };

    it('has a tile for it under its group, and its fields on the step', async () => {
        const f = await page();
        expect(root(f).querySelector('.coolms-designer__palette-group')?.textContent).toBe('Post');
        expect(root(f).querySelector('[data-palette-item="action:print:letter"]')).not.toBeNull();
        inside(f).bpmnEditor.selection.select({ kind: 'element', id: 'letter' });
        expect(root(f).querySelector('[data-field-key="input:form"]')).not.toBeNull();
        expect(root(f).querySelector('[data-field-key="output:letterId"]')).not.toBeNull();
    });

    it('names a refused step with the reason, and its name opens the step', async () => {
        const f = await page(throwError(() => REFUSED));
        await inside(f).onDeploy();
        f.detectChanges();
        const line = root(f).querySelector('app-refused-steps li');
        expect(line?.textContent).toContain('Send the letter');
        expect(line?.textContent).toContain('The form of this step is not there any more.');
        expect(TestBed.inject(ToastService).error).not.toHaveBeenCalled();

        line!.querySelector('button')!.click();
        expect(inside(f).bpmnEditor.selection.target).toEqual({ kind: 'element', id: 'letter' });
    });

    it('brings a step that stands out of sight into view when its name is chosen', async () => {
        const f = await page(throwError(() => REFUSED));
        const { shellEditor } = inside(f);
        const svg = shellEditor.canvasGroup.ownerSVGElement!;
        vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ width: 800, height: 400 } as DOMRect);
        shellEditor.viewport.panBy(0, -5000);
        await inside(f).onDeploy();
        f.detectChanges();
        root(f).querySelector<HTMLButtonElement>('app-refused-steps li button')!.click();
        const { panY, zoom } = shellEditor.viewport.state;
        const top = elements[0]!.position.y * zoom + panY;
        expect(top).toBeGreaterThan(0);
        expect(top + elements[0]!.size.height * zoom).toBeLessThan(400);
    });

    it('says nothing of the last refusal when the next deploy cannot save', async () => {
        const f = await page(throwError(() => REFUSED));
        await inside(f).onDeploy();
        TestBed.inject(DesignerService).saveWorkflowDraft = () => throwError(() => refusal({ detail: 'Not now.' }, 503));
        await inside(f).onDeploy();
        f.detectChanges();
        expect(root(f).querySelector('app-refused-steps')).toBeNull();
    });

    it('any other refusal is said as before', async () => {
        const f = await page(throwError(() => refusal({ error: 'No start event.' }, 400)));
        await inside(f).onDeploy();
        f.detectChanges();
        expect(root(f).querySelector('app-refused-steps')).toBeNull();
        expect(TestBed.inject(ToastService).error).toHaveBeenCalledWith('Deploy failed: No start event.');
    });
});
