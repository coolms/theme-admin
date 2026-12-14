import { vi } from 'vitest';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { of, throwError } from 'rxjs';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { KeyboardScopeService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { BpmnEditorPage } from './bpmn-editor.page';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { DesignerService } from './designer.service';
import { DesignerI18nService } from './designer-i18n.service';

/** A workflow named in New: the name goes with the save that makes it, and with no other. */
describe('DesignerService -- a new workflow\'s name', () => {
    it('sends the name with the save that makes the workflow, and leaves it out otherwise', () => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } }],
        });
        const http = TestBed.inject(HttpTestingController);
        const designer = TestBed.inject(DesignerService);

        designer.saveWorkflowDraft('expense_approval', '{}', null, 'Expense approval').subscribe();
        const first = http.expectOne((r) => r.method === 'PUT' && r.url === '/api/v1/workflows/expense_approval/draft');
        expect(first.request.body).toEqual({ body: '{}', name: 'Expense approval' });
        expect(first.request.headers.get('If-None-Match')).toBe('*');
        first.flush({ contentHash: 'h1', lastModifiedAt: null });

        designer.saveWorkflowDraft('expense_approval', '{}', 'h1').subscribe();
        const later = http.expectOne((r) => r.method === 'PUT');
        expect(later.request.body).toEqual({ body: '{}' });
        later.flush({ contentHash: 'h2', lastModifiedAt: null });
        http.verify();
    });
});

describe('Workflow designer page -- a new workflow named in New', () => {
    let save: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        save = vi.fn().mockReturnValue(of({ contentHash: 'h1', lastModifiedAt: '2026-12-14T06:00:00Z' }));
        const designer = {
            getWorkflowDraft: vi.fn().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 404, statusText: 'Not Found' }))),
            saveWorkflowDraft: save,
            deployWorkflow: vi.fn().mockReturnValue(of({ version: 1 })),
            listWorkflowHandlers: vi.fn().mockReturnValue(of({ member: [] })),
            listForms: vi.fn().mockReturnValue(of({ member: [] })),
            listDecisions: vi.fn().mockReturnValue(of({ member: [] })),
        };
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } } },
                { provide: DesignerService, useValue: designer },
                { provide: ElevationService, useValue: { refresh: () => of({ elevated: true, mayElevate: true }), offerFor: () => of(true), elevated: () => true } },
                { provide: DefinitionsApiService, useValue: { catalogRow: () => of(null) } },
                { provide: DesignerI18nService, useValue: { ensureLoaded: () => Promise.resolve(), translate: (k: string) => k } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined, info: () => undefined } },
                { provide: UserPreferencesService, useValue: { getPanelState: () => null, setPanelState: () => undefined } },
                { provide: UnsavedChangesService, useValue: { watch: () => () => undefined } },
                { provide: KeyboardScopeService, useValue: { bind: () => () => undefined } },
            ],
        });
    });

    async function page(name: string | null): Promise<ComponentFixture<BpmnEditorPage>> {
        const f = TestBed.createComponent(BpmnEditorPage);
        f.componentRef.setInput('key', 'expense_approval');
        f.componentRef.setInput('newName', name);
        f.detectChanges();
        for (let i = 0; i < 200 && f.componentInstance.isLoading(); i++) {
            await new Promise(r => setTimeout(r, 5));
        }
        f.detectChanges();
        return f;
    }

    type Saving = { title(): string; onSave(): Promise<void> };

    it('shows the name before anything is saved, sends it with the first save and not with the next', async () => {
        const f = await page('  Expense approval ');
        const p = f.componentInstance as unknown as Saving;
        expect(p.title()).toBe('Workflow: Expense approval');

        await p.onSave();
        expect(save).toHaveBeenLastCalledWith('expense_approval', expect.any(String), null, 'Expense approval');

        await p.onSave();
        expect(save).toHaveBeenLastCalledWith('expense_approval', expect.any(String), 'h1');
    });

    it('a workflow given no name shows its key and saves without one', async () => {
        const f = await page(null);
        const p = f.componentInstance as unknown as Saving;
        expect(p.title()).toBe('Workflow: expense_approval');

        await p.onSave();
        expect(save).toHaveBeenLastCalledWith('expense_approval', expect.any(String), null);
    });
});
