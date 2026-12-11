import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { isNameAlreadyTaken, UploadClashDialogComponent } from './upload-clash-dialog.component';
import { VfsApiService } from '../vfs-api.service';

/** An upload whose name is taken (Dmitry, 2026-11-29): Replace, Keep both, or Cancel; never a silent overwrite. */
describe('An upload whose name is already taken', () => {
    function dialog(remaining: number) {
        const close = jasmine.createSpy('close');
        TestBed.configureTestingModule({
            imports: [UploadClashDialogComponent],
            providers: [{ provide: DialogRef, useValue: { close } }, { provide: DIALOG_DATA, useValue: { name: 'Offer.docx', remaining } }],
        });
        const f = TestBed.createComponent(UploadClashDialogComponent);
        f.detectChanges();
        return { el: f.nativeElement as HTMLElement, close, f };
    }

    it('offers Replace, Keep both and Cancel, naming the file', () => {
        const { el, close } = dialog(0);
        expect(el.textContent).toContain('"Offer.docx" is already here');
        expect(el.querySelector('[data-test="clash-for-the-rest"]')).withContext('one file: nothing to stand for').toBeNull();
        el.querySelector<HTMLButtonElement>('[data-test="clash-keep-both"]')!.click();
        expect(close).toHaveBeenCalledOnceWith({ answer: 'keepBoth', forTheRest: false });
    });

    it('with more to go, the answer may stand for the rest', () => {
        const { el, close, f } = dialog(3);
        el.querySelector<HTMLInputElement>('[data-test="clash-for-the-rest"]')!.click();
        f.detectChanges();
        el.querySelector<HTMLButtonElement>('[data-test="clash-replace"]')!.click();
        expect(close).toHaveBeenCalledOnceWith({ answer: 'replace', forTheRest: true });
    });

    it('where the upload cannot write over a file: Keep both or Cancel, no Replace', () => {
        const close = jasmine.createSpy('close');
        TestBed.configureTestingModule({
            imports: [UploadClashDialogComponent],
            providers: [{ provide: DialogRef, useValue: { close } }, { provide: DIALOG_DATA, useValue: { name: 'Offer.docx', remaining: 0, canReplace: false } }],
        });
        const f = TestBed.createComponent(UploadClashDialogComponent);
        f.detectChanges();
        const el = f.nativeElement as HTMLElement;
        expect(el.querySelector('[data-test="clash-replace"]')).toBeNull();
        expect(el.querySelector('[data-test="clash-keep-both"]')).not.toBeNull();
    });

    it('a 409 is a taken name; another refusal is not', () => {
        expect(isNameAlreadyTaken(new HttpErrorResponse({ status: 409 }))).toBeTrue();
        expect(isNameAlreadyTaken(new HttpErrorResponse({ status: 403 }))).toBeFalse();
    });

    it('sends refuse by default, overwrite to replace, keepBoth to keep both, never both', () => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(), provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } }],
        });
        const api = TestBed.inject(VfsApiService);
        const http = TestBed.inject(HttpTestingController);
        const file = new File(['x'], 'Offer.docx');
        const sent: Array<[string | null, string | null]> = [];
        for (const onTaken of [undefined, 'replace', 'keepBoth'] as const) {
            api.uploadBinary(file, '/docs/hr', onTaken).subscribe();
            const body = http.expectOne('/api/v1/vfs/files/binary').request.body as FormData;
            sent.push([body.get('overwrite') as string | null, body.get('keepBoth') as string | null]);
            expect(body.get('path')).toBe('/docs/hr/Offer.docx');
        }
        expect(sent).toEqual([['0', null], ['1', null], ['0', '1']]);
    });
});
