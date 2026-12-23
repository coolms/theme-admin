import { ChangeDetectionStrategy, Component, DestroyRef, Injector, OnInit, ViewContainerRef, type Signal, type Type, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
    changed,
    closeEditor,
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
    type EditorBarCommand,
    type HostedCommand,
    type HostedEditor,
    type VfsNodeDto,
} from '@coolms/ui-angular';
import { loadKitEditor, pageEditorFor } from './editors/page-kit-editors';
import { lacksDocumentEditor } from './editors/page-editor-profiles';
import { keepPage, PictureRefusal } from './editors/page-pictures';
import { shellEditorHost } from './editors/shell-host';
import { asksToLeave, modeTeller, tellFrame } from './bar/frame-messages';
import { editorTrail } from './bar/editor-trail';
import { TextEditorComponent } from './editors/text-editor.component';
import { readText, saveText } from './editors/text-io';
import type { PageEditors } from './open/file-facts';
import { openPage, type PageOpening } from './open/open-page';
import { kitConfigOf, readEditorsPart } from './session/editors-config';
import { PAGE_FETCH, PAGE_SESSION } from './session/page-providers';
import { Store } from '@ngxs/store';
import { SetAppConfig } from '@coolms/core-angular';

/** Where the page is served under, and where Close goes when nothing better is known. */
const BASE = '/workspace/';

/** The editors this page has: the kit editors by their MIME types, else text-like kinds in the text editor. */
export const PAGE_EDITORS: PageEditors = {
    editorFor: (mimeType) => pageEditorFor(mimeType),
    viewerFor: () => null,
};

/** Why the text editor offers no Save as: a new file is made only where nothing can be overwritten. */
export const TEXT_SAVE_AS_REASON = 'This file can only be saved in place here.';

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
    imports: [CmsEditorBarComponent, TextEditorComponent],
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
                    <p class="we-problem" role="alert" data-test="we-problem">{{ problem.sentence }}</p>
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
                        <we-text-editor [content]="text()!" [readOnly]="state()!.mode !== 'edit' || state()!.saving" [mimeType]="mimeType()"
                                        (changed)="onChanged()" />
                    } @else if (state()!.editor === 'hosted') {
                        <div class="we-hosted" data-test="we-hosted"><ng-container #hosted /></div>
                    }
                </main>
            }
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; height: 100%; }
        .we-page { flex: 1; overflow: auto; }
        .we-page > p { padding: 16px; }
        .we-hosted { height: 100%; }
        .we-problem { margin: 0; padding: 8px 12px; color: var(--cms-danger); border-bottom: 1px solid var(--cms-border); }
    `],
})
export class AppComponent implements OnInit {
    protected readonly base = BASE;
    protected readonly saveAsReason = TEXT_SAVE_AS_REASON;
    protected readonly opening = signal<PageOpening | null>(null);
    protected readonly state = signal<EditorShellState | null>(null);
    protected readonly text = signal<string | null>(null);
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
    private hosted: HostedEditor | null = null;
    private readonly host = shellEditorHost(this.state, (editor) => (this.hosted = editor), (commands) => this.offered.set(commands));
    private readonly injector = inject(Injector);
    private readonly fetchFn = inject(PAGE_FETCH);
    private readonly session: Session = inject(PAGE_SESSION);
    private readonly store = inject(Store);
    /** The host has been told the page is ready: from then on it hears the mode. */
    private readonly ready = signal(false);
    private readonly tellMode = modeTeller(window);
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
        if (s === null || !siteAddress(href)) return;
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
        const heard = (event: MessageEvent): void => {
            if (asksToLeave(event, window)) this.leave();
        };
        window.addEventListener('message', heard);
        inject(DestroyRef).onDestroy(() => window.removeEventListener('message', heard));
    }

    async ngOnInit(): Promise<void> {
        const opening = await openPage({
            href: location.href,
            origin: location.origin,
            base: BASE,
            editorPath: new URL(document.baseURI).pathname,
            fetch: this.fetchFn,
            session: this.session,
            editors: PAGE_EDITORS,
        });
        if (opening.kind !== 'opened') {
            this.opening.set(opening);
            return;
        }
        // The hosted editors' addresses, as the Workspace manifest gives them; the store keeps none it was not given.
        const editors = await readEditorsPart(this.session, this.fetchFn, location.origin);
        if (editors !== null) this.store.dispatch(new SetAppConfig(kitConfigOf(editors)));
        const lacking = opening.state.editor === 'hosted' && lacksDocumentEditor(opening.mimeType, editors);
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
        if (s === null) return;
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

    /** Saves the editor's text over the version opened; the shell takes the new version, or the failure. */
    private async saveNow(version: string): Promise<void> {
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
            component = await (loadKitEditor(o.mimeType) ?? Promise.resolve(null));
        } catch {
            component = null;
        }
        const slot = this.hostedSlot();
        if (!slot) return;
        if (!component) {
            this.loadRefusal.set('The editor for this kind of file could not be loaded.');
            return;
        }
        this.hosted = null;
        this.offered.set(null);
        slot.clear();
        slot.createComponent(component, {
            injector: Injector.create({
                parent: this.injector,
                providers: [
                    { provide: DIALOG_DATA, useValue: { node } },
                    { provide: EDITOR_HOST, useValue: this.host },
                ],
            }),
        });
    }

    /** The kit editor saves over the version the shell holds; the shell takes the new version, or the refusal. */
    private async saveHosted(version: string, path: string): Promise<void> {
        const editor = this.hosted;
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
        const t = this.text();
        this.text.set(null);
        queueMicrotask(() => this.text.set(t));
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
