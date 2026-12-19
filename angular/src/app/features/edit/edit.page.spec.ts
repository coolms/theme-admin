import { Component } from '@angular/core';
import { EditorOpenings } from './editor-opening';
import { CrumbNamesService } from '../../shell/crumb-names.service';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dialog } from '@angular/cdk/dialog';
import { ActivatedRoute, Router, UrlSegment } from '@angular/router';
import { Store } from '@ngxs/store';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { FileEditorRegistry } from '@coolms/ui-angular';
import { FilesSpaces } from '../vfs/files-spaces.service';
import { EditPage, NO_EDITOR, NO_FILE, routerReturn } from './edit.page';

@Component({ standalone: true, template: '' })
class FakeEditor {}

/**
 * The admin edit address opens a file in the editor registered for its kind and returns where the person came from on
 * Close; a bad address, a refusal or a kind without an editor is said, and leaving the address closes the editor.
 */
describe('the admin edit address', () => {
    let closed: Subject<unknown>;
    let ref: { closed: Subject<unknown>; close: ReturnType<typeof vi.fn> };
    let dialog: { open: ReturnType<typeof vi.fn> };
    let router: { navigateByUrl: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn>; url: string };
    /** The address the page stands at: the names after its base, how the file is open, and the base itself. */
    let route: { snapshot: { url: UrlSegment[]; data: Record<string, unknown>; fragment: string | null }; fragment: BehaviorSubject<string | null> };
    function stand(names: string[], fragment: string | null = 'edit', data: Record<string, unknown> = { openFileBase: '/files' }): void {
        route.snapshot = { url: names.map(name => new UrlSegment(name, {})), data, fragment };
        route.fragment.next(fragment);
    }
    let registry: { resolve: ReturnType<typeof vi.fn>; openFor: ReturnType<typeof vi.fn> };
    let http: HttpTestingController;
    const base = new URL('.', document.baseURI).pathname;

    function at(query: string): void {
        history.pushState(null, '', `${base}edit${query}`);
    }

    beforeEach(() => {
        closed = new Subject();
        ref = { closed, close: vi.fn(() => closed.next(undefined)) };
        dialog = { open: vi.fn(() => ref) };
        router = { navigateByUrl: vi.fn(async () => true), navigate: vi.fn(async () => true), url: '/' };
        route = { snapshot: { url: [], data: {}, fragment: null }, fragment: new BehaviorSubject<string | null>(null) };
        registry = { resolve: vi.fn(() => ({ component: FakeEditor })), openFor: vi.fn(() => true) };
        TestBed.configureTestingModule({
            imports: [EditPage],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Dialog, useValue: dialog },
                { provide: Router, useValue: router },
                { provide: CrumbNamesService, useValue: { name: () => undefined } },
                { provide: EditorOpenings, useValue: { read: async () => ({}), choose: async () => undefined } },
                { provide: ActivatedRoute, useValue: route },
                { provide: FilesSpaces, useValue: { all: () => of([{ key: 'personal', rootPath: '/home/u1' }]) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: FileEditorRegistry, useValue: registry },
            ],
        });
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => history.pushState(null, '', base));

    async function open(answer: object = { path: '/notes/a b.txt', mimeType: 'text/plain', type: 'file' }) {
        const fixture = TestBed.createComponent(EditPage);
        fixture.detectChanges();
        // The spaces are asked first: the file itself is asked for once they have answered.
        await new Promise(resolve => setTimeout(resolve, 0));
        const req = http.expectOne('/api/v1/vfs/files?path=%2Fnotes%2Fa%20b.txt');
        if (answer instanceof Error) req.flush({ detail: 'You may not open this file.' }, { status: 403, statusText: 'Forbidden' });
        else req.flush(answer);
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    }

    it('Close goes to the return under the base, or to the dashboard', () => {
        expect(routerReturn('/admin/documents?folder=x', '/admin/')).toBe('/documents?folder=x');
        expect(routerReturn(null, '/admin/')).toBe('/dashboard');
        expect(routerReturn('/site/', '/admin/')).toBe('/dashboard');
    });

    it('opens the registered editor with the file its path names, and Close returns to the page it was opened from', async () => {
        stand(['notes', 'a b.txt']);
        history.pushState({ returnTo: '/content/documents?folder=x' }, '', `${base}files/notes/a%20b.txt#edit`);
        await open();
        expect(dialog.open).toHaveBeenCalledWith(FakeEditor, expect.objectContaining({ data: { node: expect.objectContaining({ path: '/notes/a b.txt' }) } }));
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        closed.next(undefined);
        expect(router.navigateByUrl).toHaveBeenCalledWith('/content/documents?folder=x');
    });

    it('opened by a link, Close goes to the file\'s folder with it selected; a way back off the admin is not followed', async () => {
        for (const kept of [null, { returnTo: 'https://elsewhere.test/' }, { returnTo: '//elsewhere.test/' }]) {
            stand(['notes', 'a b.txt']);
            history.pushState(kept, '', `${base}files/notes/a%20b.txt#edit`);
            await open();
            router.navigate.mockClear();
            closed.next(undefined);
            expect(router.navigate).toHaveBeenCalledWith(['/files', 'notes'], { state: { select: 'a b.txt' } });
            expect(router.navigateByUrl).not.toHaveBeenCalled();
        }
    });

    it('the address before files had one of their own leads to the file\'s, in its place, with its return', async () => {
        stand([], null, {});
        at(`?path=${encodeURIComponent('/home/u1/a.txt')}&return=${encodeURIComponent(base + 'content/documents')}`);
        TestBed.createComponent(EditPage).detectChanges();
        await Promise.resolve();
        http.expectNone(() => true);
        expect(router.navigate).toHaveBeenCalledWith(['/files', 'personal', 'a.txt'], { fragment: 'edit', state: { returnTo: '/content/documents' }, replaceUrl: true });
    });

    it('leaving the address closes the editor and goes nowhere else', async () => {
        stand(['notes', 'a b.txt']);
        const fixture = await open();
        fixture.destroy();
        expect(ref.close).toHaveBeenCalled();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
    });

    it('says why when the address names no file, the server refuses, or no editor is installed', async () => {
        stand(['notes', '..']);
        const none = TestBed.createComponent(EditPage);
        none.detectChanges();
        await none.whenStable();
        none.detectChanges();
        http.expectNone(() => true);
        expect((none.nativeElement as HTMLElement).querySelector('[data-test="edit-refused"]')?.textContent?.trim()).toBe(NO_FILE);
        expect(dialog.open).not.toHaveBeenCalled();

        stand(['notes', 'a b.txt']);
        const refused = await open(new Error('403'));
        expect((refused.nativeElement as HTMLElement).querySelector('[data-test="edit-refused"]')).not.toBeNull();

        registry.resolve.mockReturnValue(null);
        const missing = await open();
        expect((missing.nativeElement as HTMLElement).querySelector('[data-test="edit-refused"]')?.textContent?.trim()).toBe(NO_EDITOR);
        expect(dialog.open).not.toHaveBeenCalled();
    });
});
