import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { Router } from '@angular/router';
import { FileEditorRegistry, type VfsNodeDto } from '@coolms/ui-angular';
import { EditAddress, editUrl, filesReturn } from './edit-address';

/**
 * A file opened from File System goes to the edit address, and Close returns to its folder with it selected; opened
 * from another page, Close returns to that page.
 */
describe('opening a file at the admin edit address', () => {
    it('names the file and the return, escaped', () => {
        expect(editUrl('/notes/a b.txt', '/admin/vfs?path=%2Fnotes&select=a+b.txt'))
            .toBe('/edit?path=%2Fnotes%2Fa+b.txt&return=%2Fadmin%2Fvfs%3Fpath%3D%252Fnotes%26select%3Da%2Bb.txt');
        expect(editUrl('/a.txt', null)).toBe('/edit?path=%2Fa.txt');
    });

    it('returns to the file\'s folder in File System with the file selected', () => {
        expect(filesReturn('/admin/', '/notes/a b.txt')).toBe('/admin/vfs?path=%2Fnotes&select=a+b.txt');
        expect(filesReturn('/admin/', '/top.txt')).toBe('/admin/vfs?path=%2F&select=top.txt');
    });

    it('goes to the edit address when an editor is registered, and answers false when none is', () => {
        const navigateByUrl = vi.fn(async () => true);
        const resolve = vi.fn((): unknown => ({ component: class {} }));
        TestBed.configureTestingModule({
            providers: [
                { provide: Router, useValue: { navigateByUrl, url: '/documents?x=1' } },
                { provide: FileEditorRegistry, useValue: { resolve } },
                { provide: DOCUMENT, useValue: { baseURI: 'https://example.test/admin/' } },
            ],
        });
        const address = TestBed.inject(EditAddress);
        const base = '/admin/';
        const node = { path: '/notes/a.txt', mimeType: 'text/plain', type: 'file' } as unknown as VfsNodeDto;

        expect(address.openFromFiles(node)).toBe(true);
        expect(navigateByUrl).toHaveBeenCalledWith(editUrl('/notes/a.txt', filesReturn(base, '/notes/a.txt')));

        navigateByUrl.mockClear();
        expect(address.openFromHere(node)).toBe(true);
        expect(navigateByUrl).toHaveBeenCalledWith(editUrl('/notes/a.txt', base + 'documents?x=1'));

        resolve.mockReturnValue(null);
        navigateByUrl.mockClear();
        expect(address.openFromFiles(node)).toBe(false);
        expect(address.openFromHere(node)).toBe(false);
        expect(navigateByUrl).not.toHaveBeenCalled();
    });
});
