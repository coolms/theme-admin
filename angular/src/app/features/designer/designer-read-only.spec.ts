import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError, type Observable } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { ConfirmDialogService, KeyboardScopeService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { bpmnLiteModelToJson, emptyBpmnLiteModel } from '@coolms/designer/bpmn-lite';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import type { DefinitionCatalogDto } from '../definitions/definitions.types';
import { DesignerService } from './designer.service';
import { DesignerI18nService } from './designer-i18n.service';

/**
 * What the workflow designer shows when it cannot be changed (the product owner, 2026-12-11): when nothing could be
 * read, only the reason and the way forward, no editor; a person who may read but not change reads it, told why, and
 * is offered elevation when starting to change it; a deployed version says it is view-only and offers a new draft
 * from it, asking once when that replaces a draft; a retired workflow says so with no action; the footer and the
 * banner speak from the same answer. The page is built for real, the canvas included; only the server is stubbed.
 */
describe('Workflow designer -- what cannot be changed says why', () => {
    let designer: { [k: string]: jasmine.Spy };
    let confirm: { open: jasmine.Spy };
    let offerFor: jasmine.Spy;

    const body = bpmnLiteModelToJson(emptyBpmnLiteModel('claim'));
    const elevationRefusal = () => throwError(() => new HttpErrorResponse({
        status: 403, statusText: 'Forbidden', headers: new HttpHeaders({ 'X-Elevation-Required': '1' }),
        error: { detail: 'This needs an elevated session. Elevate, then try again.' },
    }));

    function configure(opts: {
        elevated?: boolean; mayElevate?: boolean; row?: DefinitionCatalogDto | null;
        version?: Observable<unknown>; yes?: boolean;
    } = {}): void {
        designer = {
            getWorkflowDraft: jasmine.createSpy('getWorkflowDraft').and.returnValue(of({ body, lastModifiedAt: null, latestVersionSource: null, moduleLock: false })),
            getWorkflowVersion: jasmine.createSpy('getWorkflowVersion').and.returnValue(opts.version ?? of({ body, deployedAt: null })),
            saveWorkflowDraft: jasmine.createSpy('saveWorkflowDraft').and.returnValue(of({ lastModifiedAt: null })),
            deployWorkflow: jasmine.createSpy('deployWorkflow').and.returnValue(of({ version: 4 })),
            discardDraft: jasmine.createSpy('discardDraft').and.returnValue(of(undefined)),
            listWorkflowHandlers: jasmine.createSpy('listWorkflowHandlers').and.returnValue(of([])),
            listForms: jasmine.createSpy('listForms').and.returnValue(of([])),
        };
        confirm = { open: jasmine.createSpy('open').and.returnValue(of(opts.yes ?? true)) };
        const state = { elevated: opts.elevated ?? true, mayElevate: opts.mayElevate ?? true };
        offerFor = jasmine.createSpy('offerFor').and.callFake(() => { state.elevated = true; return of(true); });
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
                { provide: DesignerService, useValue: designer },
                { provide: ElevationService, useValue: { refresh: () => of({ ...state }), offerFor, elevated: () => state.elevated } },
                { provide: ConfirmDialogService, useValue: confirm },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(opts.row ?? null) } },
                { provide: DesignerI18nService, useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined, info: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPanelState: () => null, setPanelState: () => undefined } },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
    }

    async function page(version: number | null = null): Promise<ComponentFixture<BpmnEditorPage>> {
        const f = TestBed.createComponent(BpmnEditorPage);
        f.componentRef.setInput('key', 'claim');
        f.componentRef.setInput('embedded', true);
        f.componentRef.setInput('version', version);
        f.detectChanges();
        for (let i = 0; i < 200 && f.componentInstance.isLoading(); i++) {
            await new Promise(r => setTimeout(r, 5));
        }
        await new Promise(r => setTimeout(r, 5));
        f.detectChanges();
        return f;
    }

    const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
    const chromeHidden = (f: ComponentFixture<unknown>) => el(f).querySelector('.bpmn-editor-page__chrome')?.classList.contains('d-none') ?? false;
    const line = (f: ComponentFixture<unknown>) => el(f).querySelector('[data-test="read-only"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const action = (f: ComponentFixture<unknown>) => el(f).querySelector<HTMLButtonElement>('[data-test="read-only-action"]');
    const footer = (f: ComponentFixture<unknown>) => el(f).querySelector('app-designer-action-footer')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const settle = async (f: ComponentFixture<unknown>) => { for (let i = 0; i < 10; i++) await Promise.resolve(); f.detectChanges(); };

    it('a version that could not be read: only the reason, in a sentence, and no editor under it', async () => {
        configure({ version: elevationRefusal(), row: { latestVersion: 3, draftState: 'older_draft' } });
        const f = await page(3);
        expect(f.componentInstance.loadError()).toMatch(/^Version 3 of this workflow could not be opened\. [A-Z].+\.$/);
        expect(chromeHidden(f)).withContext('no canvas, toolbar, palette or properties').toBeTrue();
        expect(line(f)).toBeNull();
    });

    it('a person who may read but not change: read only, told why, Save and Deploy absent; Edit elevates, then the draft opens', async () => {
        configure({ elevated: false, mayElevate: true, row: { latestVersion: 3, draftState: 'none' } });
        const f = await page();
        expect(chromeHidden(f)).toBeFalse();
        expect(line(f)).toBe('You can read this workflow. Changing it needs an elevated session.Edit');
        expect(footer(f)).not.toContain('Save');
        expect(footer(f)).not.toContain('Deploy');
        expect(el(f).querySelector('.coolms-designer__palette-rail')).withContext('no palette while read only').toBeNull();
        expect(offerFor).not.toHaveBeenCalled();

        const opened = jasmine.createSpy('editDraft');
        f.componentInstance.editDraft.subscribe(opened);
        action(f)!.click();
        await settle(f);
        expect(offerFor).toHaveBeenCalledTimes(1);
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('the control: an elevated session opens the draft to edit, with no line and with Save and Deploy', async () => {
        configure({ elevated: true, row: { latestVersion: 3, draftState: 'none' } });
        const f = await page();
        expect(line(f)).toBeNull();
        expect(footer(f)).toContain('Save');
        expect(footer(f)).toContain('Deploy');
        expect(el(f).querySelector('.coolms-designer__palette-rail')).withContext('the palette, as an editor has').not.toBeNull();
    });

    it('an account that cannot elevate opens the draft as before; the server answers its first change', async () => {
        configure({ elevated: false, mayElevate: false, row: { latestVersion: 3, draftState: 'none' } });
        const f = await page();
        expect(line(f)).toBeNull();
        expect(footer(f)).toContain('Save');
    });

    it('the deployed version: says it is view-only, and a new draft from it replaces the older draft, asked once', async () => {
        configure({ row: { latestVersion: 3, draftState: 'older_draft', draftBaseVersion: 1 } });
        const f = await page(3);
        expect(line(f)).toBe('This is version 3 as deployed. A deployed version cannot be changed; editing starts a new draft from it.New draft from version 3');
        expect(footer(f)).toContain('Deployed v3');
        expect(footer(f)).not.toContain('Not deployed');

        const opened = jasmine.createSpy('editDraft');
        f.componentInstance.editDraft.subscribe(opened);
        action(f)!.click();
        await settle(f);
        expect(confirm.open).toHaveBeenCalledOnceWith(jasmine.objectContaining({
            title: 'Start a new draft from version 3?',
            message: 'This replaces the older draft, made from version 1, and its changes are lost.',
            danger: true,
        }));
        expect(designer['discardDraft']).toHaveBeenCalledWith('workflows', 'claim');
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('a new draft answered No: nothing is sent and the version stays', async () => {
        configure({ row: { latestVersion: 3, draftState: 'changes_not_deployed' }, yes: false });
        const f = await page(3);
        const opened = jasmine.createSpy('editDraft');
        f.componentInstance.editDraft.subscribe(opened);
        action(f)!.click();
        await settle(f);
        expect(designer['discardDraft']).not.toHaveBeenCalled();
        expect(opened).not.toHaveBeenCalled();
    });

    it('with no draft of its own: the new draft opens without asking or discarding', async () => {
        configure({ row: { latestVersion: 3, draftState: 'none' } });
        const f = await page(3);
        const opened = jasmine.createSpy('editDraft');
        f.componentInstance.editDraft.subscribe(opened);
        action(f)!.click();
        await settle(f);
        expect(confirm.open).not.toHaveBeenCalled();
        expect(designer['discardDraft']).not.toHaveBeenCalled();
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('a version a module shipped: view-only, and an editable copy in place of a new draft', async () => {
        configure({ row: { latestVersion: 4, latestVersionSource: 'contributor', hasDraft: false, draftState: 'none' } });
        designer['forkWorkflowToVfs'] = jasmine.createSpy('forkWorkflowToVfs').and.returnValue(of({}));
        const f = await page(4);
        expect(line(f)).toBe('This is version 4, as shipped by a module. It cannot be changed here; make an editable copy to change it.Make an editable copy');
        const opened = jasmine.createSpy('editDraft');
        f.componentInstance.editDraft.subscribe(opened);
        action(f)!.click();
        await settle(f);
        expect(designer['forkWorkflowToVfs']).toHaveBeenCalledOnceWith('claim');
        expect(designer['discardDraft']).not.toHaveBeenCalled();
        expect(opened).toHaveBeenCalledTimes(1);
    });

    it('a version a module shipped, with a copy made before: view-only, no action', async () => {
        configure({ row: { latestVersion: 3, latestVersionSource: 'contributor', hasDraft: true, draftState: 'older_draft' } });
        const f = await page(3);
        expect(line(f)).toBe('This is version 3, as shipped by a module. It cannot be changed here; your editable copy is kept as a draft.');
        expect(action(f)).toBeNull();
    });

    it('an older version than the one deployed: view-only, and no new draft from it', async () => {
        configure({ row: { latestVersion: 3, draftState: 'none' } });
        const f = await page(2);
        expect(line(f)).toBe('This is version 2 as deployed. A deployed version cannot be changed.');
        expect(action(f)).toBeNull();
    });

    it('a retired workflow: says so, and offers no action', async () => {
        configure({ row: { latestVersion: 3, draftState: 'none', retiredAt: '2026-12-01T10:00:00Z' } });
        const f = await page(3);
        expect(line(f)).toBe('This workflow is retired, so it cannot be edited. Restore it on the Definitions page to edit it.');
        expect(action(f)).toBeNull();
    });

    it('the footer never says "not deployed" before the catalog has answered', async () => {
        configure({ row: null });
        const f = await page();
        expect(footer(f)).not.toContain('Not deployed');
        expect(footer(f)).not.toContain('not deployed');
    });
});
