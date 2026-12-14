import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import { of } from 'rxjs';
import { kindsOf, NewDefinitionDialogComponent } from './new-definition-dialog.component';

/** New definition: the kinds come from the server, in its words; the key is checked against the kind's pattern. */
describe('NewDefinitionDialogComponent -- a new definition of a kind the server offers', () => {
    const KINDS = [
        { kind: 'workflow', label: 'Process (BPMN)', editor: 'designer/bpmn', keyPattern: '/^[a-z][a-z0-9._-]{0,127}$/' },
        { kind: 'decision', label: 'Decision table (DMN)', editor: 'designer/dmn', keyPattern: '/^[a-z][a-z0-9._-]{0,127}$/' },
        { kind: 'drd', label: 'Decision requirements (DRD)', editor: 'designer/drd', keyPattern: '/^[a-z][a-z0-9._-]{0,127}$/' },
    ];
    let http: HttpTestingController;
    let closed: unknown;
    let elevation: { may: boolean; elevated: boolean };

    function opened(may = false) {
        closed = undefined;
        elevation = { may, elevated: false };
        TestBed.configureTestingModule({
            imports: [NewDefinitionDialogComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: DialogRef, useValue: { close: (v?: unknown) => (closed = v) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'refused' } },
                {
                    provide: ElevationService,
                    useValue: {
                        mayElevate: () => elevation.may,
                        elevated: () => elevation.elevated,
                        offerFor: () => { elevation.elevated = true; return of(true); },
                    },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        const f = TestBed.createComponent(NewDefinitionDialogComponent);
        f.detectChanges();
        return f;
    }

    afterEach(() => http.verify());

    const el = (f: { nativeElement: HTMLElement }) => f.nativeElement as HTMLElement;

    it('offers the kinds the server answers, in its words, and no other', () => {
        const f = opened();
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS);
        f.detectChanges();
        expect([...el(f).querySelectorAll('[data-kind]')].map(i => i.getAttribute('data-kind'))).toEqual(['workflow', 'decision', 'drd']);
        expect(el(f).textContent).toContain('Decision requirements (DRD)');
    });

    it('refuses a key the kind\'s pattern refuses, then creates with one it takes', () => {
        const f = opened();
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS);
        f.detectChanges();
        el(f).querySelector<HTMLInputElement>('[data-kind="decision"]')!.click();
        const key = el(f).querySelector<HTMLInputElement>('[data-test="new-key"]')!;
        key.value = 'Invoice Approval';
        key.dispatchEvent(new Event('input'));
        f.detectChanges();
        expect(el(f).querySelector('[data-test="key-problem"]')).not.toBeNull();
        expect(el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.disabled).toBe(true);

        key.value = 'invoice.approval';
        key.dispatchEvent(new Event('input'));
        f.detectChanges();
        el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.click();
        expect(closed).toEqual(expect.objectContaining({ key: 'invoice.approval', kind: expect.objectContaining({ kind: 'decision' }) }));
    });

    it('a workflow is offered a name, and answers with it trimmed; a blank one is left out', () => {
        const f = opened();
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS);
        f.detectChanges();
        const type = (test: string, value: string) => {
            const input = el(f).querySelector<HTMLInputElement>(`[data-test="${test}"]`)!;
            input.value = value;
            input.dispatchEvent(new Event('input'));
            f.detectChanges();
        };
        type('new-key', 'expense_approval');
        type('new-name', '  Expense approval  ');
        el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.click();
        expect(closed).toEqual(expect.objectContaining({ key: 'expense_approval', name: 'Expense approval' }));

        type('new-name', '   ');
        el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.click();
        expect(closed).not.toHaveProperty('name');
    });

    it('the other kinds are offered no name and answer without one', () => {
        const f = opened();
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS);
        f.detectChanges();
        expect(el(f).querySelector('[data-test="new-name"]')).not.toBeNull();
        el(f).querySelector<HTMLInputElement>('[data-kind="decision"]')!.click();
        f.detectChanges();
        expect(el(f).querySelector('[data-test="new-name"]')).toBeNull();
        const key = el(f).querySelector<HTMLInputElement>('[data-test="new-key"]')!;
        key.value = 'invoice.approval';
        key.dispatchEvent(new Event('input'));
        f.detectChanges();
        el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.click();
        expect(closed).not.toHaveProperty('name');
    });

    it('says so when there is no kind this person may create', () => {
        const f = opened();
        http.expectOne('/api/v1/definitions/kinds').flush([]);
        f.detectChanges();
        expect(el(f).querySelector('[data-test="kinds-none"]')).not.toBeNull();
        expect(el(f).querySelector('[data-test="elevate"]'), 'and cannot elevate').toBeNull();
    });

    it('offers elevation to an administrator who is offered no kind yet, and reads the kinds again after it', () => {
        const f = opened(true);
        http.expectOne('/api/v1/definitions/kinds').flush([]);
        f.detectChanges();
        expect(el(f).querySelector('[data-test="kinds-none"]'), 'never told there is none').toBeNull();

        el(f).querySelector<HTMLButtonElement>('[data-test="elevate"]')!.click();
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS);
        f.detectChanges();
        expect(el(f).querySelectorAll('[data-kind]').length).toBe(3);
        expect(el(f).querySelector('[data-test="elevate"]')).toBeNull();
    });

    it('keeps the kind chosen and the key typed when the kinds are read again', () => {
        const f = opened(true);
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS.slice(1));
        f.detectChanges();
        const key = el(f).querySelector<HTMLInputElement>('[data-test="new-key"]')!;
        key.value = 'invoice.approval';
        key.dispatchEvent(new Event('input'));
        f.detectChanges();

        el(f).querySelector<HTMLButtonElement>('[data-test="elevate"]')!.click();
        http.expectOne('/api/v1/definitions/kinds').flush(KINDS);
        f.detectChanges();
        expect(el(f).querySelector<HTMLInputElement>('[data-kind="decision"]')!.checked).toBe(true);
        expect(el(f).querySelector<HTMLInputElement>('[data-test="new-key"]')!.value).toBe('invoice.approval');
    });
});

describe('kindsOf -- the kinds as the server answers them', () => {
    it('reads a pattern written with or without slashes, and skips a malformed row', () => {
        const kinds = kindsOf([{ kind: 'x', label: 'X', editor: 'e', keyPattern: '^[a-z]+$' }, { kind: 'bad' }]);
        expect(kinds.length).toBe(1);
        expect(kinds[0].keyPattern!.test('abc')).toBe(true);
        expect(kinds[0].keyPattern!.test('ABC')).toBe(false);
    });
});
