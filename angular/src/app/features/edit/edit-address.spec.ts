import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { FileEditorRegistry, type VfsNodeDto } from '@coolms/ui-angular';
import { of } from 'rxjs';
import { FilesSpaces } from '../vfs/files-spaces.service';
import { EditAddress } from './edit-address';

/** A file opens at its own address, under the page its folder belongs to; the way back is kept beside it, not in it. */
describe('opening a file at its own address', () => {
    it('goes to the file\'s path and #edit when an editor is registered, and answers false when none is', () => {
        const navigate = vi.fn(async () => true);
        const resolve = vi.fn((): unknown => ({ component: class {} }));
        TestBed.configureTestingModule({
            providers: [
                { provide: Router, useValue: { navigate, url: '/content/documents/shared?x=1' } },
                { provide: FileEditorRegistry, useValue: { resolve } },
                { provide: FilesSpaces, useValue: { all: () => of([{ key: 'personal', rootPath: '/home/u1' }, { key: 'shared', rootPath: '/docs' }]) } },
            ],
        });
        const address = TestBed.inject(EditAddress);
        const node = (path: string): VfsNodeDto => ({ path, mimeType: 'text/plain', type: 'file' }) as unknown as VfsNodeDto;

        expect(address.openFromFiles(node('/home/u1/docs/a b.txt'))).toBe(true);
        expect(navigate).toHaveBeenLastCalledWith(['/files', 'personal', 'docs', 'a b.txt'], { fragment: 'edit', state: {}, replaceUrl: false });

        expect(address.openFromHere(node('/docs/hr/a.docx'))).toBe(true);
        expect(navigate).toHaveBeenLastCalledWith(['/content/documents', 'shared', 'hr', 'a.docx'],
            { fragment: 'edit', state: { returnTo: '/content/documents/shared?x=1' }, replaceUrl: false });

        resolve.mockReturnValue(null);
        navigate.mockClear();
        expect(address.openFromFiles(node('/a'))).toBe(false);
        expect(address.openFromHere(node('/a'))).toBe(false);
        expect(navigate).not.toHaveBeenCalled();
    });
});
