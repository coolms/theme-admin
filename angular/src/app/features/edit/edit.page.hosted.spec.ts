import { Component, inject } from '@angular/core';
import { EDITOR_KINDS, EditorOpenings, type EditorKind } from './editor-opening';
import { CrumbNamesService } from '../../shell/crumb-names.service';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DIALOG_DATA, Dialog } from '@angular/cdk/dialog';
import { ActivatedRoute, Router, UrlSegment } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { Store } from '@ngxs/store';
import { EDITOR_HOST, FileEditorRegistry, HostedSaveRefused, type EditorHost } from '@coolms/ui-angular';
import { FilesSpaces } from '../vfs/files-spaces.service';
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
const kinds = new Map<unknown, EditorKind>();
const openings = { chosen: {} as Record<string, unknown>, read: async function (this: { chosen: Record<string, unknown> }) { return openings.chosen; }, choose: vi.fn(async () => undefined) };

describe('the admin edit address draws a hosted editor', () => {
    const redrawn = new Set<unknown>();
    let http: HttpTestingController;
    let router: { navigateByUrl: ReturnType<typeof vi.fn>; navigate: ReturnType<typeof vi.fn>; url: string };
    /** The address the page stands at: the names after its base, how the file is open, and the base itself. */
    let route: { snapshot: { url: UrlSegment[]; data: Record<string, unknown>; fragment: string | null }; fragment: BehaviorSubject<string | null> };
    function stand(names: string[], fragment: string | null = 'edit', data: Record<string, unknown> = { openFileBase: '/files' }): void {
        route.snapshot = { url: names.map(name => new UrlSegment(name, {})), data, fragment };
        route.fragment.next(fragment);
    }
    let dialog: { open: ReturnType<typeof vi.fn> };
    const base = new URL('.', document.baseURI).pathname;

    beforeEach(() => {
        FakeHostedEditor.last = null;
        FakeHostedEditor.drawn = 0;
        kinds.clear();
        openings.chosen = {};
        openings.choose.mockClear();
        redrawn.clear();
        router = { navigateByUrl: vi.fn(async () => true), navigate: vi.fn(async () => true), url: '/' };
        route = { snapshot: { url: [], data: {}, fragment: null }, fragment: new BehaviorSubject<string | null>(null) };
        dialog = { open: vi.fn() };
        TestBed.configureTestingModule({
            imports: [EditPage],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Dialog, useValue: dialog },
                { provide: Router, useValue: router },
                { provide: CrumbNamesService, useValue: { name: () => undefined } },
                { provide: EditorOpenings, useValue: openings },
                { provide: EDITOR_KINDS, useValue: kinds },
                { provide: ActivatedRoute, useValue: route },
                { provide: FilesSpaces, useValue: { all: () => of([{ key: 'personal', rootPath: '/home/u1' }]) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: FileEditorRegistry, useValue: { resolve: () => ({ component: FakeHostedEditor }), openFor: vi.fn() } },
                { provide: HOSTED_EDITORS, useValue: new Set([FakeHostedEditor]) },
                { provide: REDRAWN_ON_MODE, useValue: redrawn },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        stand(['notes', 'a.txt']);
        history.pushState({ returnTo: '/files/notes' }, '', `${base}files/notes/a.txt#edit`);
    });
    afterEach(() => history.pushState(null, '', base));

    it('opens where the person last put its kind, else where its kind does, and moves in place, keeping the choice', async () => {
        kinds.set(FakeHostedEditor, { kind: 'text', opening: 'window' });
        let f = await open();
        await f.whenStable(); f.detectChanges();
        expect((f.nativeElement as HTMLElement).classList.contains('edit--window')).toBe(true);
        (q(f, 'cms-editor-bar-opening') as HTMLButtonElement).click();
        f.detectChanges();
        expect((f.nativeElement as HTMLElement).classList.contains('edit--window')).toBe(false);
        expect(openings.choose).toHaveBeenCalledWith('text', 'content');
        expect(FakeHostedEditor.drawn).toBe(1);
        f.destroy();

        openings.chosen = { text: 'content' };
        f = await open();
        await f.whenStable(); f.detectChanges();
        expect((f.nativeElement as HTMLElement).classList.contains('edit--window')).toBe(false);
        expect(q(f, 'cms-editor-bar-opening')!.getAttribute('aria-pressed')).toBe('false');
    });

    it('an editor whose kind is not known has no button and stays in the page', async () => {
        const f = await open();
        expect(q(f, 'cms-editor-bar-opening')).toBeNull();
        expect((f.nativeElement as HTMLElement).classList.contains('edit--window')).toBe(false);
    });

    async function open(write = true): Promise<ComponentFixture<EditPage>> {
        const fixture = TestBed.createComponent(EditPage);
        fixture.detectChanges();
        // The spaces are asked first: the file itself is asked for once they have answered.
        await new Promise(resolve => setTimeout(resolve, 0));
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

    it('a change enables Save; Save goes through the editor over the version held, ends in Read, and takes the new one', async () => {
        const f = await open();
        host().changed();
        f.detectChanges();
        save(f);
        await f.whenStable();
        f.detectChanges();
        expect(FakeHostedEditor.last!.save).toHaveBeenCalledWith('h1');
        // A save that succeeds ends in Read with what was saved; Edit again for the next change.
        expect(host().readOnly()).toBe(true);
        (q(f, 'cms-editor-bar-edit') as HTMLButtonElement).click();
        f.detectChanges();
        host().changed();
        f.detectChanges();
        save(f);
        await f.whenStable();
        expect(FakeHostedEditor.last!.save).toHaveBeenLastCalledWith('h2');
    });

    it('changed while the save runs: not drawn again, still editing, and the next Save goes over the new version', async () => {
        redrawn.add(FakeHostedEditor);
        const f = await open();
        const editor = FakeHostedEditor.last!;
        let answer: (version: string) => void = () => undefined;
        editor.save.mockImplementationOnce(() => new Promise<string>(resolve => { answer = resolve; }));
        host().changed();
        f.detectChanges();
        save(f);
        host().changed();
        answer('h2');
        await f.whenStable();
        f.detectChanges();
        expect(FakeHostedEditor.last).toBe(editor);
        expect(host().readOnly()).toBe(false);

        // Nothing changes during this one: it ends in Read, and only then is the editor drawn again.
        save(f);
        await f.whenStable();
        expect(editor.save).toHaveBeenLastCalledWith('h2');
        expect(FakeHostedEditor.drawn).toBe(2);
        expect(host().readOnly()).toBe(true);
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
        expect(router.navigateByUrl).toHaveBeenCalledWith('/files/notes');
    });

    const pressMode = (f: ComponentFixture<EditPage>, mode: 'read' | 'edit'): void => {
        (q(f, `cms-editor-bar-${mode}`) as HTMLButtonElement).click();
        f.detectChanges();
    };

    it('the address says the mode, in its own place: switching makes no entry of the history', async () => {
        const f = await open();
        expect(router.navigate).not.toHaveBeenCalled();
        pressMode(f, 'read');
        expect(router.navigate).toHaveBeenCalledTimes(1);
        expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({ fragment: 'view', replaceUrl: true }));
    });

    it('#view opens for reading, with Edit at hand; an address changed by hand is followed', async () => {
        stand(['notes', 'a.txt'], 'view');
        const f = await open();
        expect(host().readOnly()).toBe(true);
        expect(q(f, 'cms-editor-bar-edit')).not.toBeNull();
        route.fragment.next('edit');
        f.detectChanges();
        expect(host().readOnly()).toBe(false);
    });

    it('#edit without the right to write is reading, and the address says so', async () => {
        await open(false);
        expect(router.navigate).toHaveBeenCalledWith([], expect.objectContaining({ fragment: 'view', replaceUrl: true }));
    });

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
