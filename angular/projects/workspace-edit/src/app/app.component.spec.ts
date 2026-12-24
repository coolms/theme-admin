import { Component, inject, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { Store } from '@ngxs/store';
import { EDITOR_HOST, HostedSaveRefused, NativeDialogService, ToastService, type HostedCopy, type HostedEditor } from '@coolms/ui-angular';
import { AppComponent, KEEP_YOUR_TEXT } from './app.component';
import { KIT_EDITOR } from './editors/page-kit-editors';
import { pageSession, type FetchLike } from './session/page-api';
import { PAGE_FETCH, PAGE_SESSION, providePage } from './session/page-providers';

/** A kit editor as far as the page knows one. */
@Component({ standalone: true, template: `<p data-test="kit">drawn</p>` })
class FakeKitEditor {
    static last: FakeKitEditor | null = null;
    static drawn = 0;
    static more: Partial<HostedEditor> = {};
    readonly host = inject(EDITOR_HOST)!;
    readonly drawnReadOnly = this.host.readOnly();
    readonly save = vi.fn(async (_version: string): Promise<string> => 'h2');
    constructor() {
        FakeKitEditor.last = this;
        FakeKitEditor.drawn++;
        this.host.register({ save: (v) => this.save(v), text: () => '', ...FakeKitEditor.more });
    }
}

/** A save refused because someone else saved or deleted the file: what the page then offers, and that no edit is lost by it. */
describe('the editors page after a save that was refused', () => {
    const here = `${location.pathname}${location.search}${location.hash}`;
    const asked = { confirm: vi.fn(), input: vi.fn() };
    let files: Map<string, { mimeType: string; content: string; hash: string }>;
    let failing: number | null;
    /** What the server answers waits for this. */
    let held: Promise<void> | null;
    let fixture: ComponentFixture<AppComponent>;

    const fetchFn: FetchLike = async (url, init) => {
        const at = new URL(url, location.origin);
        const answer = (status: number, body: unknown) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(body) });
        if (at.pathname === '/api/v1/workspace/manifest') return answer(200, {});
        await held;
        if (failing !== null) return answer(failing, { detail: 'Not now.' });
        const path = at.searchParams.get('path') ?? '';
        const file = files.get(path);
        if (file === undefined) return answer(404, { detail: 'There is no such file.' });
        if (at.pathname !== '/api/v1/vfs/files/content') {
            return answer(200, { path, name: path.split('/').pop(), mimeType: file.mimeType, contentHash: file.hash, permissions: { read: true, write: true } });
        }
        if (init?.method === 'PUT') return answer(412, {});
        return answer(200, { content: file.content, contentHash: file.hash });
    };

    const q = (t: string): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector(`[data-test="${t}"]`);
    const settle = async (): Promise<void> => {
        for (let i = 0; i < 4; i++) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            fixture.detectChanges();
        }
    };
    const press = async (t: string): Promise<void> => {
        (q(t) as HTMLButtonElement).click();
        await settle();
    };
    const pressSave = async (): Promise<void> => {
        (q('cms-editor-bar-save')!.querySelector('button') as HTMLButtonElement).click();
        await settle();
    };
    /** What the page tells the window it is framed in while this runs. */
    const toldWhile = async (act: () => Promise<void>): Promise<unknown[]> => {
        const told: unknown[] = [];
        const own = Object.getOwnPropertyDescriptor(window, 'parent')!;
        Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage: (message: unknown) => void told.push(message) } });
        try {
            await act();
        } finally {
            Object.defineProperty(window, 'parent', own);
        }
        return told;
    };
    /** The window the page is framed in asks it to leave; what the page tells it. */
    const askToLeave = (): unknown[] => {
        const told: unknown[] = [];
        const frame = { postMessage: (message: unknown) => void told.push(message) };
        const own = Object.getOwnPropertyDescriptor(window, 'parent')!;
        Object.defineProperty(window, 'parent', { configurable: true, value: frame });
        try {
            window.dispatchEvent(Object.assign(new Event('message'), { origin: location.origin, source: frame, data: { type: 'coolms.editor.leave' } }));
        } finally {
            Object.defineProperty(window, 'parent', own);
        }
        return told;
    };
    const view = (): EditorView => EditorView.findFromDOM((fixture.nativeElement as HTMLElement).querySelector('.cm-editor') as HTMLElement)!;

    async function open(path: string): Promise<void> {
        history.replaceState(null, '', `/workspace/edit/?path=${encodeURIComponent(path)}&return=/workspace/drive/#edit`);
        fixture = TestBed.createComponent(AppComponent);
        fixture.detectChanges();
        await settle();
    }

    /** A picture open, changed, and its save refused with this status. */
    async function refused(status: number): Promise<void> {
        await open('/home/u/a.png');
        FakeKitEditor.last!.save.mockRejectedValueOnce(new HostedSaveRefused(status, null));
        FakeKitEditor.last!.host.changed();
        fixture.detectChanges();
        await pressSave();
    }

    beforeEach(() => {
        const items = new Map([
            ['coolms-workspace.token-pair', JSON.stringify({ refreshToken: 'r1', accessToken: 'a1', validUntil: Date.now() + 3_600_000 })],
            ['coolms-workspace.refresh-token', 'r1'],
        ]);
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            value: {
                getItem: (k: string) => items.get(k) ?? null,
                setItem: (k: string, v: string) => void items.set(k, String(v)),
                removeItem: (k: string) => void items.delete(k),
                clear: () => items.clear(),
            },
        });
        files = new Map([
            ['/home/u/a.png', { mimeType: 'image/png', content: '', hash: 'h1' }],
            ['/home/u/a.txt', { mimeType: 'text/plain', content: 'first', hash: 'h1' }],
        ]);
        failing = null;
        held = null;
        FakeKitEditor.drawn = 0;
        FakeKitEditor.more = {};
        asked.confirm.mockReset();
        asked.input.mockReset();
        TestBed.configureTestingModule({
            imports: [AppComponent],
            providers: [
                { provide: PAGE_FETCH, useValue: fetchFn },
                { provide: PAGE_SESSION, useValue: pageSession(fetchFn, location.origin) },
                { provide: Store, useValue: { dispatch: vi.fn(), selectSignal: () => signal(null), selectSnapshot: () => null } },
                { provide: NativeDialogService, useValue: asked },
                { provide: KIT_EDITOR, useValue: async () => FakeKitEditor },
            ],
        });
    });
    afterEach(() => {
        fixture.destroy();
        vi.restoreAllMocks();
        history.replaceState(null, '', here);
    });

    it('Reload of a text file asks, then shows what the other person saved; declined, the edits stay', async () => {
        await open('/home/u/a.txt');
        view().dispatch({ changes: { from: 0, insert: 'my ' } });
        fixture.detectChanges();
        files.set('/home/u/a.txt', { mimeType: 'text/plain', content: 'theirs', hash: 'h9' });
        await pressSave();
        expect(q('we-copy'), 'the text editor makes no new file').toBeNull();

        asked.confirm.mockResolvedValueOnce(false);
        await press('we-reload');
        expect(view().state.doc.toString()).toBe('my first');

        asked.confirm.mockResolvedValueOnce(true);
        await press('we-reload');
        expect(view().state.doc.toString()).toBe('theirs');
        expect(view().state.readOnly).toBe(false);
        expect(q('we-problem')).toBeNull();
    });

    it('changes discarded on the way to reading are gone from the text on the screen', async () => {
        await open('/home/u/a.txt');
        view().dispatch({ changes: { from: 0, insert: 'my ' } });
        fixture.detectChanges();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        await press('cms-editor-bar-read');
        expect(view().state.doc.toString()).toBe('first');
    });

    it('Reload draws a kit editor again on the file as stored; one that cannot be read leaves the edits', async () => {
        await refused(412);
        const before = FakeKitEditor.last!;
        asked.confirm.mockResolvedValue(true);
        failing = 503;
        await press('we-reload');
        expect(q('we-way-on-refused')!.textContent).toBe('Not now.');
        expect(FakeKitEditor.drawn).toBe(1);
        expect(before.host.readOnly()).toBe(false);

        failing = null;
        files.set('/home/u/a.png', { mimeType: 'image/png', content: '', hash: 'h9' });
        await press('we-reload');
        const now = FakeKitEditor.last!;
        expect(FakeKitEditor.drawn).toBe(2);
        expect(now.drawnReadOnly).toBe(false);
        expect(q('we-way-on-refused')).toBeNull();
        now.host.changed();
        fixture.detectChanges();
        await pressSave();
        expect(now.save).toHaveBeenCalledWith('h9');
    });

    it('Reload of a file deleted meanwhile says so, and the edits stay', async () => {
        await refused(412);
        files.delete('/home/u/a.png');
        asked.confirm.mockResolvedValueOnce(true);
        await press('we-reload');
        expect(q('we-reload')).toBeNull();
        expect(q('we-problem')!.textContent).toContain(KEEP_YOUR_TEXT);
        expect(q('we-way-on-refused')).toBeNull();
        expect(FakeKitEditor.drawn).toBe(1);
    });

    it('while a text is read again nothing is typed, and a frame that asks to leave hears that the page stays', async () => {
        await open('/home/u/a.txt');
        view().dispatch({ changes: { from: 0, insert: 'my ' } });
        fixture.detectChanges();
        files.set('/home/u/a.txt', { mimeType: 'text/plain', content: 'theirs', hash: 'h9' });
        await pressSave();
        expect(view().state.readOnly).toBe(false);

        let answer: () => void = () => undefined;
        held = new Promise((resolve) => { answer = resolve; });
        asked.confirm.mockResolvedValueOnce(true);
        await press('we-reload');
        expect(view().state.readOnly).toBe(true);
        const discard = vi.spyOn(window, 'confirm').mockReturnValue(true);
        expect(askToLeave()).toEqual([{ type: 'coolms.editor.stays' }]);
        expect(discard, 'nothing is asked meanwhile').not.toHaveBeenCalled();

        answer();
        await settle();
        expect(view().state.doc.toString()).toBe('theirs');
        expect(view().state.readOnly).toBe(false);
    });

    it('a copy is written, then open under its own address, with what it left out said beside it', async () => {
        let answer: (copy: HostedCopy) => void = () => undefined;
        const copy = vi.fn((_name: string) => new Promise<HostedCopy>((resolve) => { answer = resolve; }));
        FakeKitEditor.more = { copy };
        await refused(412);
        const before = FakeKitEditor.last!;
        asked.input.mockResolvedValueOnce('mine.png');
        await press('we-copy');
        expect(asked.input.mock.calls[0][0]).toMatchObject({ initialValue: 'a (copy).png' });
        expect(copy).toHaveBeenCalledWith('mine.png');
        expect(before.host.readOnly(), 'nothing is typed that the copy would not have').toBe(true);
        files.set('/home/u/mine.png', { mimeType: 'image/png', content: '', hash: 'c1' });
        const told = await toldWhile(async () => {
            answer({ path: '/home/u/mine.png', said: ['One drawing was left out.'] });
            await settle();
        });
        expect(told, 'the frame names the file on the screen').toContainEqual({ type: 'coolms.editor.saved', path: '/home/u/mine.png' });
        expect(new URLSearchParams(location.search).get('path')).toBe('/home/u/mine.png');
        expect(new URLSearchParams(location.search).get('return')).toBe('/workspace/drive/');
        expect(q('cms-editor-bar-name')!.textContent!.trim()).toBe('mine.png');
        expect([...q('we-copied')!.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Saved as a copy: mine.png.', 'One drawing was left out.']);
        const now = FakeKitEditor.last!;
        now.host.changed();
        fixture.detectChanges();
        await pressSave();
        expect(now.save).toHaveBeenCalledWith('c1');
    });

    it('a refused copy keeps the edits and says why; a stored one that does not open is named', async () => {
        const copy = vi.fn().mockRejectedValueOnce(new HostedSaveRefused(409, 'A file of that name exists.')).mockResolvedValueOnce({ path: '/home/u/mine.png' });
        FakeKitEditor.more = { copy };
        await refused(412);
        asked.input.mockResolvedValue('mine.png');
        await press('we-copy');
        expect(q('we-way-on-refused')!.textContent).toBe('A file of that name exists.');
        const told = await toldWhile(() => press('we-copy'));
        expect(q('we-way-on-refused')!.textContent).toContain('Saved as mine.png, but it could not be opened.');
        expect(told, 'the file that stays on the screen is named, not the copy').toEqual([{ type: 'coolms.editor.saved', path: '/home/u/a.png' }]);
        expect(FakeKitEditor.drawn, 'the edits are still here').toBe(1);
        expect(new URLSearchParams(location.search).get('path')).toBe('/home/u/a.png');
    });

    it('a copy whose original version is no longer kept is not offered again; the file can still be read anew', async () => {
        FakeKitEditor.more = { copy: vi.fn().mockRejectedValueOnce(new HostedSaveRefused(410, 'That version is gone.')) };
        await refused(412);
        asked.input.mockResolvedValue('mine.png');
        await press('we-copy');
        expect(q('we-copy')).toBeNull();
        expect(q('we-way-on-refused')!.textContent).toBe(`That version is gone. ${KEEP_YOUR_TEXT}`);
        expect(q('we-reload')).not.toBeNull();
        expect(FakeKitEditor.drawn, 'the edits are still here').toBe(1);
    });

    it('a file deleted meanwhile offers a copy where the editor can make one, else says to keep the text', async () => {
        FakeKitEditor.more = { copy: vi.fn() };
        await refused(404);
        expect(q('we-reload')).toBeNull();
        expect(q('we-copy')).not.toBeNull();
        fixture.destroy();

        FakeKitEditor.more = { copy: vi.fn(), copyNeedsOriginal: true };
        await refused(404);
        expect(q('we-copy')).toBeNull();
        expect(q('we-problem')!.textContent).toContain(KEEP_YOUR_TEXT);
    });
});

/** What an editor says by a notice (a refused link, a copy that was saved) is seen on the page that holds it. */
describe('the editors page shows the notices of its editors', () => {
    let page: ComponentFixture<AppComponent>;

    beforeEach(async () => {
        TestBed.configureTestingModule({
            imports: [AppComponent],
            providers: providePage((async () => new Response(null, { status: 404 })) as typeof fetch, 'https://example.test'),
        });
        page = TestBed.createComponent(AppComponent);
        page.detectChanges();
        await page.whenStable();
    });

    const shown = (): HTMLElement[] => [...(page.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.cms-toast')];

    it('draws a notice once, an error as an alert, and lets it be dismissed', () => {
        expect(shown()).toEqual([]);
        TestBed.inject(ToastService).error('The link leads nowhere.');
        page.detectChanges();
        expect(shown().map((one) => one.querySelector('.cms-toast-message')?.textContent)).toEqual(['The link leads nowhere.']);
        expect(shown()[0].getAttribute('role')).toBe('alert');
        shown()[0].querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click();
        page.detectChanges();
        expect(shown()).toEqual([]);
    });
});
