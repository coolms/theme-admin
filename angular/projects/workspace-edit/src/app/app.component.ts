import { ChangeDetectionStrategy, Component, Injector, OnInit, afterNextRender, inject, signal } from '@angular/core';
import {
    closeEditor,
    resolveClose,
    resolveLeave,
    save,
    saveAndClose,
    saveAs,
    switchMode,
    type EditorShellState,
    type ShellAnswer,
} from '@coolms/ui-client';
import { EditorBarComponent, type BarCommand } from './bar/editor-bar.component';
import { tellFrame } from './bar/frame-messages';
import { NO_PAGE_EDITORS } from './open/file-facts';
import { openPage, type PageOpening } from './open/open-page';
import { pageSession, type FetchLike } from './session/page-api';

/** Where the page is served under, and where Close goes when nothing better is known. */
const BASE = '/workspace/';

/**
 * The editors page: opens the file its address names as Workspace's signed-in person, draws the bar (and, as editors
 * are added, the editor), tells the frame's host it is ready once the bar with its close is drawn, and closes back to
 * where the person came from.
 */
@Component({
    selector: 'we-root',
    standalone: true,
    imports: [EditorBarComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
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
                <we-editor-bar [state]="state()!" (command)="run($event)" />
                <main class="we-page">
                    @if (state()!.mode === 'refused') {
                        <p data-test="we-refused" role="alert">{{ state()!.reason }}</p>
                    }
                </main>
            }
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; height: 100%; }
        .we-page { flex: 1; padding: 16px; overflow: auto; }
    `],
})
export class AppComponent implements OnInit {
    protected readonly base = BASE;
    protected readonly opening = signal<PageOpening | null>(null);
    protected readonly state = signal<EditorShellState | null>(null);
    private readonly injector = inject(Injector);

    async ngOnInit(): Promise<void> {
        const fetchFn = window.fetch.bind(window) as unknown as FetchLike;
        const opening = await openPage({
            href: location.href,
            origin: location.origin,
            base: BASE,
            editorPath: new URL(document.baseURI).pathname,
            fetch: fetchFn,
            session: pageSession(fetchFn, location.origin),
            editors: NO_PAGE_EDITORS,
        });
        this.opening.set(opening);
        if (opening.kind !== 'opened') return;
        this.state.set(opening.state);
        // Ready once the bar with its close is drawn: from then on the page alone closes the frame.
        afterNextRender(() => {
            tellFrame(window, { type: 'coolms.editor.ready', path: opening.address.path });
        }, { injector: this.injector });
    }

    protected sentenceOf(): string {
        const o = this.opening();
        return o !== null && o.kind !== 'opened' ? o.sentence : '';
    }

    protected run(command: BarCommand): void {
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

    /** The shell's answer carried out; a question asked here waits for the editors (none are unsaved yet). */
    private apply([next, answer]: [EditorShellState, ShellAnswer], asked: 'close' | 'leave' = 'close'): void {
        this.state.set(next);
        if (answer.kind === 'ask') {
            const discard = window.confirm('Discard the changes?');
            const [after, then] = asked === 'close' ? resolveClose(next, discard ? 'discard' : 'cancel') : resolveLeave(next, discard ? 'discard' : 'cancel');
            this.state.set(after);
            if (then.kind === 'close') this.finish(then.saved);
            return;
        }
        if (answer.kind === 'close') this.finish(answer.saved);
    }

    /** Closed: the frame's host is told and closes it; a page opened directly returns to where the person came from. */
    private finish(saved: boolean): void {
        const o = this.opening();
        if (o === null || o.kind !== 'opened') return;
        if (tellFrame(window, { type: 'coolms.editor.closed', path: o.address.path, saved })) return;
        location.assign(o.address.returnTo ?? BASE);
    }
}
