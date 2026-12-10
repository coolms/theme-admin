import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { ErrorHandlerService } from '@coolms/core-angular';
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

    function opened() {
        closed = undefined;
        TestBed.configureTestingModule({
            imports: [NewDefinitionDialogComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: DialogRef, useValue: { close: (v?: unknown) => (closed = v) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'refused' } },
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
        expect(el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.disabled).toBeTrue();

        key.value = 'invoice.approval';
        key.dispatchEvent(new Event('input'));
        f.detectChanges();
        el(f).querySelector<HTMLButtonElement>('[data-test="new-create"]')!.click();
        expect(closed).toEqual(jasmine.objectContaining({ key: 'invoice.approval', kind: jasmine.objectContaining({ kind: 'decision' }) }));
    });

    it('says so when there is no kind this person may create', () => {
        const f = opened();
        http.expectOne('/api/v1/definitions/kinds').flush([]);
        f.detectChanges();
        expect(el(f).querySelector('[data-test="kinds-none"]')).not.toBeNull();
    });
});

describe('kindsOf -- the kinds as the server answers them', () => {
    it('reads a pattern written with or without slashes, and skips a malformed row', () => {
        const kinds = kindsOf([{ kind: 'x', label: 'X', editor: 'e', keyPattern: '^[a-z]+$' }, { kind: 'bad' }]);
        expect(kinds.length).toBe(1);
        expect(kinds[0].keyPattern!.test('abc')).toBeTrue();
        expect(kinds[0].keyPattern!.test('ABC')).toBeFalse();
    });
});
