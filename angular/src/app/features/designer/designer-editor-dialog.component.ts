import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, firstValueFrom, merge } from 'rxjs';
import { ConfirmDialogService, EDITOR_HOST, EditorDialogSize, type EditorDialogKind, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { DesignerService } from './designer.service';
import { errorMessage } from './shared/error-message';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { BpmnEditorPage } from './bpmn-editor.page';
import { ModuleShippedCardComponent } from './shared/module-shipped-card.component';
import { DmnEditorPage } from './dmn-editor.page';
import { DecisionDrdEditorPage } from './decision-drd-editor.page';
import { VfsNodeDto } from '@coolms/ui-angular';
import { workflowKeyFromNode, workflowVersionFromNode } from './shared/workflow-node-path';

/**
 * The four designer surfaces, keyed the same way the shell's
 * `createEditor({ surface })` keys them.
 */
export type DesignerSurface =
    | 'bpmn-lite'
    | 'dmn-table'
    | 'dmn-drd'
    | 'state-machine';

/**
 * Explicit data -- opened from the Definitions list (decision / workflow
 * rows) which already know the surface + key.
 */
export interface DesignerEditorDialogExplicitData {
    readonly surface: DesignerSurface;
    readonly key: string;
    /** Optional title shown in the modal header; defaults to the key. */
    readonly title?: string;
    /** A new workflow's name, from New: the editor shows it until the workflow is saved, and that save sends it. */
    readonly name?: string;
    /**
     * Read-only viewer version for `bpmn-lite` (`v{N}`); null / undefined
     * = editor mode (the editable draft). Ignored by other surfaces.
     */
    readonly version?: number | null;
}

/**
 * File-Explorer entry -- the {@link FileEditorRegistry} hands the dialog the
 * VFS node the user double-clicked. The surface + key (+ viewer version) are
 * derived from the node's path. Today only the Workflow (BPMN-Lite) MIMEs are
 * registered against this dialog.
 */
export interface DesignerEditorDialogNodeData {
    readonly node: VfsNodeDto;
}

/** Data passed in by the opener via CDK `Dialog.open(..., { data })`. */
export type DesignerEditorDialogData =
    | DesignerEditorDialogExplicitData
    | DesignerEditorDialogNodeData;

/**
 * Generic, surface-parameterized modal host for the designer editors.
 *
 * The four designers (BPMN-Lite / DMN-table / DMN-DRD / state-machine)
 * are each already a self-contained routed page that mounts its own
 * editor stack + Save/Deploy toolbar + load/serialize/deploy lifecycle.
 * Rather than clone each page into a bespoke dialog (the drift that the
 * old single-purpose `bpmn-editor-dialog` started), this ONE dialog hosts
 * the matching page component embedded -- `[key]` overrides the route param,
 * `[version]` (bpmn-lite) selects read-only viewer mode, and `[embedded]`
 * hides the page's `<cms-page-header>` (the modal supplies its own header
 * chrome). The "surface map" is the `@switch` below.
 *
 * **Two opener shapes** (see the data union):
 *  - **Definitions list** passes `{ surface, key, title }` (always editor
 *    mode for the catalog's workflow + decision rows).
 *  - **File Explorer** passes `{ node }`; this dialog derives the surface +
 *    key from the path and, for a `v{N}.bpmn.json` body file, the
 *    read-only viewer `version`. This replaced the bespoke
 *    `bpmn-editor-dialog` as the registered editor for the Workflow MIMEs.
 *
 * Routed pages (`/admin/designer/...`) stay as deep-linkable surfaces; this
 * is the in-place modal so all designers feel consistent with the image /
 * DTMPL file editors that already open as modals.
 *
 * **Phased rollout:** `bpmn-lite` (editor + viewer) + `dmn-table` are wired;
 * `dmn-drd` / `state-machine` cases land once those surfaces gain a trigger
 * (they aren't in the Definitions catalog or a VFS virtual-MIME today).
 */
@Component({
    selector: 'app-designer-editor-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [BpmnEditorPage, DmnEditorPage, DecisionDrdEditorPage, ModuleShippedCardComponent],
    template: `
        <div
            class="designer-editor-dialog"
            [class.designer-editor-dialog--fullscreen]="fullscreen()"
            [class.designer-editor-dialog--hosted]="host !== null"
        >
            <div class="designer-editor-dialog__header">
                <span class="designer-editor-dialog__title">
                    <i class="bi bi-diagram-3"></i>
                    {{ title }}
                </span>
                <!-- Hosted, the page is the editor's whole space and its bar closes it. -->
                @if (host === null) {
                <div class="designer-editor-dialog__actions">
                    <button
                        type="button"
                        class="cms-btn cms-btn-sm"
                        title="Toggle fullscreen"
                        (click)="toggleFullscreen()"
                    >
                        <i
                            class="bi"
                            [class.bi-fullscreen]="!fullscreen()"
                            [class.bi-fullscreen-exit]="fullscreen()"
                        ></i>
                    </button>
                    <button
                        type="button"
                        class="cms-btn cms-btn-sm"
                        title="Close"
                        (click)="close()"
                    >
                        <i class="bi bi-x-lg"></i>
                    </button>
                </div>
                }
            </div>

            @if (deployed(); as shown) {
                <div class="designer-editor-dialog__older-draft" role="status" data-test="older-draft-banner">
                    <span>
                        This is version {{ shown.version }}, as deployed. A deployed version cannot be changed.
                        @if (shown.base) { Your older draft, made from version {{ shown.base }}, is kept and not shown. }
                        @else { Your older draft is kept and not shown. }
                    </span>
                    <button type="button" class="cms-btn cms-btn-sm" data-choice="open-draft" (click)="openDraft()">Open draft</button>
                    <button type="button" class="cms-btn cms-btn-sm cms-btn-primary" data-choice="new-draft"
                            [disabled]="discarding()" (click)="discardDraft()">New draft from version {{ shown.version }}</button>
                </div>
            }
            <div class="designer-editor-dialog__body">
              @for (g of [generation()]; track g) {
                @if (checking()) {
                    <div class="designer-editor-dialog__checking" role="status">Reading where the draft stands…</div>
                } @else if (shipped(); as card) {
                    <!-- A module's workflow opens on its card, however it stands: one case, one look. -->
                    <app-module-shipped-card [name]="card.name" [version]="card.version" [hasDraft]="card.hasDraft"
                                             [draftBase]="card.base" [busy]="copying()"
                                             (view)="viewShipped($event)" (copy)="copyShipped()"
                                             (openDraft)="openEditable()" (closed)="close()" />
                } @else if (deployed(); as shown) {
                    <!-- The deployed version, read only: a branch of its own, so Open draft recreates the editor. -->
                    @switch (surface) {
                        @case ('bpmn-lite') {
                            <app-bpmn-editor-page [key]="key" [version]="shown.version" [embedded]="true" [viewNotice]="false" (cancel)="close()" />
                        }
                        @case ('dmn-table') {
                            <app-dmn-editor-page [key]="key" [version]="shown.version" [embedded]="true" (cancel)="close()" />
                        }
                        @case ('dmn-drd') {
                            <app-decision-drd-editor-page [key]="key" [version]="shown.version" [embedded]="true" (cancel)="close()" />
                        }
                    }
                } @else if (resolveError) {
                    <div class="alert alert-danger m-3" role="alert">
                        {{ resolveError }}
                    </div>
                } @else {
                    @switch (surface) {
                        @case ('bpmn-lite') {
                            <!--
                              TWO branches on purpose. The editor decides
                              editor-vs-viewer once, in ngAfterViewInit;
                              rebinding [version] on a live component
                              would change the input without re-running
                              that decision. Separate branches make
                              Angular destroy and recreate the page, so
                              "View vN (read-only)" switches mode inside
                              the modal instead of reloading the SPA.
                            -->
                            @if (viewerVersion() === null) {
                                <app-bpmn-editor-page
                                    [key]="key"
                                    [version]="pinned()"
                                    [newName]="newName"
                                    [embedded]="true"
                                    (viewReadOnly)="viewerVersion.set($event)"
                                    (editDraft)="openEditable()"
                                    (cancel)="close()"
                                />
                            } @else {
                                <app-bpmn-editor-page
                                    [key]="key"
                                    [version]="viewerVersion()"
                                    [embedded]="true"
                                    (editDraft)="openEditable()"
                                    (cancel)="close()"
                                />
                            }
                        }
                        @case ('dmn-table') {
                            <app-dmn-editor-page
                                [key]="key"
                                [embedded]="true"
                                (cancel)="close()"
                            />
                        }
                        @case ('dmn-drd') {
                            <app-decision-drd-editor-page
                                [key]="key"
                                [embedded]="true"
                                (cancel)="close()"
                            />
                        }
                        @default {
                            <div class="alert alert-danger m-3" role="alert">
                                No designer wired for surface "{{ surface }}".
                            </div>
                        }
                    }
                }
              }
            </div>
        </div>
    `,
    styles: [`
        /* Match the DTMPL / BPMN editor modals (90vw × 90vh) so the
           family of CMS file editors feels consistent. */
        /* Drawn in a host page: the page draws the bar, and the designer fills what it is given. */
        .designer-editor-dialog.designer-editor-dialog--hosted { width: 100%; height: 100%; max-width: none; border-radius: 0; }
        .designer-editor-dialog {
            display: flex;
            flex-direction: column;
            width: 90vw;
            height: 90vh;
            max-width: 1600px;
            background: var(--cms-bg, #f8f9fa);
            border-radius: var(--cms-radius, 6px);
            overflow: hidden;
        }
        .designer-editor-dialog--fullscreen {
            width: 100vw;
            height: 100vh;
            max-width: none;
            border-radius: 0;
        }
        .designer-editor-dialog__header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 10px 16px;
            border-bottom: 1px solid var(--cms-border, #e5e7eb);
            flex-shrink: 0;
        }
        .designer-editor-dialog__title {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            font-weight: 600;
            color: var(--cms-text, #111827);
        }
        .designer-editor-dialog__older-draft {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 16px;
            border-bottom: 1px solid var(--cms-warning-subtle-border);
            background: var(--cms-warning-subtle);
            color: var(--cms-text);
            flex-shrink: 0;
        }
        .designer-editor-dialog__older-draft > span { flex: 1; }
        .designer-editor-dialog__checking { margin: 16px; color: var(--cms-text-muted); }
        .designer-editor-dialog__actions {
            display: flex;
            align-items: center;
            gap: 6px;
        }
        /* The hosted page is :host{flex column; flex:1}; give it a flex
           parent so it fills the modal body. */
        .designer-editor-dialog__body {
            flex: 1;
            display: flex;
            min-height: 0;
        }
        .designer-editor-dialog__body > * {
            flex: 1;
            min-width: 0;
        }
    `],
})
export class DesignerEditorDialogComponent {
    private readonly raw = inject<DesignerEditorDialogData>(DIALOG_DATA);
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef, { optional: true });
    /** The page this designer is drawn in, in place of its dialog; null when it is its own dialog. */
    protected readonly host = inject(EDITOR_HOST, { optional: true });
    private readonly unsaved = inject(UnsavedChangesService);

    /** The hosted editor, whichever it is: read for its unsaved changes. */
    private readonly bpmnPage = viewChild(BpmnEditorPage);
    private readonly dmnPage = viewChild(DmnEditorPage);
    private readonly drdPage = viewChild(DecisionDrdEditorPage);

    private readonly size = inject(EditorDialogSize);
    /** Opens as the person last left this kind of editor: maximized, or the large dialog. */
    readonly fullscreen = signal<boolean>(false);

    /**
     * Set when the embedded page asks to switch into read-only viewing
     * (the "shipped by module" banner's View action). Drives the
     * template's two-branch recreate; null = the mode the dialog opened
     * with.
     */
    readonly viewerVersion = signal<number | null>(null);
    private readonly definitions = inject(DefinitionsApiService);
    private readonly designer = inject(DesignerService);
    private readonly confirm = inject(ConfirmDialogService);
    private readonly toast = inject(ToastService);
    /**
     * Set while a definition with a draft OLDER than its deployed version is shown on that deployed version, read
     * only: the version shown and the one the draft was made from. Null shows the editable draft.
     */
    readonly deployed = signal<{ readonly version: number; readonly base: number | null } | null>(null);
    /** True while the catalog row is read, before the dialog knows which to open. */
    readonly checking = signal<boolean>(false);
    readonly discarding = signal<boolean>(false);
    /** Set while a workflow shipped by a module is shown on its card: its name, deployed version and draft. */
    readonly shipped = signal<{
        readonly name: string;
        readonly version: number | null;
        readonly hasDraft: boolean;
        readonly base: number | null;
    } | null>(null);
    /** True while an editable copy of a module's workflow is being made. */
    readonly copying = signal<boolean>(false);
    /** The version the editor is pinned to: as opened, until the person starts a draft from it. */
    readonly pinned = signal<number | null>(null);
    /** Bumped to recreate the hosted editor, which decides read-only or editable once, as it mounts. */
    readonly generation = signal<number>(0);

    /**
     * Normalized mount params, resolved once from either opener shape
     * ({@link DesignerEditorDialogExplicitData} or a File-Explorer
     * {@link DesignerEditorDialogNodeData} node).
     */
    readonly surface: DesignerSurface | null;
    readonly key: string;
    /** Read-only viewer version for bpmn-lite; null = editor mode. */
    readonly version: number | null;
    readonly title: string;
    /** A new workflow's name, from New; null when the dialog opens one that exists. */
    readonly newName: string | null;
    /** Set when a `{ node }` payload could not be mapped onto a surface. */
    readonly resolveError: string | null;

    constructor() {
        const raw = this.raw;
        if ('node' in raw) {
            // File-Explorer entry -- only Workflow (bpmn-lite) MIMEs route
            // here today, so derive that surface from the node's path; a
            // `v{N}.bpmn.json` body file opens read-only (version set).
            const key = workflowKeyFromNode(raw.node);
            this.newName = null;
            if (key === null) {
                this.surface = null;
                this.key = '';
                this.version = null;
                this.title = raw.node.path;
                this.resolveError =
                    `Cannot derive a workflow key from "${raw.node.path}". `
                    + 'The path must start with /workflows/.';
            } else {
                const version = workflowVersionFromNode(raw.node);
                this.surface = 'bpmn-lite';
                this.key = key;
                this.version = version;
                this.title =
                    version !== null
                        ? `Workflow: ${key} · v${version}`
                        : `Workflow: ${key}`;
                this.resolveError = null;
            }
        } else {
            this.surface = raw.surface;
            this.key = raw.key;
            this.version = raw.version ?? null;
            this.title = raw.title ?? raw.key;
            this.newName = raw.name ?? null;
            this.resolveError = null;
        }

        this.pinned.set(this.version);
        this.fullscreen.set(this.size.maximized(this.editorKind));
        void this.chooseWhatOpens();
        // The backdrop and Esc close through close(), so unsaved changes are asked about whichever way it is closed.
        if (this.dialogRef !== null) {
            this.dialogRef.disableClose = true;
            merge(
                this.dialogRef.backdropClick,
                this.dialogRef.keydownEvents.pipe(filter(e => e.key === 'Escape' && !e.defaultPrevented)),
            ).pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => void this.close());
        }
    }

    /** The definition module behind this dialog's surface, for its catalog row and its draft routes. */
    private get module(): 'workflow' | 'decision' | null {
        return this.surface === 'bpmn-lite' ? 'workflow' : this.surface === 'dmn-table' || this.surface === 'dmn-drd' ? 'decision' : null;
    }

    /**
     * Which opens: a definition whose draft is older than its deployed version opens on that deployed version, read
     * only, the draft offered; any other opens its draft. A pinned version, or a row that cannot be read, opens as
     * asked.
     */
    private async chooseWhatOpens(): Promise<void> {
        const module = this.module;
        if (module === null || this.version !== null || this.resolveError !== null) return;
        this.checking.set(true);
        try {
            const row = await firstValueFrom(this.definitions.catalogRow(module, this.key));
            const version = row?.latestVersion ?? null;
            if (module === 'workflow' && row?.latestVersionSource === 'contributor') {
                this.shipped.set({
                    name: row.displayName || this.key,
                    version: version !== null && version > 0 ? version : null,
                    hasDraft: row.hasDraft === true || (row.draftState ?? 'none') !== 'none',
                    base: row.draftBaseVersion ?? null,
                });
                return;
            }
            if (row?.draftState === 'older_draft' && version !== null && version > 0) {
                this.deployed.set({ version, base: row.draftBaseVersion ?? null });
            }
        } catch {
            // The draft opens, as before: its deploy still asks if it is older.
        } finally {
            this.checking.set(false);
        }
    }

    /** The older draft opened in place of the deployed version, editable. */
    openDraft(): void {
        this.deployed.set(null);
    }

    /** The editable draft opened in place of what is shown: the hosted editor is made again, without a version. */
    openEditable(): void {
        this.shipped.set(null);
        this.deployed.set(null);
        this.viewerVersion.set(null);
        this.pinned.set(null);
        this.generation.update(n => n + 1);
    }

    /** A module's deployed version, viewed read only from its card. */
    viewShipped(version: number): void {
        this.shipped.set(null);
        this.viewerVersion.set(version);
        this.generation.update(n => n + 1);
    }

    /** An editable copy of a module's workflow, made from its card; its draft then opens to edit. */
    async copyShipped(): Promise<void> {
        if (this.copying()) return;
        this.copying.set(true);
        try {
            await firstValueFrom(this.designer.forkWorkflowToVfs(this.key));
            this.openEditable();
        } catch (err) {
            this.toast.error(`The editable copy was not made: ${errorMessage(err)}`);
        } finally {
            this.copying.set(false);
        }
    }

    /**
     * A new draft from the deployed version: the older draft is replaced, asked once first; the draft then reads as
     * the deployed version, opened editable.
     */
    async discardDraft(): Promise<void> {
        const shown = this.deployed();
        const module = this.module;
        if (shown === null || module === null) return;
        const from = shown.base ? `, made from version ${shown.base},` : '';
        const yes = await firstValueFrom(this.confirm.open({
            title: `Start a new draft from version ${shown.version}?`,
            message: `This replaces your older draft${from} and its changes are lost.`,
            confirmLabel: 'Replace draft',
            danger: true,
        }));
        if (!yes) return;
        this.discarding.set(true);
        try {
            await firstValueFrom(this.designer.discardDraft(module === 'workflow' ? 'workflows' : 'decisions', this.key));
            this.deployed.set(null);
        } catch (err) {
            this.toast.error(`The new draft was not started: ${errorMessage(err)}`);
        } finally {
            this.discarding.set(false);
        }
    }

    /** The kind of editor this dialog holds, for the size it opens at. */
    private get editorKind(): EditorDialogKind {
        return this.surface === 'dmn-table' ? 'decision-table'
            : this.surface === 'dmn-drd' ? 'requirements-diagram' : 'workflow-designer';
    }

    /** Maximize or restore, kept for the next time this kind of editor opens. */
    toggleFullscreen(): void {
        const next = !this.fullscreen();
        this.fullscreen.set(next);
        this.size.set(this.editorKind, next);
    }

    /**
     * Closes the dialog; with unsaved changes in its editor, asks first: Save (then closes once saved), Don't save
     * (closes) or Cancel (stays).
     */
    async close(): Promise<void> {
        const page = this.bpmnPage() ?? this.dmnPage() ?? this.drdPage();
        if (page === undefined || !page.dirty()) {
            this.dialogRef?.close();
            return;
        }
        const choice = await this.unsaved.ask(this.title);
        if (choice === 'cancel') return;
        if (choice === 'save' && !(await page.saveChanges())) return;
        this.dialogRef?.close();
    }
}
