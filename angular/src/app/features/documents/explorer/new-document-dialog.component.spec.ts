import { vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NEVER } from 'rxjs';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { DocumentTemplate } from '../shared/document-explorer.types';
import { FormatInfoService } from './format-info.service';
import { NewDocumentDialogComponent } from './new-document-dialog.component';

/**
 * New document: format, name and, for whoever may author templates, a Template switch; then Blank or From a
 * template. The server says what may be created and picks the extension; the person never sees one.
 */
describe('NewDocumentDialogComponent', () => {
    const URL = '/api/v1/document/creation';
    let http: HttpTestingController;
    let close: ReturnType<typeof vi.fn>;
    let fixture: ComponentFixture<NewDocumentDialogComponent>;

    const tpl = (id: string, name: string, format: string) => ({ id, name, format } as unknown as DocumentTemplate);

    function open(offer: { formats: string[]; template: boolean }, templates: DocumentTemplate[] = []): void {
        close = vi.fn();
        TestBed.configureTestingModule({
            imports: [NewDocumentDialogComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: DIALOG_DATA, useValue: { folder: '/docs/legal', templates } },
                { provide: DialogRef, useValue: { close, backdropClick: NEVER, keydownEvents: NEVER } },
                {
                    provide: FormatInfoService,
                    useValue: {
                        label: (f: string) => ({ word: 'Word', spreadsheet: 'Spreadsheet' } as Record<string, string>)[f] ?? f,
                        iconClass: () => 'bi-file-earmark',
                        iconColor: () => 'inherit',
                    },
                },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        fixture = TestBed.createComponent(NewDocumentDialogComponent);
        fixture.detectChanges();
        http.expectOne((r) => r.method === 'GET' && r.url === URL).flush(offer);
        fixture.detectChanges();
    }

    afterEach(() => http.verify());

    const el = (sel: string): HTMLElement | null => fixture.nativeElement.querySelector(sel);
    const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';

    function type(value: string): void {
        const input = el('[data-test="new-document-name"]') as HTMLInputElement;
        input.value = value;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    }

    function go(): void {
        (el('[data-test="new-document-go"]') as HTMLButtonElement).click();
        fixture.detectChanges();
    }

    function check(sel: string): void {
        const input = el(sel) as HTMLInputElement;
        input.checked = true;
        input.dispatchEvent(new Event('change'));
        fixture.detectChanges();
    }

    it('offers the formats the server makes, Word first chosen, and no Template switch to someone who may not author one', () => {
        open({ formats: ['spreadsheet', 'word'], template: false });
        expect(el('[data-test="new-document-formats"]')!.textContent).toContain('Word');
        expect(el('[data-test="new-document-formats"]')!.textContent).toContain('Spreadsheet');
        expect((el('input[name="nd-format"][value="word"]') as HTMLInputElement).checked).toBe(true);
        expect(el('[data-test="new-document-template"]')).toBeNull();
        expect(text()).not.toMatch(/\.(docx|xlsx|dotx|xltx|dsheet|ddoc)\b/);
    });

    it('shows the Template switch to someone who may author templates, and creates a template straight away', () => {
        open({ formats: ['word', 'spreadsheet'], template: true });
        check('input[name="nd-format"][value="spreadsheet"]');
        type('Price list');
        check('[data-test="new-document-template"]');
        expect(el('[data-test="new-document-go"]')!.textContent!.trim()).toBe('Create');
        go();
        const post = http.expectOne((r) => r.method === 'POST' && r.url === URL);
        expect(post.request.body).toEqual({ format: 'spreadsheet', name: 'Price list', template: true, folder: '/docs/legal' });
        const node = { id: 'n1', path: '/docs/legal/Price list.xltx', name: 'Price list', format: 'spreadsheet', template: true };
        post.flush(node);
        expect(close).toHaveBeenCalledWith({ kind: 'created', node });
    });

    it("draws Template as the kit's own switch, never Bootstrap's, so one knob shows", () => {
        open({ formats: ['word'], template: true });
        const input = el('[data-test="new-document-template"]')!;
        expect(input.closest('.cms-toggle')).not.toBeNull();
        expect(input.closest('.form-switch')).toBeNull();
        expect(input.classList.contains('form-check-input')).toBe(false);
    });

    it('a blank document: name, then Blank, then Create', () => {
        open({ formats: ['word'], template: true });
        type('  Lease  ');
        expect(el('[data-test="new-document-go"]')!.textContent!.trim()).toBe('Next');
        go();
        expect(el('[data-test="new-document-starts"]')).not.toBeNull();
        expect((el('[data-test="new-document-blank"]') as HTMLInputElement).checked).toBe(true);
        go();
        const post = http.expectOne((r) => r.method === 'POST' && r.url === URL);
        expect(post.request.body).toEqual({ format: 'word', name: 'Lease', template: false, folder: '/docs/legal' });
        post.flush({ id: 'n2', path: '/docs/legal/Lease.docx', name: 'Lease', format: 'word', template: false });
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('a name already taken is said under the name, on the first step, and the dialog stays open', () => {
        open({ formats: ['word'], template: false });
        type('Lease');
        go();
        go();
        http.expectOne((r) => r.method === 'POST' && r.url === URL).flush(
            { type: '/errors/name-taken', title: 'Conflict', detail: 'Lease is already in this folder.' },
            { status: 409, statusText: 'Conflict' },
        );
        fixture.detectChanges();
        expect(el('[data-test="new-document-name"]')).not.toBeNull();
        expect(el('[data-test="new-document-name-error"]')!.textContent).toContain('Lease is already in this folder.');
        expect(close).not.toHaveBeenCalled();
    });

    it('From a template lists that format\'s templates and hands the chosen one to the wizard with the folder and the name', () => {
        open({ formats: ['word', 'spreadsheet'], template: false }, [
            tpl('t1', 'Offer', 'word'), tpl('t2', 'Budget', 'spreadsheet'), tpl('t3', 'Contract', 'word'),
        ]);
        type('Offer for Larkwell');
        go();
        check('[data-test="new-document-from-template"]');
        const rows = Array.from(fixture.nativeElement.querySelectorAll('[role="option"]')) as HTMLButtonElement[];
        expect(rows.map((r) => r.textContent!.trim())).toEqual(['Contract', 'Offer']);
        expect((el('[data-test="new-document-go"]') as HTMLButtonElement).disabled).toBe(true);
        rows[1].click();
        fixture.detectChanges();
        expect(el('[data-test="new-document-go"]')!.textContent!.trim()).toBe('Continue');
        go();
        expect(close).toHaveBeenCalledWith({
            kind: 'from-template', template: tpl('t1', 'Offer', 'word'), folder: '/docs/legal', name: 'Offer for Larkwell',
        });
    });

    it('more than eight templates get a search and a bounded list of their own', () => {
        open({ formats: ['word'], template: false }, Array.from({ length: 9 }, (_, i) => tpl(`t${i}`, `Letter ${i}`, 'word')));
        type('Letter');
        go();
        check('[data-test="new-document-from-template"]');
        expect(el('[data-test="new-document-templates"]')!.classList).toContain('nd-templates--bounded');
        const search = el('[data-test="new-document-template-search"]') as HTMLInputElement;
        search.value = 'letter 7';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelectorAll('[role="option"]').length).toBe(1);
    });

    it('draws the Template switch inside the dialog, not cut off at its edge', () => {
        open({ formats: ['word'], template: true });
        document.body.appendChild(fixture.nativeElement);
        const input = el('[data-test="new-document-template"]') as HTMLInputElement;
        const body = (fixture.nativeElement as HTMLElement).querySelector('.cms-dialog-body') as HTMLElement;
        expect(input.getBoundingClientRect().left, 'the switch starts inside the body')
            .toBeGreaterThanOrEqual(body.getBoundingClientRect().left);
    });

    it('From a template cannot be chosen when the format has none', () => {
        open({ formats: ['word'], template: false });
        type('Lease');
        go();
        expect((el('[data-test="new-document-from-template"]') as HTMLInputElement).disabled).toBe(true);
        expect(text()).toContain('There is no Word template here yet.');
    });
});
