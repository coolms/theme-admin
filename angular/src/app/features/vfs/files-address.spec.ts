import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { DOCUMENTS_PATH, filesCommands, filesPath, type FilesSpace } from './files-address';

const HOME = '/home/01a0d4d4-9d3c-7a0c-849a-3e9eeaa25676';
const SPACES: readonly FilesSpace[] = [
    { key: 'personal', rootPath: HOME },
    { key: 'shared', rootPath: '/docs' },
    { key: 'media', rootPath: '/docs/media' },
];

/** A folder's address: from its space, else from the root; written by the router, read back to the same folder. */
describe('the address of a folder in File System', () => {
    const url = (path: string): string => {
        const router = TestBed.inject(Router);
        return router.serializeUrl(router.createUrlTree(filesCommands(path, SPACES)));
    };
    const back = (address: string): string | null => {
        const group = TestBed.inject(Router).parseUrl(address).root.children['primary'];
        return filesPath((group?.segments ?? []).slice(1).map(s => s.path), SPACES);
    };
    beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

    it('starts at the space the folder lies in, and never holds the account\'s id', () => {
        expect(url(`${HOME}/docs`)).toBe('/files/personal/docs');
        expect(url(HOME)).toBe('/files/personal');
        expect(url('/docs/hr')).toBe('/files/shared/hr');
        expect(url('/docs/media/2026')).toBe('/files/media/2026');
    });

    it('is the whole path outside the spaces, and the root alone for the root', () => {
        expect(url('/content/default')).toBe('/files/content/default');
        expect(url('/')).toBe('/files');
        expect(url('/docs2')).toBe('/files/docs2');
    });

    it('leads back to the same folder, whatever its name holds', () => {
        for (const path of ['/', HOME, `${HOME}/docs/Q3 #1 & 50% (old); v=2?`, '/docs/Звіт/a+b', '/docs/media', '/personal/x', '/shared', '/~', '/~/a', '/content/~']) {
            expect(back(url(path)), path).toBe(path);
        }
    });

    it('a space is read before a folder of the root with its name', () => {
        expect(filesPath(['shared'], SPACES)).toBe('/docs');
        expect(filesPath(['shared'], [])).toBe('/shared');
        expect(url('/shared')).toBe('/files/~/shared');
    });

    it('refuses a name that is none', () => {
        for (const names of [['..', 'etc'], ['docs', '.'], ['a/b'], ['a\\b'], ['a\u0000'], ['docs', '']]) expect(filesPath(names, SPACES), names.join('|')).toBeNull();
    });

    it('names the same folder after the address of Documents', () => {
        const spaces = [{ key: 'personal', rootPath: '/home/u1' }];
        expect(filesCommands('/home/u1/docs/hr', spaces, DOCUMENTS_PATH)).toEqual(['/content/documents', 'personal', 'docs', 'hr']);
    });
});
