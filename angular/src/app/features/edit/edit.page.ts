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
import { HttpClient } from '@angular/common/http';
import { DIALOG_DATA, Dialog, type DialogRef } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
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
    HostedSaveRefused,
    type EditorBarCommand,
    type EditorHost,
    type HostedCommand,
    type HostedEditor,
    type VfsNodeDto,
} from '@coolms/ui-angular';
import { DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { SheetEditorDialogComponent } from '@coolms/sheet-editor-angular';
import { DesignerEditorDialogComponent } from '../designer/designer-editor-dialog.component';
import { failureWords } from '../../shared/failure-words';

/** The admin's editors address, under its base. */
export const EDIT_ROUTE = 'edit';

/** What the edit page says when it opens nothing. */
export const NO_EDITOR = 'No editor is installed for this kind of file.';

/** The editors drawn in the page under the bar; every other editor opens as its dialog over the page. */
export const HOSTED_EDITORS = new InjectionToken<ReadonlySet<Type<unknown>>>('HOSTED_EDITORS', {
    providedIn: 'root',
    factory: () => new Set<Type<unknown>>([CodeEditorComponent, DtmplEditorDialogComponent, SheetEditorDialogComponent, DesignerEditorDialogComponent]),
});

/**
 * The hosted editors that take their mode when they are drawn and cannot switch it afterwards: the page draws them
 * again when the mode changes. The shell only changes the mode with nothing unsaved, so drawing again loses nothing.
 */
export const REDRAWN_ON_MODE = new InjectionToken<ReadonlySet<Type<unknown>>>('REDRAWN_ON_MODE', {
    providedIn: 'root',
    // The designer builds its engines read only or editable once: it is drawn again in each new mode.
    factory: () => new Set<Type<unknown>>([DesignerEditorDialogComponent]),
});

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
    standalone: true,
    imports: [CmsEditorBarComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (said(); as sentence) {
            <div class="cms-page-body"><p role="alert" data-test="edit-refused">{{ sentence }}</p></div>
        }
        @if (state(); as s) {
            <cms-editor-bar [state]="s" [commands]="commands()" [saveAsReason]="saveAsReason" (pressed)="run($event)" />
            @if (s.problem; as problem) {
                <p class="edit-problem" role="alert" data-test="edit-problem">{{ problem.sentence }}</p>
            }
        }
        <div class="edit-body" [hidden]="state() === null"><ng-container #body /></div>
    `,
    styles: [`
        :host { display: flex; flex-direction: column; height: 100%; }
        .edit-body { flex: 1; min-height: 0; }
        .edit-problem { margin: 0; padding: 8px 12px; color: var(--cms-danger); border-bottom: 1px solid var(--cms-border); }
    `],
})
export class EditPage implements OnInit {
    protected readonly said = signal<string | null>(null);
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
    private back = '/dashboard';
    private node: VfsNodeDto | null = null;
    private component: Type<unknown> | null = null;
    private hosted: HostedEditor | null = null;

    /** The commands of the editor drawn, for the bar. */
    private readonly offered = signal<Signal<readonly HostedCommand[]> | null>(null);
    protected readonly commands = computed(() => this.offered()?.() ?? []);

    /** What a hosted editor tells the page, and the mode it follows. */
    private readonly host: EditorHost = {
        readOnly: computed(() => this.state()?.mode !== 'edit'),
        changed: () => {
            const s = this.state();
            if (s !== null) this.state.set(changed(s));
        },
        refused: (reason) => {
            const s = this.state();
            if (s !== null) this.state.set({ ...s, mode: 'view', canEdit: false, reason });
        },
        register: (editor) => {
            this.hosted = editor;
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
        const location = this.document.location;
        const base = new URL('.', this.document.baseURI).pathname;
        const reading = parseEditorAddress(location.href, location.origin, base, base + EDIT_ROUTE);
        if (reading.kind === 'refused') {
            this.said.set(reading.reason);
            return;
        }
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '';
        let node: VfsNodeDto;
        try {
            node = await firstValueFrom(this.http.get<VfsNodeDto>(
                `${apiBase}/vfs/files?path=${encodeURIComponent(reading.address.path)}`,
                { headers: { Accept: 'application/ld+json' } },
            ));
        } catch (err: unknown) {
            this.said.set(failureWords(err));
            return;
        }
        if (this.left) return;
        const descriptor = this.registry.resolve(node);
        if (descriptor === null) {
            this.said.set(NO_EDITOR);
            return;
        }
        this.back = routerReturn(reading.address.returnTo, base);
        if ((descriptor.mode ?? 'dialog') === 'drawer') {
            this.registry.openFor(node);
            void this.router.navigateByUrl(this.back, { replaceUrl: true });
            return;
        }
        if (this.hostedEditors.has(descriptor.component)) {
            this.openHosted(node, descriptor.component);
            return;
        }
        this.ref = this.dialog.open(descriptor.component, { data: { node }, panelClass: 'cms-editor-dialog' });
        this.ref.closed.subscribe(() => {
            this.ref = null;
            if (!this.left) void this.router.navigateByUrl(this.back);
        });
    }

    /** The file drawn in the page under the bar: the shell opens it from the rights the server answered. */
    private openHosted(node: VfsNodeDto, component: Type<unknown>): void {
        const state = openEditor({
            path: node.path,
            name: node.name,
            rights: { read: node.permissions.read, write: node.permissions.write },
            opensWith: { editor: 'hosted', viewer: null },
            version: node.contentHash ?? '',
        });
        if (state.mode === 'refused') {
            this.said.set(state.reason);
            return;
        }
        this.node = node;
        this.component = component;
        this.state.set(state);
        this.draw();
    }

    /** The editor drawn (again) in the page, at the file as stored. */
    private draw(): void {
        if (this.node === null || this.component === null) return;
        this.drawnMode = this.state()?.mode ?? null;
        this.hosted = null;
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
        if (s === null) return;
        if (typeof command === 'object') return this.apply(switchMode(s, command.mode), 'leave');
        switch (command) {
            case 'save': return this.apply(save(s));
            case 'save-and-close': return this.apply(saveAndClose(s));
            case 'save-as': return this.apply(saveAs(s));
            case 'close': return this.apply(closeEditor(s), 'close');
        }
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
                return;
            }
            default: return;
        }
    }

    /** An editor that cannot switch its mode in place is drawn again in the new one, once nothing is unsaved. */
    private followMode(): void {
        const s = this.state();
        if (s === null || this.component === null || !this.redrawnOnMode.has(this.component)) return;
        if (s.mode === this.drawnMode || s.dirty) return;
        this.draw();
    }

    /** The editor saves over the version the shell holds; the shell takes the new version, or the refusal. */
    private async saveNow(version: string): Promise<void> {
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
            this.followMode();
            if (then.kind === 'close') this.finish();
        } catch (err: unknown) {
            const s = this.state();
            if (s === null) return;
            const refused = err instanceof HostedSaveRefused ? err : new HostedSaveRefused(0, null);
            this.state.set(saveFailed(s, refused.status, refused.sentence));
        }
    }

    /** Closed: the editor goes first (its unsaved-changes watch with it), then the page returns. */
    private finish(): void {
        this.body().clear();
        this.state.set(null);
        void this.router.navigateByUrl(this.back);
    }
}
