import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { setOptions, type CreatableKind } from '@coolms/ui-client';
import { FileEditorRegistry } from '@coolms/ui-angular';
import { CreateFileDialogComponent, NAME_PROBLEM_WORDS } from './create-file-dialog.component';
import { CreateFileApiService } from './create-file-api.service';

const WORD: CreatableKind = {
    kind: 'document.word', label: 'Word document', icon: 'file-earmark-word', defaultFormat: 'docx',
    formats: [{ format: 'docx', label: 'Word', extension: 'docx', extensionWhen: [{ option: 'template', extension: 'dotx' }] }],
    options: null, opensWith: { editor: 'word', viewer: null },
};
const SHEET: CreatableKind = {
    kind: 'document.spreadsheet', label: 'Spreadsheet', icon: 'file-earmark-spreadsheet', defaultFormat: 'xlsx',
    formats: [{ format: 'xlsx', label: 'Excel', extension: 'xlsx' }, { format: 'ods', label: 'OpenDocument', extension: 'ods' }],
    options: null, opensWith: { editor: 'spreadsheet', viewer: null },
};

/**
 * Creating a file of a kind: the server's kinds for the folder, the name typed without its extension and the extension
 * shown beside it (following the format and the Template option), the name's problems said as the server would say
 * them, and the create sent as the core builds it, its refusal said where it belongs.
 */
describe('CreateFileDialogComponent', () => {
    let fixture: ComponentFixture<CreateFileDialogComponent>;
    let kinds: ReturnType<typeof vi.fn>;
    let create: ReturnType<typeof vi.fn>;
    let closed: ReturnType<typeof vi.fn>;

    function mount(offered: CreatableKind[], documentsOnly = true, fromTemplate = false, opens: (mime: string | null) => boolean = () => true): void {
        kinds = vi.fn().mockReturnValue(of({ folder: '/docs/Offers', kinds: offered }));
        create = vi.fn().mockReturnValue(of({ id: 'n1', path: '/docs/Offers/Offer.docx', name: 'Offer.docx', kind: 'document.word', format: 'docx' }));
        closed = vi.fn();
        TestBed.configureTestingModule({
            imports: [CreateFileDialogComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: { folder: '/docs/Offers', documentsOnly, title: 'New document', fromTemplate } },
                { provide: DialogRef, useValue: { close: closed } },
                { provide: CreateFileApiService, useValue: { kinds, create } },
                { provide: FileEditorRegistry, useValue: { hasEditorForMime: opens } },
            ],
        });
        fixture = TestBed.createComponent(CreateFileDialogComponent);
        fixture.detectChanges();
    }

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const q = (t: string): HTMLElement | null => el().querySelector(`[data-test="${t}"]`);
    const type = (value: string): void => {
        const input = q('create-file-name') as HTMLInputElement;
        input.value = value;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };

    afterEach(() => fixture?.destroy());

    it('asks the server for document kinds in the folder, and starts on the first kind in its default format', () => {
        mount([WORD, SHEET]);
        expect(kinds).toHaveBeenCalledWith('/docs/Offers', true);
        expect(q('create-file-extension')!.textContent!.trim()).toBe('.docx');
        expect((q('create-file-kind-document.word') as HTMLInputElement).checked).toBe(true);
        expect(q('create-file-format')).toBeNull();
    });

    it('the extension follows the kind, the format and the Template option; it is never typed', () => {
        mount([WORD, SHEET]);
        (q('create-file-kind-document.spreadsheet') as HTMLInputElement).dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(q('create-file-extension')!.textContent!.trim()).toBe('.xlsx');
        const format = q('create-file-format') as HTMLSelectElement;
        format.value = 'ods';
        format.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(q('create-file-extension')!.textContent!.trim()).toBe('.ods');

        (q('create-file-kind-document.word') as HTMLInputElement).dispatchEvent(new Event('change'));
        const dialog = fixture.componentInstance as unknown as { state: { set(v: unknown): void; (): never } };
        dialog.state.set(setOptions(dialog.state() as never, { template: true }));
        fixture.detectChanges();
        expect(q('create-file-extension')!.textContent!.trim()).toBe('.dotx');
    });

    it('offers only the kinds that open here: a spreadsheet with no editor installed is left out', () => {
        mount([WORD, SHEET], true, false, (mime) => mime !== null && mime.includes('wordprocessingml'));
        expect(q('create-file-kind-document.word')).toBeNull();
        expect(el().textContent).not.toContain('Spreadsheet');
        expect(q('create-file-extension')!.textContent!.trim()).toBe('.docx');
    });

    it('a name the server would refuse is said under it, and Create stays off', () => {
        mount([WORD]);
        type('Offers/2026');
        expect(q('create-file-name-problem')!.textContent!.trim()).toBe(NAME_PROBLEM_WORDS['forbidden-character']);
        expect((q('create-file-create') as HTMLButtonElement).disabled).toBe(true);
        type('Offer');
        expect(q('create-file-name-problem')).toBeNull();
        expect((q('create-file-create') as HTMLButtonElement).disabled).toBe(false);
    });

    it('Create sends the kind, format, name without extension and options, and closes with the file made', () => {
        mount([WORD]);
        type('Offer');
        (q('create-file-create') as HTMLButtonElement).click();
        expect(create).toHaveBeenCalledWith({ folder: '/docs/Offers', kind: 'document.word', format: 'docx', name: 'Offer', options: {} });
        expect(closed).toHaveBeenCalledWith({ kind: 'created', file: expect.objectContaining({ path: '/docs/Offers/Offer.docx' }) });
    });

    it('a refusal of the name is said under the name; any other under the form', () => {
        mount([WORD]);
        type('Offer');
        create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({
            status: 409, error: { detail: 'A file named Offer.docx is already here.', field: 'name' },
        })));
        (q('create-file-create') as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(q('create-file-name-problem')!.textContent!.trim()).toBe('A file named Offer.docx is already here.');
        expect(closed).not.toHaveBeenCalled();

        type('Offer 2');
        create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 403, error: { detail: 'You cannot add files here.' } })));
        (q('create-file-create') as HTMLButtonElement).click();
        fixture.detectChanges();
        expect(q('create-file-refusal')!.textContent!.trim()).toBe('You cannot add files here.');
    });

    it('a folder offering nothing says so, and Create stays off', () => {
        mount([]);
        expect(q('create-file-none')!.textContent!.trim()).toBe('Nothing can be created in this folder.');
        expect((q('create-file-create') as HTMLButtonElement).disabled).toBe(true);
    });

    it('"From a template..." is offered only when asked, and hands the start back to the host', () => {
        mount([WORD]);
        expect(q('create-file-from-template')).toBeNull();
        fixture.destroy();
        TestBed.resetTestingModule();
        mount([WORD], true, true);
        (q('create-file-from-template') as HTMLButtonElement).click();
        expect(closed).toHaveBeenCalledWith({ kind: 'from-template' });
    });
});
