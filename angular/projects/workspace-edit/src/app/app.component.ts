import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, Injector, OnInit, type Signal, signal, type Type, untracked, viewChild, ViewContainerRef } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
    changed,
    closeEditor,
    editorAddress,
    resolveClose,
    resolveLeave,
    save,
    saveAndClose,
    saveAs,
    saved,
    saveFailed,
    siteAddress,
    switchMode,
    type EditorShellState,
    type Session,
    type ShellAnswer,
} from '@coolms/ui-client';
import {
    CmsEditorBarComponent,
    EDITOR_HOST,
    HostedSaveRefused,
    NativeDialogService,
    ToastOutletComponent,
    copyNameOffer,
    copyNameRefusal,
    type EditorBarCommand,
    type HostedCommand,
    type HostedCopy,
    type HostedEditor,
    type VfsNodeDto,
} from '@coolms/ui-angular';
import { KIT_EDITOR, pageEditorFor } from './editors/page-kit-editors';
import { lacksDocumentEditor } from './editors/page-editor-profiles';
import { keepPage, PictureRefusal } from './editors/page-pictures';
import { shellEditorHost } from './editors/shell-host';
import { asksToLeave, modeTeller, tellFrame } from './bar/frame-messages';
import { editorTrail } from './bar/editor-trail';
import { TextEditorComponent } from './editors/text-editor.component';
import { readText, saveText } from './editors/text-io';
import type { PageEditors } from './open/file-facts';
import { openPage, type PageOpening } from './open/open-page';
import { NOT_AVAILABLE, sharedAddress } from './open/shared-file';
import { kitConfigOf, readEditorsPart, type EditorsPart } from './session/editors-config';
import { PAGE_FETCH, PAGE_SESSION } from './session/page-providers';
import { UnreadableFile } from './session/unreadable-file';
import { Store } from '@ngxs/store';
import { SetAppConfig } from '@coolms/core-angular';

/** A file the page has open, with what it needs to draw it. */
type OpenedFile = Extract<PageOpening, { kind: 'opened' }>;

/** Where the page is served under, and where Close goes when nothing better is known. */
const BASE = '/workspace/';

/** The editors this page has: the kit editors by their MIME types, else text-like kinds in the text editor. */
export const PAGE_EDITORS: PageEditors = {
    editorFor: (mimeType) => pageEditorFor(mimeType),
    viewerFor: () => null,
};

/** Why the text editor offers no Save as: a new file is made only where nothing can be overwritten. */
export const TEXT_SAVE_AS_REASON = 'This file can only be saved in place here.';

/** Said beside a deleted file whose editor can make no copy without it. */
export const KEEP_YOUR_TEXT = 'Copy the text you want to keep before you close.';

/** Said once the file with the changes is on the person's own computer: nothing of them is on the server. */
export const KEPT_ON_THIS_COMPUTER = 'Downloaded with your changes. They are not saved in the shared file.';

/** Why a document is not opened: without its profile the editor would drop what it does not know, and a save would lose it. */
export const NO_DOCUMENT_EDITOR = 'Documents cannot be edited here yet.';

/**
 * The editors page: opens the file its address names as Workspace's signed-in person, draws the bar and the file's
 * editor, saves over the version it opened, tells the frame's host it is ready once the bar with its close is drawn and
 * which mode the file is open in, leaves when the host asks and the person agrees, and closes back to where the person
 * came from.
 */
@Component({
    selector: 'we-root',
    standalone: true,
    imports: [CmsEditorBarComponent, TextEditorComponent, ToastOutletComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(window:dragover)': 'keepPage($event)', '(window:drop)': 'keepPage($event)' },
    template: `
        @switch (opening()?.kind) {
            @case ('refused-address') {
                <main class="we-page"><p role="alert" data-test="we-refused">{{ sentenceOf() }}</p></main>
            }
            @case ('signed-out') {
                <main class="we-page">
                    <p role="alert" data-test="we-signed-out">{{ sentenceOf() }}</p>
                    <a class="cms-btn cms-btn-primary" [href]="base">Sign in</a>
                </main>
            }
            @case ('opened') {
                <cms-editor-bar [state]="state()!" [commands]="commands()" [saveAsReason]="saveAsReason" [trail]="trail()"
                                (pressed)="run($event)" (trailChosen)="go($event)" />
                @if (state()!.problem; as problem) {
                    <div class="we-problem">
                        <p role="alert" data-test="we-problem">{{ problemSaid() }}</p>
                        @if (problem.kind === 'conflict') {
                            <button type="button" class="cms-btn cms-btn-sm" data-test="we-reload" [disabled]="busy()" (click)="reload()">Reload</button>
                        }
                        @if (problem.kind !== 'failed' && copies()) {
                            <button type="button" class="cms-btn cms-btn-sm" data-test="we-copy" [disabled]="busy()" (click)="saveCopy()">Save as a copy</button>
                        }
                        @if (keepsChanges()) {
                            <button type="button" class="cms-btn cms-btn-sm" data-test="we-keep-changes" [disabled]="busy()" (click)="keepChanges()">Download with my changes</button>
                        }
                    </div>
                }
                @if (wayOnRefused(); as why) {
                    <p class="we-problem" role="alert" data-test="we-way-on-refused">{{ why }}</p>
                }
                @if (copied(); as sentences) {
                    <div class="we-copied" role="status" data-test="we-copied">
                        @for (sentence of sentences; track $index) { <p>{{ sentence }}</p> }
                    </div>
                }
                @if (picture.sentence(); as said) {
                    <p class="we-problem" role="alert" data-test="we-picture-refused">{{ said }}</p>
                }
                <main class="we-page">
                    @if (state()!.mode === 'refused') {
                        <p data-test="we-refused" role="alert">{{ state()!.reason }}</p>
                    } @else if (loadRefusal(); as said) {
                        <p data-test="we-refused" role="alert">{{ said }}</p>
                    } @else if (text() !== null && state()!.editor === 'text') {
                        @for (drawing of [textDrawn()]; track drawing) {
                            <we-text-editor [content]="text()!" [readOnly]="state()!.mode !== 'edit' || state()!.saving || busy()" [mimeType]="mimeType()"
                                            (changed)="onChanged()" />
                        }
                    } @else if (state()!.editor === 'hosted') {
                        <div class="we-hosted" data-test="we-hosted"><ng-container #hosted /></div>
                    }
                </main>
            }
        }
        <!-- What the editors say by a notice; it floats over the page and its dialogs. -->
        <app-toast-outlet />
    `,
    styles: [`
        :host { display: flex; flex-direction: column; height: 100%; }
        .we-page { flex: 1; overflow: auto; }
        .we-page > p { padding: 16px; }
        .we-hosted { height: 100%; }
        .we-problem, .we-copied { margin: 0; padding: 8px 12px; border-bottom: 1px solid var(--cms-border); }
        .we-problem { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--cms-danger); }
        .we-problem p, .we-copied p { margin: 0; }
    `],
})
export class AppComponent implements OnInit {
    protected readonly base = BASE;
    protected readonly saveAsReason = TEXT_SAVE_AS_REASON;
    protected readonly opening = signal<PageOpening | null>(null);
    protected readonly state = signal<EditorShellState | null>(null);
    protected readonly text = signal<string | null>(null);
    /** Counts the drawings of the text editor: a new number draws it again, at the text the page holds. */
    protected readonly textDrawn = signal(0);
    protected readonly mimeType = signal('text/plain');
    protected readonly loadRefusal = signal<string | null>(null);
    protected readonly picture = inject(PictureRefusal);
    protected readonly keepPage = keepPage;
    private readonly editor = viewChild(TextEditorComponent);
    /** The commands of the editor drawn, for the bar. */
    private readonly offered = signal<Signal<readonly HostedCommand[]> | null>(null);
    protected readonly commands = computed(() => this.offered()?.() ?? []);
    private readonly hostedSlot = viewChild('hosted', { read: ViewContainerRef });
    /** The kit editor drawn, as it registered itself; the page saves through it. */
    private readonly hosted = signal<HostedEditor | null>(null);
    /** The file is read again or a copy is written: nothing is typed and nothing else is pressed until it is answered. */
    protected readonly busy = signal(false);
    /** Why the file could not be read again, or no copy was made. The refused save is still said above it. */
    protected readonly wayOnRefused = signal<string | null>(null);
    /** The file open is a copy made here: that it is one, and what it left out. */
    protected readonly copied = signal<readonly string[] | null>(null);
    /** The editor that can make no copy any more: the version it opened is no longer kept. */
    private readonly noCopyFrom = signal<HostedEditor | null>(null);
    /** Whether the editor can save its content as a copy, now that the file was saved or deleted by someone else. */
    protected readonly copies = computed(() => {
        const editor = this.hosted();
        return editor?.copy !== undefined && this.noCopyFrom() !== editor && !(this.state()?.problem?.kind === 'deleted' && editor.copyNeedsOriginal === true);
    });
    /** Whether the person can take the file with their changes in it, after a save that was refused: of a shared file. */
    protected readonly keepsChanges = computed(() => {
        const editor = this.hosted();
        const problem = this.state()?.problem ?? null;
        return problem !== null && problem.kind !== 'deleted' && editor?.withChanges !== undefined && this.noCopyFrom() !== editor;
    });
    /** What the page says of a save that was refused. */
    protected readonly problemSaid = computed(() => {
        const problem = this.state()?.problem ?? null;
        const o = this.opening();
        if (problem === null) return '';
        if (problem.kind !== 'deleted') return problem.sentence;
        if (o?.kind === 'opened' && o.address.space !== undefined) return NOT_AVAILABLE;
        return this.copies() ? problem.sentence : `${problem.sentence} ${KEEP_YOUR_TEXT}`;
    });
    private readonly host = shellEditorHost(this.state, this.busy, (editor) => this.hosted.set(editor), (commands) => this.offered.set(commands));
    private readonly injector = inject(Injector);
    private readonly fetchFn = inject(PAGE_FETCH);
    private readonly session: Session = inject(PAGE_SESSION);
    private readonly store = inject(Store);
    private readonly dialogs = inject(NativeDialogService);
    private readonly kitEditor = inject(KIT_EDITOR);
    /** What the hosted editors read of the manifest, once it was asked for. */
    private editors: EditorsPart | null = null;
    /** The host has been told the page is ready: from then on it hears the mode. */
    private readonly ready = signal(false);
    private readonly tellMode = modeTeller(window);
    /** Whether the server could read the file. */
    private readonly unreadable = inject(UnreadableFile);
    /** Set when the page closed: what a leave the host asked for came to. */
    private closed = false;
    /** Where a chosen trail link leads, while the page closes to go there. */
    private goingTo: string | null = null;

    /** Where the file lives, from the folder address the host passed: Home / section / folders. */
    protected readonly trail = computed(() => {
        const o = this.opening();
        return o !== null && o.kind === 'opened' ? editorTrail(o.address.returnTo, BASE) : [];
    });

    /** A trail link: the page closes as Close does, asking first if something is unsaved, then goes there. */
    protected go(href: string): void {
        const s = this.state();
        if (s === null || this.busy() || !siteAddress(href)) return;
        this.goingTo = href;
        try {
            this.apply(closeEditor(s), 'close');
        } finally {
            this.goingTo = null;
        }
    }

    constructor() {
        effect(() => {
            const mode = this.state()?.mode;
            if (this.ready() && (mode === 'edit' || mode === 'view')) this.tellMode(mode);
        });
        effect(() => {
            const said = this.unreadable.said();
            const o = untracked(this.opening);
            if (!this.ready() || said === null || o?.kind !== 'opened') return;
            tellFrame(window, { type: 'coolms.editor.unreadable', path: o.address.path, reason: said.reason });
        });
        const heard = (event: MessageEvent): void => {
            if (asksToLeave(event, window)) this.leave();
        };
        window.addEventListener('message', heard);
        inject(DestroyRef).onDestroy(() => window.removeEventListener('message', heard));
    }

    async ngOnInit(): Promise<void> {
        const opening = await this.open(location.href);
        if (opening.kind !== 'opened') {
            this.opening.set(opening);
            return;
        }
        // The hosted editors' addresses, as the Workspace manifest gives them; the store keeps none it was not given.
        this.editors = await readEditorsPart(this.session, this.fetchFn, location.origin);
        if (this.editors !== null) this.store.dispatch(new SetAppConfig(kitConfigOf(this.editors)));
        const lacking = this.lacks(opening);
        const state: EditorShellState = lacking ? { ...opening.state, mode: 'refused', canEdit: false, reason: NO_DOCUMENT_EDITOR } : opening.state;
        this.state.set(state);
        this.mimeType.set(opening.mimeType);
        // Last: what the page draws reads the state above.
        this.opening.set(opening);
        // Ready once the bar with its close is drawn: from then on the page alone closes the frame.
        afterNextRender(() => {
            tellFrame(window, { type: 'coolms.editor.ready', path: opening.address.path });
            this.ready.set(true);
        }, { injector: this.injector });
        if (lacking) return;
        if (opening.state.editor === 'hosted') {
            afterNextRender(() => void this.drawHosted(), { injector: this.injector });
            return;
        }
        if (opening.state.editor === 'text') {
            const read = await readText(this.session, this.fetchFn, location.origin, opening.address.path);
            if (read.kind === 'refused') {
                this.loadRefusal.set(read.sentence ?? 'The file could not be read.');
                return;
            }
            this.text.set(read.content);
        }
    }

    /** The file an address of this page names, read as Workspace's person. */
    private open(href: string): Promise<PageOpening> {
        return openPage({
            href,
            origin: location.origin,
            base: BASE,
            editorPath: this.editorPath(),
            fetch: this.fetchFn,
            session: this.session,
            editors: PAGE_EDITORS,
        });
    }

    private editorPath(): string {
        return new URL(document.baseURI).pathname;
    }

    private lacks(opening: OpenedFile): boolean {
        return opening.state.editor === 'hosted' && lacksDocumentEditor(opening.mimeType, this.editors);
    }

    protected sentenceOf(): string {
        const o = this.opening();
        return o !== null && o.kind !== 'opened' ? o.sentence : '';
    }

    protected onChanged(): void {
        const s = this.state();
        if (s !== null) this.state.set(changed(s));
    }

    protected run(command: EditorBarCommand): void {
        const s = this.state();
        if (s === null || this.busy()) return;
        if (typeof command === 'object') return this.apply(switchMode(s, command.mode), 'leave');
        switch (command) {
            case 'save': return this.apply(save(s));
            case 'save-and-close': return this.apply(saveAndClose(s));
            case 'save-as': return this.apply(saveAs(s));
            case 'close': return this.apply(closeEditor(s), 'close');
        }
    }

    /**
     * The frame's host asks the page to close, as its Back does: what the bar's Close does, with the question when
     * something is unsaved. The host hears `closed`, or `stays` when the file is still open.
     */
    private leave(): void {
        const s = this.state();
        if (s === null) return;
        if (this.busy()) {
            tellFrame(window, { type: 'coolms.editor.stays' });
            return;
        }
        this.closed = false;
        this.apply(closeEditor(s), 'close');
        if (!this.closed) tellFrame(window, { type: 'coolms.editor.stays' });
    }

    /** The shell's answer carried out. */
    private apply([next, answer]: [EditorShellState, ShellAnswer], asked: 'close' | 'leave' = 'close'): void {
        this.state.set(next);
        switch (answer.kind) {
            case 'save': void this.saveNow(answer.version); return;
            case 'close': this.finish(answer.saved); return;
            case 'ask': {
                const discard = window.confirm('Discard the changes?');
                const choice = discard ? 'discard' : 'cancel';
                const [after, then] = asked === 'close' ? resolveClose(next, choice) : resolveLeave(next, choice);
                this.state.set(after);
                if (then.kind === 'close') this.finish(then.saved);
                if (then.kind === 'revert') this.revert();
                return;
            }
            default: return;
        }
    }

    /**
     * Someone else saved the file first: theirs is shown in place of the edits, once the person agrees to lose them. When
     * it cannot be read, everything stays as it is and the page says why.
     */
    protected async reload(): Promise<void> {
        if (this.busy() || !await this.dialogs.confirm({
            title: 'Reload the file', message: 'Your changes since your last save will be lost.', confirmLabel: 'Reload', danger: true,
        })) return;
        await this.wayOn(async () => this.show(await this.read(location.href)));
    }

    /** The edits saved as a new file beside this one, which is open afterwards; this file stays as it is stored. */
    protected async saveCopy(): Promise<void> {
        const o = this.opening();
        if (this.busy() || o === null || o.kind !== 'opened') return;
        const name = await this.dialogs.input({
            title: 'Save as a copy', label: 'File name', initialValue: copyNameOffer(o.state.name), confirmLabel: 'Save', required: true,
            validator: copyNameRefusal,
        });
        if (name === null) return;
        let written: HostedCopy | null = null;
        await this.wayOn(async () => {
            const editor = this.hosted();
            if (editor?.copy === undefined) throw new HostedSaveRefused(0, 'The editor is not ready to save.');
            const copy = await editor.copy(name.trim());
            written = copy;
            const address = editorAddress({ ...o.address, path: copy.path, mode: 'edit' }, this.editorPath());
            const read = await this.read(new URL(address, location.origin).href);
            // The page names the copy from here on, so a reload of it opens the copy.
            window.history.replaceState(window.history.state, '', address);
            this.show(read);
            // Said once it is on the screen: the frame's host names the file by this path.
            tellFrame(window, { type: 'coolms.editor.saved', path: copy.path });
            this.copied.set([`Saved as a copy: ${read.opening.state.name}.`, ...(copy.said ?? [])]);
        }, () => written);
    }

    /**
     * The file as it was opened with the changes made here, to the person's own computer. Nothing is written on the
     * server and the edits stay, so another way on is still open.
     */
    protected async keepChanges(): Promise<void> {
        const s = this.state();
        const editor = this.hosted();
        if (this.busy() || s === null || editor?.withChanges === undefined) return;
        const { version, name } = s;
        this.copied.set(null);
        await this.wayOn(async () => {
            const file = await editor.withChanges!(version);
            const url = URL.createObjectURL(file);
            const link = document.createElement('a');
            link.href = url;
            link.download = name;
            link.click();
            // On the next tick: the browser reads the address after the click returns.
            setTimeout(() => URL.revokeObjectURL(url), 0);
            this.copied.set([KEPT_ON_THIS_COMPUTER]);
        });
    }

    /**
     * Reload, a copy or a download carried out: nothing is typed or pressed while it runs, and a refusal is said under the refused
     * save, which stays with its ways on. `written` answers the copy that is stored though it could not be opened.
     */
    private async wayOn(act: () => Promise<void>, written: () => HostedCopy | null = () => null): Promise<void> {
        this.busy.set(true);
        this.wayOnRefused.set(null);
        try {
            await act();
        } catch (err: unknown) {
            const copy = written();
            const why = (err instanceof HostedSaveRefused ? err.sentence : null)
                ?? (copy === null ? 'This did not work. Try again.' : 'Try to open it from its folder.');
            const name = copy?.path.slice(copy.path.lastIndexOf('/') + 1);
            this.wayOnRefused.set(copy === null ? why : `Saved as ${name}, but it could not be opened. ${why}`);
            const o = this.opening();
            // The folder has a new file, and the page still shows the one it had: that one is named.
            if (copy !== null && o?.kind === 'opened') tellFrame(window, { type: 'coolms.editor.saved', path: o.address.path });
            const s = this.state();
            if (s !== null && copy === null && err instanceof HostedSaveRefused && err.status === 404) {
                // Deleted in the meantime: from here on the page says that, and offers what is left to do.
                this.wayOnRefused.set(null);
                this.state.set(saveFailed(s, 404, null));
            } else if (copy === null && err instanceof HostedSaveRefused && err.status === 410) {
                this.noCopyFrom.set(this.hosted());
                this.wayOnRefused.set(`${why} ${KEEP_YOUR_TEXT}`);
            }
        } finally {
            this.busy.set(false);
        }
    }

    /** A file read whole before anything on the page changes; refused with the server's sentence when it cannot be. */
    private async read(href: string): Promise<{ opening: OpenedFile; text: string | null }> {
        const opening = await this.open(href);
        if (opening.kind !== 'opened') throw new HostedSaveRefused(0, opening.sentence);
        if (opening.state.mode === 'refused') throw new HostedSaveRefused(opening.refusedWith ?? 0, opening.state.reason);
        if (this.lacks(opening)) throw new HostedSaveRefused(0, NO_DOCUMENT_EDITOR);
        if (opening.state.editor !== 'text') return { opening, text: null };
        const read = await readText(this.session, this.fetchFn, location.origin, opening.address.path);
        if (read.kind === 'refused') throw new HostedSaveRefused(read.status, read.sentence);
        return { opening, text: read.content };
    }

    /** Another content in place of the edits. The editor goes first, and its unsaved-changes watch with it. */
    private show({ opening, text }: { opening: OpenedFile; text: string | null }): void {
        this.hostedSlot()?.clear();
        this.hosted.set(null);
        this.offered.set(null);
        this.copied.set(null);
        this.picture.sentence.set(null);
        this.text.set(text);
        this.textDrawn.update((n) => n + 1);
        this.mimeType.set(opening.mimeType);
        this.state.set(opening.state);
        this.opening.set(opening);
        if (opening.state.editor === 'hosted') afterNextRender(() => void this.drawHosted(), { injector: this.injector });
    }

    /** Saves the editor's text over the version opened; the shell takes the new version, or the failure. */
    private async saveNow(version: string): Promise<void> {
        this.wayOnRefused.set(null);
        this.copied.set(null);
        const o = this.opening();
        if (o !== null && o.kind === 'opened' && this.state()?.editor === 'hosted') return this.saveHosted(version, o.address.path);
        const editor = this.editor();
        if (o === null || o.kind !== 'opened' || !editor) return;
        const written = editor.text();
        const result = await saveText(this.session, this.fetchFn, location.origin, o.address.path, written, version);
        const s = this.state();
        if (s === null) return;
        if (result.kind === 'failed') {
            this.state.set(saveFailed(s, result.status, result.sentence));
            return;
        }
        const [after, then] = saved(s, result.version);
        this.state.set(after);
        // A later discard goes back to what was saved, not to what was first opened.
        this.text.set(written);
        tellFrame(window, { type: 'coolms.editor.saved', path: o.address.path });
        if (then.kind === 'close') this.finish(true);
    }

    /**
     * The kit editor for the opened file drawn under the bar, loaded on first use, with the node the server answered and
     * the shell as its host; an editor that cannot be loaded is said, not guessed.
     */
    private async drawHosted(): Promise<void> {
        const o = this.opening();
        if (o === null || o.kind !== 'opened') return;
        const node = o.node as VfsNodeDto;
        let component: Type<unknown> | null = null;
        try {
            component = await (this.kitEditor(o.mimeType) ?? Promise.resolve(null));
        } catch {
            component = null;
        }
        const slot = this.hostedSlot();
        if (!slot) return;
        if (!component) {
            this.loadRefusal.set('The editor for this kind of file could not be loaded.');
            return;
        }
        this.hosted.set(null);
        this.offered.set(null);
        slot.clear();
        // A file somebody shared is read and saved by its id, at addresses of its own.
        const address = o.address.space === undefined ? null : sharedAddress(o.address.path, o.mimeType);
        slot.createComponent(component, {
            injector: Injector.create({
                parent: this.injector,
                providers: [
                    { provide: DIALOG_DATA, useValue: { node } },
                    { provide: EDITOR_HOST, useValue: address === null ? this.host : { ...this.host, address } },
                ],
            }),
        });
    }

    /** The kit editor saves over the version the shell holds; the shell takes the new version, or the refusal. */
    private async saveHosted(version: string, path: string): Promise<void> {
        const editor = this.hosted();
        if (editor === null) {
            const s = this.state();
            if (s !== null) this.state.set(saveFailed(s, 0, 'The editor is not ready to save.'));
            return;
        }
        try {
            const written = await editor.save(version);
            const s = this.state();
            if (s === null) return;
            const [after, then] = saved(s, written);
            this.state.set(after);
            tellFrame(window, { type: 'coolms.editor.saved', path });
            if (then.kind === 'close') this.finish(true);
        } catch (err: unknown) {
            const s = this.state();
            if (s === null) return;
            const refused = err instanceof HostedSaveRefused ? err : new HostedSaveRefused(0, null);
            this.state.set(saveFailed(s, refused.status, refused.sentence));
        }
    }

    /** The changes discarded: the editor is drawn again at the file or text it opened. */
    private revert(): void {
        if (this.state()?.editor === 'hosted') {
            void this.drawHosted();
            return;
        }
        this.textDrawn.update((n) => n + 1);
    }

    /** Closed: the frame's host is told and closes it; a page opened directly returns to where the person came from. */
    private finish(saved: boolean): void {
        const o = this.opening();
        if (o === null || o.kind !== 'opened') return;
        this.closed = true;
        const to = this.goingTo;
        if (to !== null) {
            if (tellFrame(window, { type: 'coolms.editor.go', href: to })) return;
            location.assign(to);
            return;
        }
        if (tellFrame(window, { type: 'coolms.editor.closed', path: o.address.path, saved })) return;
        location.assign(o.address.returnTo ?? BASE);
    }
}
