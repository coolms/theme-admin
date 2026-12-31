import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    InjectionToken,
    Injector,
    OnInit,
    ViewContainerRef,
    computed,
    inject,
    signal,
    viewChild,
    type Signal,
    type Type,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DIALOG_DATA, Dialog, type DialogRef } from '@angular/cdk/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';
import {
    changed,
    closeEditor,
    openEditor,
    parseEditorAddress,
    resolveClose,
    resolveLeave,
    save,
    saveAndClose,
    saveAs,
    saved,
    saveFailed,
    switchMode,
    type EditorShellState,
    type ShellAnswer,
} from '@coolms/ui-client';
import { AppConfigState } from '@coolms/core-angular';
import {
    CmsEditorBarComponent,
    CodeEditorComponent,
    EDITOR_HOST,
    FileEditorRegistry,
    StateComponent,
    HostedSaveRefused,
    NativeDialogService,
    copyNameOffer,
    copyNameRefusal,
    type EditorBarCommand,
    type EditorOpening,
    type EditorHost,
    type HostedCommand,
    type HostedCopy,
    type HostedEditor,
    type VfsNodeDto,
} from '@coolms/ui-angular';
import { DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { CoolmsImageEditorHostComponent } from '@coolms/image-editor-angular';
import { DesignerEditorDialogComponent } from '../designer/designer-editor-dialog.component';
import { failureWords } from '../../shared/failure-words';
import { MAY_BE_UPDATED, NO_CONNECTION, partNotFetched } from '../../shared/part-not-fetched';
import { loadSpreadsheetEditor } from '../../shared/spreadsheet-editor';
import { FILES_PATH, filesCommands, filesPath } from '../vfs/files-address';
import { FilesSpaces } from '../vfs/files-spaces.service';
import { EditAddress } from './edit-address';
import { fileCrumbs } from './file-crumbs';
import { EDITOR_KINDS, EditorOpenings, openingOf, type EditorKind } from './editor-opening';
import { CrumbNamesService } from '../../shell/crumb-names.service';
import type { FolderState, OpenFileState } from './open-file.route';

/** The status a refusal came with, 0 for none. */
const statusOf = (err: unknown): number =>
    err instanceof HostedSaveRefused || err instanceof HttpErrorResponse ? err.status : 0;

/** The admin's editors address, under its base. */
export const EDIT_ROUTE = 'edit';

/** What the edit page says when its address names no file. */
export const NO_FILE = 'This address names no file.';

/** What the edit page says when it opens nothing. */
export const NO_EDITOR = 'No editor is installed for this kind of file.';

/** What stands for a registered editor here: its component, or the function that fetches it. */
export type EditorKey = Type<unknown> | (() => Promise<Type<unknown>>);

/** The editors drawn in the page under the bar; every other editor opens as its dialog over the page. */
export const HOSTED_EDITORS = new InjectionToken<ReadonlySet<EditorKey>>('HOSTED_EDITORS', {
    providedIn: 'root',
    factory: () => new Set<EditorKey>([
        CodeEditorComponent, DtmplEditorDialogComponent, loadSpreadsheetEditor, DesignerEditorDialogComponent,
        CoolmsImageEditorHostComponent,
    ]),
});

/** Each hosted editor's kind for the person's settings, and where it opens when the person chose nothing. */
export const HOSTED_EDITOR_KINDS = (): ReadonlyMap<EditorKey, EditorKind> => new Map<EditorKey, EditorKind>([
    [DtmplEditorDialogComponent, { kind: 'document', opening: 'content' }],
    [loadSpreadsheetEditor, { kind: 'sheet', opening: 'content' }],
    [CoolmsImageEditorHostComponent, { kind: 'image', opening: 'window' }],
    [DesignerEditorDialogComponent, { kind: 'designer', opening: 'window' }],
    [CodeEditorComponent, { kind: 'text', opening: 'window' }],
]);

/**
 * The hosted editors that take their mode when they are drawn and cannot switch it afterwards: the page draws them
 * again when the mode changes. The shell only changes the mode with nothing unsaved, so drawing again loses nothing.
 */
export const REDRAWN_ON_MODE = new InjectionToken<ReadonlySet<EditorKey>>('REDRAWN_ON_MODE', {
    providedIn: 'root',
    // The designer builds its engines read only or editable once: it is drawn again in each new mode.
    factory: () => new Set<EditorKey>([DesignerEditorDialogComponent]),
});

/** Said beside a deleted file whose editor can make no copy without it. */
export const KEEP_YOUR_TEXT = 'Copy the text you want to keep before you close.';

/** Why Save as is not offered yet in the page. */
export const SAVE_AS_REASON = 'This file can only be saved in place here.';

/**
 * Where Close goes, as a router URL: the address's return (a path under the admin's base, checked by the editor
 * shell) with the base taken off, or the dashboard.
 */
export function routerReturn(returnTo: string | null, base: string): string {
    if (returnTo === null || !returnTo.startsWith(base)) return '/dashboard';
    return '/' + returnTo.slice(base.length);
}

/**
 * The admin edit address, `edit?path=<file>&return=<admin path>`: opens the file in the editor registered for its
 * kind, and Close goes back to where the person came from. A file is addressed by its path, so a link can be shared
 * and Back works. An editor that can be hosted is drawn in the page under the editor bar (the name, the mode, Save,
 * Close), the editor shell deciding; any other opens as its dialog over the page.
 */
@Component({
    selector: 'app-edit-page',
    host: { '[class.edit--window]': "opening() === 'window'" },
    standalone: true,
    imports: [CmsEditorBarComponent, StateComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (said(); as sentence) {
            <div class="cms-page-body"><p role="alert" data-test="edit-refused">{{ sentence }}</p></div>
        }
        @if (loading()) {
            <cms-state kind="loading" placement="page" title="Opening the file" />
        }
        @if (notFetched(); as why) {
            <cms-state kind="error" placement="page" title="This file could not be opened" [description]="why" actionLabel="Reload"
                       data-test="edit-not-fetched" (acted)="loadAgain()" />
        }
        @if (state(); as s) {
            <cms-editor-bar [state]="s" [commands]="commands()" [saveAsReason]="saveAsReason" [opening]="opening()" (pressed)="run($event)" />
            @if (s.problem; as problem) {
                <div class="edit-problem">
                    <p role="alert" data-test="edit-problem">{{ problem.sentence }}@if (problem.kind === 'deleted' && !copies()) { {{ keepYourText }}}</p>
                    @if (problem.kind === 'conflict') {
                        <button type="button" class="cms-btn cms-btn-sm" data-test="edit-reload" [disabled]="busy()" (click)="reload()">Reload</button>
                    }
                    @if (problem.kind !== 'failed' && copies()) {
                        <button type="button" class="cms-btn cms-btn-sm" data-test="edit-copy" [disabled]="busy()" (click)="saveCopy()">Save as a copy</button>
                    }
                </div>
            }
            @if (wayOnRefused(); as why) {
                <p class="edit-problem" role="alert" data-test="edit-way-on-refused">{{ why }}</p>
            }
            @if (copied(); as sentences) {
                <div class="edit-copied" role="status" data-test="edit-copied">
                    @for (sentence of sentences; track $index) { <p>{{ sentence }}</p> }
                </div>
            }
        }
        <div class="edit-body" [hidden]="state() === null"><ng-container #body /></div>
    `,
    styles: [`
        :host { display: flex; flex-direction: column; height: 100%; }
        /* In a window: over the whole admin, under its menus and dialogs (the overlay layer starts at 1000). */
        :host(.edit--window) { position: fixed; inset: 0; z-index: 990; height: auto; background: var(--cms-surface); }
        .edit-body { flex: 1; min-height: 0; }
        .edit-problem, .edit-copied { margin: 0; padding: 8px 12px; border-bottom: 1px solid var(--cms-border); }
        .edit-problem { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--cms-danger); }
        .edit-problem p, .edit-copied p { margin: 0; }
    `],
})
export class EditPage implements OnInit {
    protected readonly said = signal<string | null>(null);
    /** The file is read, or its editor is fetched. */
    protected readonly loading = signal(false);
    /** Why the editor could not be fetched. */
    protected readonly notFetched = signal<string | null>(null);
    /** Where the hosted editor is open, a window or the content area; null until a hosted editor is drawn. */
    protected readonly opening = signal<EditorOpening | null>(null);
    private readonly kinds = inject(EDITOR_KINDS, { optional: true }) ?? HOSTED_EDITOR_KINDS();
    private readonly openings = inject(EditorOpenings);
    protected readonly state = signal<EditorShellState | null>(null);
    protected readonly saveAsReason = SAVE_AS_REASON;
    private readonly body = viewChild.required('body', { read: ViewContainerRef });
    private readonly document = inject(DOCUMENT);
    private readonly http = inject(HttpClient);
    private readonly dialog = inject(Dialog);
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly registry = inject(FileEditorRegistry);
    private readonly injector = inject(Injector);
    private readonly hostedEditors = inject(HOSTED_EDITORS);
    private readonly redrawnOnMode = inject(REDRAWN_ON_MODE);
    /** The mode the editor was last drawn in. */
    private drawnMode: string | null = null;
    private ref: DialogRef<unknown, unknown> | null = null;
    private left = false;
    private readonly route = inject(ActivatedRoute);
    private readonly spaces = inject(FilesSpaces);
    private readonly address = inject(EditAddress);
    private readonly destroyRef = inject(DestroyRef);
    private readonly crumbs = inject(CrumbNamesService);
    /** Where Close goes: the page the file was opened from, else the file's folder with it selected. */
    private back: () => void = () => void this.router.navigateByUrl('/dashboard');
    /** Names the trail for the file now open, whose address may have become a copy's. */
    private nameCrumbs: () => void = () => undefined;
    /** The address of a file of this page's place. */
    private commandsTo: (path: string) => string[] = () => [];
    private readonly dialogs = inject(NativeDialogService);
    protected readonly keepYourText = KEEP_YOUR_TEXT;
    /** The file is read again or a copy is written: nothing is typed and nothing else is pressed until it is answered. */
    protected readonly busy = signal(false);
    /** Why the file could not be read again, or no copy was made. The refused save is still said above it. */
    protected readonly wayOnRefused = signal<string | null>(null);
    /** The file open is a copy made here: that it is one, and what it left out. */
    protected readonly copied = signal<readonly string[] | null>(null);
    private node: VfsNodeDto | null = null;
    private component: Type<unknown> | null = null;
    /** What the open editor is registered as. */
    private key: EditorKey | null = null;
    private readonly hosted = signal<HostedEditor | null>(null);

    /** The commands of the editor drawn, for the bar. */
    private readonly offered = signal<Signal<readonly HostedCommand[]> | null>(null);
    protected readonly commands = computed(() => this.offered()?.() ?? []);

    /** The editor that can make no copy any more: the version it opened is no longer kept. */
    private readonly noCopyFrom = signal<HostedEditor | null>(null);
    /** Whether the editor can save its content as a copy, now that the file was saved or deleted by someone else. */
    protected readonly copies = computed(() => {
        const editor = this.hosted();
        return editor?.copy !== undefined && this.noCopyFrom() !== editor && !(this.state()?.problem?.kind === 'deleted' && editor.copyNeedsOriginal === true);
    });

    /** What a hosted editor tells the page, and the mode it follows. */
    private readonly host: EditorHost = {
        readOnly: computed(() => this.state()?.mode !== 'edit' || this.busy()),
        changed: () => {
            const s = this.state();
            if (s !== null) this.state.set(changed(s));
        },
        refused: (reason) => {
            const s = this.state();
            if (s !== null) this.state.set({ ...s, mode: 'view', canEdit: false, reason });
        },
        register: (editor) => {
            this.hosted.set(editor);
        },
        offer: (commands) => this.offered.set(commands),
    };

    constructor() {
        // Leaving the address by Back or a link closes the editor; its unsaved changes were asked about by the guard.
        inject(DestroyRef).onDestroy(() => {
            this.left = true;
            this.ref?.close();
        });
    }

    async ngOnInit(): Promise<void> {
        const names = this.route.snapshot.url.map(segment => segment.path);
        const under = this.route.snapshot.data['openFileBase'] as string | undefined;
        if (under === undefined) {
            this.leadOn();
            return;
        }
        const spaces = await firstValueFrom(this.spaces.all());
        const path = filesPath(names, spaces);
        if (path === null || path === '/') {
            this.said.set(NO_FILE);
            return;
        }
        // Home / Documents / folder / file. A navigation clears the names (a mode switch moves the fragment), so they
        // are given again after each.
        this.nameCrumbs = () => {
            // A copy lies beside the file the address named: only the last name is another one.
            const here = this.node === null ? names : [...names.slice(0, -1), this.node.name];
            for (const c of fileCrumbs(under, here)) this.crumbs.name(c.path, c.label);
        };
        this.route.fragment.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.nameCrumbs());
        this.commandsTo = file => filesCommands(file, spaces, under);
        const { returnTo } = (this.document.defaultView?.history.state ?? {}) as OpenFileState;
        this.back = () => {
            if (typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//')) void this.router.navigateByUrl(returnTo);
            else void this.router.navigate(this.commandsTo(path.slice(0, path.lastIndexOf('/')) || '/'), { state: { select: this.node?.name ?? names.at(-1) } satisfies FolderState });
        };
        let node: VfsNodeDto;
        this.loading.set(true);
        try {
            node = await this.read(path);
        } catch (err: unknown) {
            this.said.set(failureWords(err));
            return;
        } finally {
            this.loading.set(false);
        }
        if (this.left) return;
        const descriptor = this.registry.resolve(node);
        if (descriptor === null) {
            this.said.set(NO_EDITOR);
            return;
        }
        if ((descriptor.mode ?? 'dialog') === 'drawer') {
            this.registry.openFor(node);
            this.back();
            return;
        }
        // One that is here is drawn at once: only a fetched one is waited for.
        const component = descriptor.component ?? await this.editorOf(descriptor.load);
        if (component === null || this.left) return;
        const key = descriptor.component ?? descriptor.load;
        if (this.hostedEditors.has(key)) {
            this.openHosted(node, component, key);
            return;
        }
        this.ref = this.dialog.open(component, { data: { node }, panelClass: 'cms-editor-dialog' });
        this.ref.closed.subscribe(() => {
            this.ref = null;
            if (!this.left) this.back();
        });
    }

    /** The editor, fetched; null when it could not be, which the page then says. */
    private async editorOf(load: () => Promise<Type<unknown>>): Promise<Type<unknown> | null> {
        this.loading.set(true);
        try {
            return await load();
        } catch (err: unknown) {
            if (!partNotFetched(err)) throw err;
            this.notFetched.set(this.document.defaultView?.navigator.onLine === false ? NO_CONNECTION : MAY_BE_UPDATED);
            return null;
        } finally {
            this.loading.set(false);
        }
    }

    /** The browser loads this address again: nothing is open yet, so nothing can be lost. */
    protected loadAgain(): void {
        this.document.location.reload();
    }

    /** The file as the server has it now. */
    private read(path: string): Promise<VfsNodeDto> {
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '';
        return firstValueFrom(this.http.get<VfsNodeDto>(
            `${apiBase}/vfs/files?path=${encodeURIComponent(path)}`,
            { headers: { Accept: 'application/ld+json' } },
        ));
    }

    /** The shell's state for a file just read: from the rights and the version the server answered. */
    private opened(node: VfsNodeDto): EditorShellState {
        return openEditor({
            path: node.path,
            name: node.name,
            rights: { read: node.permissions.read, write: node.permissions.write },
            opensWith: { editor: 'hosted', viewer: null },
            version: node.contentHash ?? '',
        });
    }

    /** The file drawn in the page under the bar: the shell opens it from the rights the server answered. */
    private openHosted(node: VfsNodeDto, component: Type<unknown>, key: EditorKey): void {
        const state = this.opened(node);
        if (state.mode === 'refused') {
            this.said.set(state.reason);
            return;
        }
        this.node = node;
        this.component = component;
        this.key = key;
        const kind = this.kinds.get(key);
        if (kind !== undefined) void this.openings.read().then(chosen => this.opening.set(openingOf(kind, chosen)));
        this.state.set(this.route.snapshot.fragment === 'view' ? switchMode(state, 'view')[0] : state);
        this.draw();
        this.tellAddress();
        // The address changed by hand: the file follows, as if the bar were pressed.
        this.route.fragment.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(fragment => {
            const s = this.state();
            if (s !== null && s.canEdit && (fragment === 'edit' || fragment === 'view') && fragment !== s.mode) this.run({ mode: fragment });
        });
    }

    /** The address says how the file is open, in place: switching makes no entry of the history. */
    private tellAddress(): void {
        const mode = this.state()?.mode;
        if ((mode !== 'edit' && mode !== 'view') || mode === this.route.snapshot.fragment) return;
        void this.router.navigate([], { relativeTo: this.route, fragment: mode, replaceUrl: true, state: this.document.defaultView?.history.state as OpenFileState });
    }

    /** The address before files had one of their own (`edit?path=&return=`, in bookmarks): it leads to the file's. */
    private leadOn(): void {
        const location = this.document.location;
        const base = new URL('.', this.document.baseURI).pathname;
        const reading = parseEditorAddress(location.href, location.origin, base, base + EDIT_ROUTE);
        if (reading.kind === 'refused') {
            this.said.set(reading.reason);
            return;
        }
        const { path, returnTo } = reading.address;
        this.address.go(path, FILES_PATH, 'edit', returnTo === null ? {} : { returnTo: routerReturn(returnTo, base) }, true);
    }

    /** The editor drawn (again) in the page, at the file as stored. */
    private draw(): void {
        if (this.node === null || this.component === null) return;
        this.drawnMode = this.state()?.mode ?? null;
        this.hosted.set(null);
        this.offered.set(null);
        this.body().clear();
        this.body().createComponent(this.component, {
            injector: Injector.create({
                parent: this.injector,
                providers: [
                    { provide: DIALOG_DATA, useValue: { node: this.node } },
                    { provide: EDITOR_HOST, useValue: this.host },
                ],
            }),
        });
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
            case 'toggle-opening': return this.toggleOpening();
        }
    }

    /** Moves the editor between a window and the page, in place, and keeps the choice for its kind. */
    private toggleOpening(): void {
        const now = this.opening();
        const kind = this.key === null ? undefined : this.kinds.get(this.key);
        if (now === null || kind === undefined) return;
        const next: EditorOpening = now === 'window' ? 'content' : 'window';
        this.opening.set(next);
        void this.openings.choose(kind.kind, next);
    }

    /** The shell's answer carried out. */
    private apply([next, answer]: [EditorShellState, ShellAnswer], asked: 'close' | 'leave' = 'close'): void {
        this.state.set(next);
        this.followMode();
        switch (answer.kind) {
            case 'save': void this.saveNow(answer.version); return;
            case 'close': this.finish(); return;
            case 'ask': {
                const choice = window.confirm('Discard the changes?') ? 'discard' : 'cancel';
                const [after, then] = asked === 'close' ? resolveClose(next, choice) : resolveLeave(next, choice);
                this.state.set(after);
                if (then.kind === 'close') this.finish();
                if (then.kind === 'revert') this.draw();
                else this.followMode();
                this.tellAddress();
                return;
            }
            default: this.tellAddress(); return;
        }
    }

    /** An editor that cannot switch its mode in place is drawn again in the new one, once nothing is unsaved. */
    private followMode(): void {
        const s = this.state();
        if (s === null || this.key === null || !this.redrawnOnMode.has(this.key)) return;
        if (s.mode === this.drawnMode || s.dirty) return;
        this.draw();
    }

    /** The editor saves over the version the shell holds; the shell takes the new version, or the refusal. */
    private async saveNow(version: string): Promise<void> {
        this.wayOnRefused.set(null);
        this.copied.set(null);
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
            this.followMode();
            if (then.kind === 'close') this.finish();
        } catch (err: unknown) {
            const s = this.state();
            if (s === null) return;
            const refused = err instanceof HostedSaveRefused ? err : new HostedSaveRefused(0, null);
            this.state.set(saveFailed(s, refused.status, refused.sentence));
        }
    }

    /**
     * Someone else saved the file first: theirs is shown in place of the edits, once the person agrees to lose them. When
     * it cannot be read, everything stays as it is and the page says why.
     */
    protected async reload(): Promise<void> {
        const node = this.node;
        if (node === null || this.busy()) return;
        if (!await this.dialogs.confirm({
            title: 'Reload the file', message: 'Your changes since your last save will be lost.', confirmLabel: 'Reload', danger: true,
        }) || this.left) return;
        await this.wayOn(async () => this.show(await this.read(node.path)));
    }

    /** The edits saved as a new file beside this one, which is open afterwards; this file stays as it is stored. */
    protected async saveCopy(): Promise<void> {
        const node = this.node;
        if (node === null || this.busy()) return;
        const name = await this.dialogs.input({
            title: 'Save as a copy', label: 'File name', initialValue: copyNameOffer(node.name), confirmLabel: 'Save', required: true,
            validator: copyNameRefusal,
        });
        if (name === null || this.left) return;
        let copy: HostedCopy | null = null;
        await this.wayOn(async () => {
            const editor = this.hosted();
            if (editor?.copy === undefined) throw new HostedSaveRefused(0, 'The editor is not ready to save.');
            copy = await editor.copy(name.trim());
            if (this.left) return;
            await this.openCopy(copy);
        }, () => copy);
    }

    /**
     * Reload or a copy carried out: nothing is typed or pressed while it runs, and a refusal is said under the refused
     * save, which stays with its ways on. `written` answers the copy that is stored though it could not be opened.
     */
    private async wayOn(act: () => Promise<void>, written: () => HostedCopy | null = () => null): Promise<void> {
        this.busy.set(true);
        this.wayOnRefused.set(null);
        try {
            await act();
        } catch (err: unknown) {
            const s = this.state();
            const why = err instanceof HostedSaveRefused ? err.sentence ?? 'The copy was not saved. Try again.' : failureWords(err);
            const copy = written();
            if (copy !== null) {
                const name = copy.path.slice(copy.path.lastIndexOf('/') + 1);
                this.wayOnRefused.set(`Saved as ${name}, but it could not be opened. ${why}`);
            } else if (s !== null && statusOf(err) === 404) {
                // Deleted in the meantime: from here on the page says that, and offers what is left to do.
                this.state.set(saveFailed(s, 404, null));
            } else if (err instanceof HostedSaveRefused && err.status === 410) {
                this.noCopyFrom.set(this.hosted());
                this.wayOnRefused.set(`${why} ${KEEP_YOUR_TEXT}`);
            } else {
                this.wayOnRefused.set(why);
            }
        } finally {
            this.busy.set(false);
        }
    }

    /** The copy in place of the file, at its own address, with a line that it is one and what it left out. */
    private async openCopy(copy: HostedCopy): Promise<void> {
        const node = await this.read(copy.path);
        if (this.left) return;
        this.show(node);
        this.copied.set([`Saved as a copy: ${node.name}.`, ...(copy.said ?? [])]);
        await this.router.navigate(this.commandsTo(node.path), {
            fragment: this.state()?.mode === 'edit' ? 'edit' : 'view', replaceUrl: true, state: this.document.defaultView?.history.state as OpenFileState,
        });
        this.nameCrumbs();
    }

    /**
     * Another content in place of the edits. The editor goes first, and its unsaved-changes watch with it. A file the
     * person may not read (any more) replaces nothing: that is refused before anything is cleared.
     */
    private show(node: VfsNodeDto): void {
        if (this.left) return;
        const state = this.opened(node);
        if (state.mode === 'refused') throw new HostedSaveRefused(0, state.reason);
        this.body().clear();
        this.hosted.set(null);
        this.copied.set(null);
        // Before it is drawn: an editor that takes its mode then would stay read only.
        this.busy.set(false);
        this.node = node;
        this.state.set(state);
        this.draw();
        this.tellAddress();
    }

    /** Closed: the editor goes first (its unsaved-changes watch with it), then the page returns. */
    private finish(): void {
        this.body().clear();
        this.state.set(null);
        this.back();
    }
}
