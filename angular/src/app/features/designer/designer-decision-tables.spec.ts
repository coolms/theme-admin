import { vi } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { of, throwError, type Observable } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { KeyboardScopeService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { bpmnLiteModelToJson, emptyBpmnLiteModel } from '@coolms/designer/bpmn-lite';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { decisionChoices, DesignerService } from './designer.service';
import { DesignerI18nService } from './designer-i18n.service';

/** A service task's decision-table picker lists the tables a workflow author may call, from the list kept for authors. */
describe('DesignerService -- the decision tables a service task may call', () => {
    it('asks the authors\' list, GET /api/v1/workflow/decisions, and nothing else', () => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } }],
        });
        const http = TestBed.inject(HttpTestingController);
        let rows: unknown;
        TestBed.inject(DesignerService).listDecisions().subscribe((answer) => (rows = answer.member));

        http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/workflow/decisions')
            .flush({ member: [{ key: 'larkwell.expense_route', label: 'Expense route' }] });
        http.verify();
        expect(rows).toEqual([{ key: 'larkwell.expense_route', label: 'Expense route' }]);
    });

    it('offers each table by its key, shows its name, and leaves out a row without a key', () => {
        expect(decisionChoices([
            { key: 'larkwell.expense_route', label: 'Expense route' },
            { key: 'larkwell.contract_route', label: '' },
            { key: '', label: 'Nameless' },
        ])).toEqual([
            { id: 'larkwell.expense_route', label: 'Expense route', description: 'larkwell.expense_route' },
            { id: 'larkwell.contract_route', label: 'larkwell.contract_route', description: 'larkwell.contract_route' },
        ]);
    });
});

/** The workflow page fills the picker from that list; a list it may not read leaves the picker empty, nothing else. */
describe('Workflow designer page -- the decision-table picker', () => {
    function configure(decisions: Observable<unknown>): void {
        const designer = {
            getWorkflowDraft: vi.fn().mockReturnValue(of({
                body: bpmnLiteModelToJson(emptyBpmnLiteModel('claim')), lastModifiedAt: null, latestVersionSource: null, moduleLock: false,
            })),
            saveWorkflowDraft: vi.fn().mockReturnValue(of({ lastModifiedAt: null })),
            deployWorkflow: vi.fn().mockReturnValue(of({ version: 2 })),
            listWorkflowHandlers: vi.fn().mockReturnValue(of({ member: [] })),
            listForms: vi.fn().mockReturnValue(of({ member: [] })),
            listDecisions: vi.fn().mockReturnValue(decisions),
        };
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
                { provide: DesignerService, useValue: designer },
                { provide: ElevationService, useValue: { refresh: () => of({ elevated: true, mayElevate: true }), offerFor: () => of(true), elevated: () => true } },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                { provide: DesignerI18nService, useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k } },
                { provide: ToastService, useValue: { success: () => undefined, error: vi.fn(), info: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPanelState: () => null, setPanelState: () => undefined } },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
    }

    async function page(): Promise<ComponentFixture<BpmnEditorPage>> {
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

    type WithXRefs = { xrefs?: { query(scope: string): ReadonlyArray<{ id: string; label: string }> } };

    it('registers the deployed tables under workflow.decisions', async () => {
        configure(of({ member: [{ key: 'larkwell.expense_route', label: 'Expense route' }] }));
        const f = await page();

        const xrefs = (f.componentInstance as unknown as WithXRefs).xrefs;
        expect(xrefs?.query('workflow.decisions').map(item => item.id)).toEqual(['larkwell.expense_route']);
    });

    it('a list it may not read leaves the picker empty and raises nothing', async () => {
        configure(throwError(() => new Error('403')));
        const f = await page();

        const xrefs = (f.componentInstance as unknown as WithXRefs).xrefs;
        expect(xrefs?.query('workflow.decisions')).toEqual([]);
        expect(TestBed.inject(ToastService).error).not.toHaveBeenCalled();
    });
});
