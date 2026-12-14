import { Component, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DIALOG_DATA, Dialog } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { EDITOR_HOST, FileEditorRegistry, HostedSaveRefused, type EditorHost } from '@coolms/ui-angular';
import { EditPage, HOSTED_EDITORS, REDRAWN_ON_MODE } from './edit.page';

/** Stands in for a hosted editor: holds the host it was given and the save it registers. */
@Component({ standalone: true, template: '<div data-test="fake-editor"></div>' })
class FakeHostedEditor {
    static last: FakeHostedEditor | null = null;
    static drawn = 0;
    readonly host = inject(EDITOR_HOST);
    readonly data = inject(DIALOG_DATA) as { node: { path: string } };
    readonly save = vi.fn(async (_version: string): Promise<string> => 'h2');
    constructor() {
        FakeHostedEditor.last = this;
        FakeHostedEditor.drawn++;
        this.host.register({ save: (v) => this.save(v), text: () => 'text' });
    }
}

/**
 * A hosted editor is drawn in the edit page under the editor bar: the shell opens it from the rights the server
 * answered, its changes enable Save, Save goes through the editor over the version held and takes the new one, a
 * refusal is said under the bar, read only follows the mode, and Close removes the editor before returning.
 */
describe('the admin edit address draws a hosted editor', () => {
    const redrawn = new Set<unknown>();
    let http: HttpTestingController;
    let router: { navigateByUrl: ReturnType<typeof vi.fn> };
    let dialog: { open: ReturnType<typeof vi.fn> };
    const base = new URL('.', document.baseURI).pathname;

    beforeEach(() => {
        FakeHostedEditor.last = null;
        FakeHostedEditor.drawn = 0;
        redrawn.clear();
        router = { navigateByUrl: vi.fn(async () => true) };
        dialog = { open: vi.fn() };
        TestBed.configureTestingModule({
            imports: [EditPage],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Dialog, useValue: dialog },
                { provide: Router, useValue: router },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: FileEditorRegistry, useValue: { resolve: () => ({ component: FakeHostedEditor }), openFor: vi.fn() } },
                { provide: HOSTED_EDITORS, useValue: new Set([FakeHostedEditor]) },
                { provide: REDRAWN_ON_MODE, useValue: redrawn },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        history.pushState(null, '', `${base}edit?path=${encodeURIComponent('/notes/a.txt')}&return=${encodeURIComponent(base + 'vfs?path=%2Fnotes')}`);
    });
    afterEach(() => history.pushState(null, '', base));

    async function open(write = true): Promise<ComponentFixture<EditPage>> {
        const fixture = TestBed.createComponent(EditPage);
        fixture.detectChanges();
        http.expectOne('/api/v1/vfs/files?path=%2Fnotes%2Fa.txt').flush({
            path: '/notes/a.txt', name: 'a.txt', mimeType: 'text/plain', type: 'file', contentHash: 'h1',
            permissions: { read: true, write, execute: false },
        });
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    }

    const q = (f: ComponentFixture<EditPage>, t: string): HTMLElement | null =>
        (f.nativeElement as HTMLElement).querySelector(`[data-test="${t}"]`);
    const host = (): EditorHost => FakeHostedEditor.last!.host;
    const save = (f: ComponentFixture<EditPage>): void => {
        (q(f, 'cms-editor-bar-save')!.querySelector('button') as HTMLButtonElement).click();
        f.detectChanges();
    };

    it('draws the bar and the editor in the page with the file, editing where the person may write', async () => {
        const f = await open();
        expect(dialog.open).not.toHaveBeenCalled();
        expect(q(f, 'cms-editor-bar-name')!.textContent!.trim()).toBe('a.txt');
        expect(q(f, 'fake-editor')).not.toBeNull();
        expect(FakeHostedEditor.last!.data.node.path).toBe('/notes/a.txt');
        expect(host().readOnly()).toBe(false);
    });

    it('a person who may only read gets the reason and a read only editor', async () => {
        const f = await open(false);
        expect(q(f, 'cms-editor-bar-reason')).not.toBeNull();
        expect(host().readOnly()).toBe(true);
    });

    it('a change enables Save; Save goes through the editor over the version held and takes the new one', async () => {
        const f = await open();
        host().changed();
        f.detectChanges();
        save(f);
        await f.whenStable();
        expect(FakeHostedEditor.last!.save).toHaveBeenCalledWith('h1');
        host().changed();
        f.detectChanges();
        save(f);
        await f.whenStable();
        expect(FakeHostedEditor.last!.save).toHaveBeenLastCalledWith('h2');
    });

    it('a refused save is said under the bar, and nothing closes', async () => {
        const f = await open();
        FakeHostedEditor.last!.save.mockRejectedValueOnce(new HostedSaveRefused(412, 'The file was changed since it was opened.'));
        host().changed();
        f.detectChanges();
        save(f);
        await f.whenStable();
        f.detectChanges();
        expect(q(f, 'edit-problem')).not.toBeNull();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
    });

    it('the editor refusing the file leaves it readable with the reason, and no Save', async () => {
        const f = await open();
        host().refused('This file could not be read, so it cannot be edited here.');
        f.detectChanges();
        expect(q(f, 'cms-editor-bar-reason')!.textContent!.trim()).toBe('This file could not be read, so it cannot be edited here.');
        expect(host().readOnly()).toBe(true);
    });

    it('Close removes the editor, then returns where the person came from', async () => {
        const f = await open();
        (q(f, 'cms-editor-bar-close') as HTMLButtonElement).click();
        f.detectChanges();
        expect(q(f, 'fake-editor')).toBeNull();
        expect(router.navigateByUrl).toHaveBeenCalledWith('/vfs?path=%2Fnotes');
    });

    const pressMode = (f: ComponentFixture<EditPage>, mode: 'read' | 'edit'): void => {
        (q(f, `cms-editor-bar-${mode}`) as HTMLButtonElement).click();
        f.detectChanges();
    };

    it('an editor that switches in place is not drawn again when the mode changes', async () => {
        const f = await open();
        pressMode(f, 'read');
        expect(host().readOnly()).toBe(true);
        expect(FakeHostedEditor.drawn).toBe(1);
    });

    it('an editor that takes its mode when drawn is drawn again in the new mode, with nothing unsaved', async () => {
        redrawn.add(FakeHostedEditor);
        const f = await open();
        expect(FakeHostedEditor.drawn).toBe(1);
        pressMode(f, 'read');
        expect(FakeHostedEditor.drawn).toBe(2);
        expect(FakeHostedEditor.last!.host.readOnly()).toBe(true);
        pressMode(f, 'edit');
        expect(FakeHostedEditor.drawn).toBe(3);
        expect(FakeHostedEditor.last!.host.readOnly()).toBe(false);
    });
});
