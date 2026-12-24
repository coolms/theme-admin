import { type Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { KeyboardScopeService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import {
    AddElementCommand, bpmnLiteModelToJson, emptyBpmnLiteModel,
    type BpmnElement, type BpmnLiteEditor, type BpmnLiteModel,
} from '@coolms/designer/bpmn-lite';
import { emptyDecisionTable, writeDmnXml, type DmnTableEditor } from '@coolms/designer/dmn-table';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DesignerI18nService } from './designer-i18n.service';
import { DesignerService } from './designer.service';
import { DmnEditorPage } from './dmn-editor.page';

/**
 * Someone else saved the draft first, and Reload shows theirs. Undo and Redo have nothing left to do then: a step of
 * the draft shown before would put a part of it into theirs, and the page would call the mixture saved.
 */
describe('Designer pages: after Reload, undo and redo bring nothing back', () => {
    interface Stack { undo(): boolean; redo(): boolean; readonly canUndo: boolean; readonly canRedo: boolean }
    interface Page { isLoading(): boolean; dirty(): boolean; reloadAfterConflict(): void }

    let workflow: string;
    let decision: string;
    let routeKey: string;

    const task = (id: string): BpmnElement =>
        ({ id, type: 'task', position: { x: 100, y: 100 }, size: { width: 100, height: 80 } });
    const flowOf = (id: string): BpmnLiteModel => ({ ...emptyBpmnLiteModel('claim'), elements: [task(id)] });

    beforeEach(() => {
        workflow = bpmnLiteModelToJson(flowOf('mine'));
        decision = writeDmnXml(emptyDecisionTable('mine'));
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                {
                    provide: ActivatedRoute,
                    useValue: {
                        snapshot: {
                            get paramMap() { return convertToParamMap({ key: routeKey }); },
                            queryParamMap: convertToParamMap({}),
                        },
                    },
                },
                {
                    provide: DesignerService,
                    useValue: {
                        getWorkflowDraft: () =>
                            of({ definitionKey: 'claim', body: workflow, lastModifiedAt: '', contentHash: 'w1' }),
                        listWorkflowHandlers: () => of([]),
                        listForms: () => of([]),
                        listDecisions: () => of([]),
                        getDraft: () => of({ xml: decision, version: 'd1' }),
                    },
                },
                {
                    provide: ElevationService,
                    useValue: {
                        refresh: () => of({ elevated: true, mayElevate: true }),
                        offerFor: () => of(true),
                        elevated: () => true,
                    },
                },
                {
                    provide: DesignerI18nService,
                    useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k },
                },
                {
                    provide: ToastService,
                    useValue: { success: () => undefined, error: () => undefined, info: () => undefined },
                },
                {
                    provide: UserPreferencesService,
                    useValue: { getPanelState: () => null, setPanelState: () => undefined },
                },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
    });

    async function read(f: ComponentFixture<unknown>): Promise<void> {
        const page = f.componentInstance as Page;
        // The first turn lets a read that was just asked for begin.
        await new Promise(r => setTimeout(r, 0));
        for (let i = 0; i < 200 && page.isLoading(); i++) await new Promise(r => setTimeout(r, 5));
        f.detectChanges();
        expect(page.isLoading(), 'the draft is read').toBe(false);
    }

    async function open<T>(type: Type<T>, key: string): Promise<ComponentFixture<T>> {
        routeKey = key;
        const f = TestBed.createComponent(type);
        f.detectChanges();
        await read(f);
        return f;
    }

    /** Both steps, as the keyboard and the toolbar take them: whether there is one or not. */
    function undoAndRedo(stack: Stack): void {
        expect([stack.canUndo, stack.canRedo], 'nothing to undo or redo').toEqual([false, false]);
        stack.undo();
        stack.redo();
    }

    it('workflow', async () => {
        const f = await open(BpmnEditorPage, 'claim');
        const page = f.componentInstance as unknown as Page & { bpmnEditor: BpmnLiteEditor };
        const editor = page.bpmnEditor;
        editor.commandStack.execute(new AddElementCommand(editor, task('added')));
        expect(page.dirty()).toBe(true);
        expect(editor.state.elements.map(e => e.id)).toEqual(['mine', 'added']);

        workflow = bpmnLiteModelToJson(flowOf('theirs'));
        page.reloadAfterConflict();
        await read(f);

        undoAndRedo(editor.commandStack);
        expect(editor.state.elements.map(e => e.id)).toEqual(['theirs']);
        expect(page.dirty(), 'as read').toBe(false);
    });

    it('decision table', async () => {
        const f = await open(DmnEditorPage, 'discount');
        const page = f.componentInstance as unknown as Page & {
            tableEditor: DmnTableEditor;
            editor: { commands: Stack };
        };
        const name = (f.nativeElement as HTMLElement)
            .querySelector<HTMLInputElement>('.coolms-designer__dmn-table-header-field input')!;
        name.value = 'renamed';
        name.dispatchEvent(new Event('change', { bubbles: true }));
        expect(page.tableEditor.state.name).toBe('renamed');
        expect(page.dirty()).toBe(true);

        decision = writeDmnXml(emptyDecisionTable('theirs'));
        page.reloadAfterConflict();
        await read(f);

        undoAndRedo(page.editor.commands);
        expect(page.tableEditor.state.name).toBe('theirs');
        expect(page.dirty(), 'as read').toBe(false);
    });

    // Nothing is in the draft now: the table shown before is not either, and Save would write it over the blank one.
    it.each([
        ['an empty file', ''],
        ['a decision not written yet', '<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/"/>'],
    ])('decision table, theirs is %s', async (_, theirs) => {
        const f = await open(DmnEditorPage, 'discount');
        const page = f.componentInstance as unknown as Page & {
            tableEditor: DmnTableEditor;
            editor: { commands: Stack };
        };
        expect(page.tableEditor.state.name).toBe('mine');
        const name = (f.nativeElement as HTMLElement)
            .querySelector<HTMLInputElement>('.coolms-designer__dmn-table-header-field input')!;
        name.value = 'renamed';
        name.dispatchEvent(new Event('change', { bubbles: true }));

        decision = theirs;
        page.reloadAfterConflict();
        await read(f);

        undoAndRedo(page.editor.commands);
        expect(page.tableEditor.state).toEqual(emptyDecisionTable());
        expect(page.dirty(), 'as read').toBe(false);
    });
});
