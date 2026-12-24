import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of } from 'rxjs';
import { DocumentAggregatorService } from './document-aggregator.service';
import { DocumentUploadDialog } from './document-upload.dialog';
import { FormatInfoService } from './format-info.service';

/**
 * Upload is offered only with a file AND a folder. `canSubmit` is a computed, and it read
 * the folder as a plain field: after the file was chosen it never re-ran, so emptying the
 * folder left Upload enabled. The spec chooses a file, empties the
 * folder, and reads the PAGE.
 */
describe('DocumentUploadDialog', () => {
    let fixture: ComponentFixture<DocumentUploadDialog>;
    let sent: unknown[][];

    beforeEach(async () => {
        sent = [];
        TestBed.configureTestingModule({
            imports: [DocumentUploadDialog],
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DIALOG_DATA, useValue: { folderPath: '/documents/' } },
                { provide: Dialog, useValue: { open: () => undefined } },
                { provide: DocumentAggregatorService, useValue: { uploadTemplate: (...asked: unknown[]) => { sent.push(asked); return of({}); } } },
                { provide: FormatInfoService, useValue: { acceptString: () => '' } },
            ],
        });
        fixture = TestBed.createComponent(DocumentUploadDialog);
        fixture.detectChanges();
        await fixture.whenStable();
    });

    const page = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const upload = (): HTMLButtonElement =>
        [...page().querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Upload')!;
    const settle = async (): Promise<void> => {
        await fixture.whenStable();
        fixture.detectChanges();
    };

    const choose = async (name: string): Promise<File> => {
        const field = page().querySelector<HTMLInputElement>('input[type=file]')!;
        const chosen = new DataTransfer();
        chosen.items.add(new File(['x'], name));
        field.files = chosen.files;
        field.dispatchEvent(new Event('change'));
        await settle();

        return field.files[0];
    };

    it('an Excel file is uploaded as it is: no choice of another format is offered or sent', async () => {
        const file = await choose('budget.xlsx');
        expect(page().querySelector('input[type=checkbox]')).toBeNull();
        expect(page().textContent).not.toContain('editable');

        upload().click();
        await settle();
        expect(sent).toEqual([[file, '/documents/']]);
    });

    it('withdraws Upload when the folder is emptied after a file was chosen', async () => {
        await choose('contract.docx');
        expect(upload().disabled, 'a file and the default folder: Upload is offered').toBe(false);

        const folder = page().querySelector<HTMLInputElement>('.cms-document-upload__field input')!;
        folder.value = '';
        folder.dispatchEvent(new Event('input'));
        await settle();
        expect(upload().disabled).toBe(true);
    });
});
