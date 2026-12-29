import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { NEVER } from 'rxjs';

import { InboxTaskCompleteDialogComponent, type CompleteDialogResult } from './inbox-task-complete.dialog';
import type { InboxTaskDto, InboxTaskForm } from './inbox.types';

const FORM = {
    id: 'orders.check',
    context: 'edit',
    layout: [{ type: 'customer' }, { type: 'delivery' }],
    items: ['customer', 'delivery'].map(alias => (
        { alias, type: 'text', label: alias, required: true, readonly: false, locked: false, private: false, validators: [] }
    )),
    actions: [],
    values: { customer: 'Westbrook Studio', delivery: '14 January 2027' },
} as unknown as InboxTaskForm;

describe('InboxTaskCompleteDialogComponent', () => {
    let fixture: ComponentFixture<InboxTaskCompleteDialogComponent>;
    let http: HttpTestingController;
    let closed: (CompleteDialogResult | null | undefined)[];

    function open(formKey: string | null, says: Partial<InboxTaskDto> = {}): HTMLElement {
        closed = [];
        TestBed.configureTestingModule({
            imports: [InboxTaskCompleteDialogComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: DIALOG_DATA, useValue: { task: { id: 'task-1', activityId: 'task.check', formKey, ...says } as InboxTaskDto } },
                { provide: DialogRef, useValue: { close: (r: CompleteDialogResult | null) => closed.push(r), backdropClick: NEVER, keydownEvents: NEVER } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        fixture = TestBed.createComponent(InboxTaskCompleteDialogComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const draw = (): void => { fixture.detectChanges(); fixture.detectChanges(); };
    const typed = (el: HTMLElement, id: string): HTMLInputElement => el.querySelector<HTMLInputElement>(`#${id}`)!;

    afterEach(() => http.verify());

    it('opens the form with what the process knows, and hands on what was changed', () => {
        const el = open('orders.check');
        http.expectOne('/api/v1/inbox/tasks/task-1/form').flush(FORM);
        draw();

        expect(typed(el, 'customer').value).toBe('Westbrook Studio');
        expect(el.textContent).not.toContain('orders.check');
        typed(el, 'delivery').value = '21 January 2027';
        typed(el, 'delivery').dispatchEvent(new Event('input'));
        draw();
        el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

        expect(closed).toEqual([{ formData: { customer: 'Westbrook Studio', delivery: '21 January 2027' } }]);
    });

    it('takes a number as a number, and leaves empty and asked for what the process does not know', () => {
        const el = open('orders.check');
        const amount = { ...FORM.items[0], alias: 'amount', type: 'number', label: 'amount' };
        http.expectOne('/api/v1/inbox/tasks/task-1/form').flush({
            ...FORM, layout: [{ type: 'amount' }, { type: 'customer' }], items: [amount, FORM.items[0]], values: { amount: 1840 },
        });
        draw();
        const complete = el.querySelector<HTMLButtonElement>('button[type="submit"]')!;

        expect(typed(el, 'amount').value).toBe('1840');
        expect(typed(el, 'customer').value).toBe('');
        expect(complete.disabled).toBe(true);

        typed(el, 'customer').value = 'Westbrook Studio';
        typed(el, 'customer').dispatchEvent(new Event('input'));
        draw();
        complete.click();

        expect(closed).toEqual([{ formData: { amount: 1840, customer: 'Westbrook Studio' } }]);
    });

    it('says that the form did not open, and asks again on Retry', () => {
        const el = open('orders.check');
        http.expectOne('/api/v1/inbox/tasks/task-1/form').flush({}, { status: 500, statusText: 'Server Error' });
        draw();
        expect(el.querySelector('cms-state')).not.toBeNull();

        fixture.componentInstance.loadForm();
        http.expectOne('/api/v1/inbox/tasks/task-1/form').flush(FORM);
        draw();

        expect(el.querySelector('cms-state')).toBeNull();
        expect(typed(el, 'customer').value).toBe('Westbrook Studio');
    });

    it('is called by the name of the task, as text, and by its id only while the server sends no name', () => {
        const el = open(null, { name: 'Check the <b>order</b>' });
        expect(el.textContent).toContain('Complete task: Check the <b>order</b>');
        expect(el.textContent).not.toContain('task.check');

        TestBed.resetTestingModule();
        expect(open(null).textContent).toContain('Complete task: task.check');
    });

    it('asks for no form where the task names none', () => {
        const el = open(null);

        expect(el.querySelector('textarea')).not.toBeNull();
    });
});
