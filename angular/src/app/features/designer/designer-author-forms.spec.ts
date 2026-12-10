import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { DesignerService, formChoices } from './designer.service';

/** A workflow author picks a user task's form from the list kept for authors, not from the forms list, which is configuration. */
describe('DesignerService -- the forms a workflow author may pick', () => {
    it('asks the authors\' list, GET /api/v1/workflow/forms, and nothing else', () => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } }],
        });
        const http = TestBed.inject(HttpTestingController);
        let rows: unknown;
        TestBed.inject(DesignerService).listForms().subscribe((answer) => (rows = answer.member));

        http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/workflow/forms').flush({ member: [{ key: 'expense-request', label: 'Expense request' }] });
        http.verify();
        expect(rows).toEqual([{ key: 'expense-request', label: 'Expense request' }]);
    });

    it('offers each form by its key, shows its label, and leaves out a row without a key', () => {
        expect(formChoices([
            { key: 'expense-request', label: 'Expense request' },
            { key: 'leave', label: '' },
            { key: '', label: 'Nameless' },
        ])).toEqual([
            { id: 'expense-request', label: 'Expense request', description: 'expense-request' },
            { id: 'leave', label: 'leave', description: 'leave' },
        ]);
    });
});
