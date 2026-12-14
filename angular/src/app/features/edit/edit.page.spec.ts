import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dialog } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { Subject } from 'rxjs';
import { FileEditorRegistry } from '@coolms/ui-angular';
import { EditPage, NO_EDITOR, routerReturn } from './edit.page';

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
    let router: { navigateByUrl: ReturnType<typeof vi.fn> };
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
        router = { navigateByUrl: vi.fn(async () => true) };
        registry = { resolve: vi.fn(() => ({ component: FakeEditor })), openFor: vi.fn(() => true) };
        TestBed.configureTestingModule({
            imports: [EditPage],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Dialog, useValue: dialog },
                { provide: Router, useValue: router },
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

    it('opens the registered editor with the file, and Close returns where the person came from', async () => {
        at(`?path=${encodeURIComponent('/notes/a b.txt')}&return=${encodeURIComponent(base + 'documents?folder=x')}`);
        await open();
        expect(dialog.open).toHaveBeenCalledWith(FakeEditor, expect.objectContaining({ data: { node: expect.objectContaining({ path: '/notes/a b.txt' }) } }));
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        closed.next(undefined);
        expect(router.navigateByUrl).toHaveBeenCalledWith('/documents?folder=x');
    });

    it('a return off the admin is not followed', async () => {
        at(`?path=${encodeURIComponent('/notes/a b.txt')}&return=${encodeURIComponent('https://elsewhere.test/')}`);
        await open();
        closed.next(undefined);
        expect(router.navigateByUrl).toHaveBeenCalledWith('/dashboard');
    });

    it('leaving the address closes the editor and goes nowhere else', async () => {
        at(`?path=${encodeURIComponent('/notes/a b.txt')}`);
        const fixture = await open();
        fixture.destroy();
        expect(ref.close).toHaveBeenCalled();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
    });

    it('says why when the address names no file, the server refuses, or no editor is installed', async () => {
        at('');
        const none = TestBed.createComponent(EditPage);
        none.detectChanges();
        await none.whenStable();
        none.detectChanges();
        http.expectNone(() => true);
        expect((none.nativeElement as HTMLElement).querySelector('[data-test="edit-refused"]')?.textContent?.trim()).not.toBe('');
        expect(dialog.open).not.toHaveBeenCalled();

        at(`?path=${encodeURIComponent('/notes/a b.txt')}`);
        const refused = await open(new Error('403'));
        expect((refused.nativeElement as HTMLElement).querySelector('[data-test="edit-refused"]')).not.toBeNull();

        registry.resolve.mockReturnValue(null);
        const missing = await open();
        expect((missing.nativeElement as HTMLElement).querySelector('[data-test="edit-refused"]')?.textContent?.trim()).toBe(NO_EDITOR);
        expect(dialog.open).not.toHaveBeenCalled();
    });
});
