import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Dialog } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { ElevationService, NaviGraphService, UserPreferencesService } from '@coolms/core-angular';
import {
    ConfirmDialogService,
    ContextMenuService,
    DynamicRecordService,
    PageFooterService,
    ToastService,
} from '@coolms/ui-angular';
import { DomainExplorerStateService } from './domain-explorer-state.service';
import { DynamicEntitiesPageComponent } from './dynamic-entities-page.component';
import { type DynamicEntityTypeDto, SchemaService, typeTitle } from './schema.service';

/**
 * What the page of dynamic types says about the type it shows: its ordinary name, and a count of the list on the
 * screen -- the list's own answer, never the number the type carries, which counts records the person may not read.
 */
describe('Dynamic types -- the name and the count that are shown', () => {
    const contract = {
        id: 't1', slug: 'larkwell-contract', label: '', name: 'Contract', recordCount: 5, fields: [{ name: 'a' }, { name: 'b' }],
    } as unknown as DynamicEntityTypeDto;
    const invoice = { ...contract, id: 't2', slug: 'invoice', label: 'Invoice', name: 'invoice_2', recordCount: 9 };

    let footer: string[];
    let state: DomainExplorerStateService;
    let asked: string[];
    let refused: string[];
    let elevated: boolean;
    let grants: boolean;
    let prompts: number;
    let forms: number;

    beforeEach(() => {
        footer = [];
        asked = [];
        refused = [];
        elevated = false;
        grants = true;
        prompts = 0;
        forms = 0;
        TestBed.configureTestingModule({
            providers: [
                DomainExplorerStateService,
                {
                    provide: SchemaService,
                    useValue: {
                        domainExplorerToolbarUrl: '',
                        listDomain: () => of([]),
                        listRuntimeTypesForParent: () => of([contract, invoice]),
                        searchRuntimeTypes: () => of([]),
                        getType: () => of(contract),
                    },
                },
                { provide: HttpClient, useValue: { get: () => of({ member: [], totalItems: 0 }) } },
                { provide: ToastService, useValue: { error: (m: string) => refused.push(m), success: (): void => {} } },
                { provide: PageFooterService, useValue: { set: (s: { count: string }) => footer.push(s.count), update: (): void => {} } },
                { provide: UserPreferencesService, useValue: { getPageState: () => ({ viewMode: 'records' }), setPageState: (): void => {} } },
                { provide: NaviGraphService, useValue: {} },
                { provide: ElevationService, useValue: { elevated: () => elevated, offerFor: () => { prompts++; elevated = grants; return of(grants); } } },
                { provide: ContextMenuService, useValue: {} },
                { provide: DynamicRecordService, useValue: { deleteRecord: () => of(undefined) } },
                { provide: Dialog, useValue: { open: () => { forms++; return { closed: of(true) }; } } },
                { provide: ConfirmDialogService, useValue: { confirmDelete: (name: string) => { asked.push(name); return of(name !== 'Contract'); } } },
            ],
        });
        TestBed.overrideComponent(DynamicEntitiesPageComponent, { set: { template: '', imports: [], providers: [] } });
        state = TestBed.inject(DomainExplorerStateService);
    });

    it('a type is called by its label, else its name; the internal name only where it has neither', () => {
        expect(typeTitle(invoice)).toBe('Invoice');
        expect(typeTitle(contract)).toBe('Contract');
        expect(typeTitle({ slug: 'bare' })).toBe('bare');
        state.loadRoot();
        state.selectRuntimeType(contract);
        expect(state.toolbarBreadcrumb()).toBe('Contract');
    });

    it('deleting a type names it the same way, in the question and in the refusal', () => {
        state.confirmDeleteType({ ...contract, recordCount: 0 });
        expect(asked).toEqual(['Contract']);
        state.confirmDeleteType(contract);
        state.confirmDeleteType({ ...contract, recordCount: 1 });
        expect(refused).toEqual([
            'Type "Contract" has 5 records. Delete all records first.',
            'Type "Contract" has 1 record. Delete all records first.',
        ]);
        expect(asked, 'a type with records is not asked about').toHaveLength(1);
    });

    it('the footer counts the list, and says nothing while the list has no answer', () => {
        state.selectRuntimeType(contract);
        TestBed.tick();
        expect(state.footerText(), 'not the 5 the type carries').toBe('');

        state.recordsTotal.set(3);
        TestBed.tick();
        expect(footer.at(-1)).toBe('3 records');

        state.selectRuntimeType(contract);
        expect(state.footerText(), 'the same type chosen again keeps its list').toBe('3 records');

        state.selectRuntimeType(invoice);
        TestBed.tick();
        expect(footer.at(-1), 'another type: its list has not answered yet').toBe('');
    });

    it('in the structure of a type the footer counts its fields', () => {
        state.selectRuntimeType(contract);
        state.recordsTotal.set(3);
        state.handleToolbarAction('view-structure');
        expect(state.footerText()).toBe('2 fields');
        state.handleToolbarAction('view-records');
        expect(state.footerText(), 'the list is made anew').toBe('');
    });

    it('a record added, changed or removed makes the shown list read again', () => {
        state.selectRuntimeType(contract);
        state.openAddRecord();
        expect(state.recordsRevision()).toBe(1);
        state.selectedRecord.set({ id: 'r1' });
        state.openEditRecord();
        expect(state.recordsRevision()).toBe(2);
        state.selectedRecord.set({ id: 'r1' });
        state.confirmDeleteRecord();
        expect(state.recordsRevision()).toBe(3);
    });

    describe('adding a record while the list is closed until the session is elevated', () => {
        const closed = new HttpErrorResponse({ status: 403, error: { type: '/errors/elevation-required', status: 403 } });

        it('asks for the elevation first, and opens the form once it is granted', () => {
            state.selectRuntimeType(contract);
            state.recordsUnread(closed);
            state.openAddRecord();
            expect([prompts, forms]).toEqual([1, 1]);
        });

        it('opens no form when the request is turned down', () => {
            grants = false;
            state.selectRuntimeType(contract);
            state.recordsUnread(closed);
            state.openAddRecord();
            expect([prompts, forms]).toEqual([1, 0]);
        });

        it('does not ask where the list was read, failed for another reason, or belongs to another type', () => {
            state.selectRuntimeType(contract);
            state.recordsUnread(closed);
            state.recordsRead(5);
            state.openAddRecord();
            state.recordsUnread(new HttpErrorResponse({ status: 500 }));
            state.openAddRecord();
            state.recordsUnread(closed);
            state.selectRuntimeType(invoice);
            state.openAddRecord();
            expect([prompts, forms]).toEqual([0, 3]);
        });
    });

    it('the head of the page makes types only: a record is added from the toolbar', () => {
        const page = TestBed.createComponent(DynamicEntitiesPageComponent).componentInstance;
        expect(page.headerActions().map(a => a.label)).toEqual(['New type']);
    });
});
