
import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    ViewChild,
    DestroyRef,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { createEditor, type Editor, type SavePoint } from '@coolms/designer';
import { DmnTableEditor, DmnXmlParseError, emptyDecisionTable } from '@coolms/designer/dmn-table';

/**
 * Is this the recoverable "decision has no rules yet" shape?
 *
 * Branches on the TYPED code, never the message text -- the wording is
 * a UI detail and would silently stop matching if it were reworded.
 */
function isMissingDecisionTable(err: unknown): boolean {
    return (
        err instanceof DmnXmlParseError &&
        err.code === 'MISSING_DECISION_TABLE'
    );
}

/**
 * Is this simply a decision that has not been authored yet?
 *
 * A freshly created key's draft is an empty `<definitions/>` stub with
 * no `<decision>` inside, so the table parser rejects it. That is the
 * NORMAL first-open state, not a failure.
 */
function isNewDecisionBody(err: unknown): boolean {
    return (
        err instanceof DmnXmlParseError && err.code === 'MISSING_DECISION'
    );
}

import { CmsPageHeaderComponent, EDITOR_HOST, HostedSaveRefused, LoadingComponent, ToastService, UnsavedChangesService, StateComponent } from '@coolms/ui-angular';
import { HttpErrorResponse } from '@angular/common/http';
import { DesignerActionFooterComponent } from './shared/designer-action-footer.component';
import { Dialog } from '@angular/cdk/dialog';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { settleOlderDraft } from './shared/older-draft';
import { CatalogRowReader } from '../definitions/catalog-row-reader';
import { errorMessage, openFailure } from './shared/error-message';
import { DesignerService, type DraftVersion, isOlderDraftRefusal } from './designer.service';
import { DraftConflictBannerComponent } from './shared/draft-conflict-banner.component';
import { draftConflictOf, type DraftConflict } from './shared/draft-conflict';
import { DesignerI18nService } from './designer-i18n.service';
import { PendingEdit } from './shared/pending-edit';

/**
 * FE -- DMN decision-table editor page.
 *
 * **Vertical slice closure.** Wires the
 * `@coolms/designer` package (-g) to the backend
 * `DecisionDraftController` ( backend) via the
 * {@link DesignerService}. The full edit-loop:
 *
 *   1. `ngAfterViewInit` waits for the host `<div #host>` to be in
 *      the DOM, then calls `createEditor(host, {surface:'dmn-table'})`
 *      and constructs the {@link DmnTableEditor} on top of
 *      `editor.body` + `editor.commands` (the shared command stack
 *      so toolbar undo/redo + table mutations stay coherent).
 *   2. GETs the draft XML and seeds the editor via `editor.fromXml()`.
 *      Empty body -> the editor starts with the table package's
 *      `emptyDecisionTable()` default. Malformed XML surfaces as a
 *      toast; the editor stays empty so the user can re-author from
 *      scratch.
 *   3. Toolbar **Save** action -> `tableEditor.toXml()` ->
 *      `designerService.saveDraft()`. Returns once the PUT lands;
 *      a toast confirms.
 *   4. Toolbar **Deploy** action -> Save first (so the backend reads
 *      the freshest bytes), then POST deploy. Success surfaces the
 *      new version number in the toast; 422 (parser/validator)
 *      surfaces the backend error message in a danger toast.
 *   5. `ngOnDestroy` -> `tableEditor.dispose()` + `editor.destroy()`.
 *
 * **Route shape.** `/admin/designer/dmn/:key`. The key is read from
 * `paramMap` -- no live editing of the key URL parameter (the editor
 * is built around one key for its full lifetime). A user editing a
 * different decision navigates to the new URL, which re-mounts.
 *
 * **No reactive change detection.** The editor's DOM lives outside
 * Angular's view tree (vanilla TS package), so we don't fight the
 * change-detection cycle. The page surfaces only the status banner
 * + the host container; `signal()` carries the load state for the
 * spinner.
 */
@Component({
    selector: 'app-dmn-editor-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
    StateComponent,
    CmsPageHeaderComponent,
    DesignerActionFooterComponent,
    LoadingComponent,
    DraftConflictBannerComponent,
    RouterLink
],
    template: `
        @if (!embedded()) {
            <cms-page-header [title]="title()" />
        }

        <div class="dmn-editor-page" [class.dmn-editor-page--loading]="isLoading()">
            @if (isLoading()) {
                <div class="dmn-editor-page__overlay">
                    <app-loading label="Loading draft…" />
                </div>
            }
            @if (loadError()) {
                <cms-state kind="error" [title]="loadError()!" [error]="loadErrorFailure()" actionLabel="Retry" (acted)="retryLoad()" />
            }
            @if (conflict(); as c) {
                <app-draft-conflict [kind]="c" (reload)="reloadAfterConflict()" />
            }
            @if (noDecisionTable()) {
                <!--
                  A DRD document opened in the TABLE surface. Not an
                  error: point the author at the editor that CAN open it
                  rather than leaking a parser message.
                -->
                <div class="alert alert-info d-flex flex-wrap align-items-center gap-2 m-3"
                     role="status">
                    <i class="bi bi-diagram-3 me-1" aria-hidden="true"></i>
                    <span class="flex-grow-1">
                        <strong>{{ decisionKey }}</strong> has no decision table yet. It is a
                        decision requirements diagram.
                    </span>
                    <a class="cms-btn cms-btn-sm"
                       [routerLink]="['/designer/decision', decisionKey]">
                        Open requirements diagram
                    </a>
                </div>
            }
            <div class="dmn-editor-page__chrome" [class.d-none]="draftUnread()">
                <div #host class="dmn-editor-page__host"></div>
                <app-designer-action-footer
                    [catalogRow]="version() === null ? catalogRow() : null"
                    [savedAt]="lastSavedAt()"
                    [deployedVersion]="version() ?? latestVersion()"
                    draftLabel="Decision draft · not deployed"
                    [showSave]="version() === null"
                    [showDeploy]="version() === null"
                    [showCancel]="embedded()"
                    (save)="onSave()"
                    (deploy)="onDeploy()"
                    (cancel)="cancel.emit()" />
            </div>
        </div>
    `,
    styles: [`
        :host { display: flex; flex: 1; flex-direction: column; min-height: 0; }
        .dmn-editor-page { position: relative; flex: 1; display: flex; flex-direction: column; min-height: 0; }
        .dmn-editor-page__chrome { flex: 1; display: flex; flex-direction: column; min-height: 0; }
        .dmn-editor-page__host { flex: 1; display: flex; min-height: 0; }
        .dmn-editor-page__overlay {
            position: absolute; inset: 0; display: grid; place-items: center;
            background: color-mix(in srgb, var(--cms-surface) 70%, transparent); z-index: 5; font: 500 14px/1.4 sans-serif;
        }
    `],
})
export class DmnEditorPage implements AfterViewInit, OnDestroy {
    @ViewChild('host', { static: true })
    private readonly hostRef!: ElementRef<HTMLElement>;

    private readonly route    = inject(ActivatedRoute);
    private readonly designer = inject(DesignerService);
    private readonly i18n = inject(DesignerI18nService);
    private readonly toast    = inject(ToastService);
    private readonly unsaved  = inject(UnsavedChangesService);
    private readonly destroyRef = inject(DestroyRef);
    /** The page this editor is drawn in, under its bar; null in the designer's own dialog or page. */
    private readonly editorHost = inject(EDITOR_HOST, { optional: true });
    private readonly definitions = inject(DefinitionsApiService);
    private readonly dialogs = inject(Dialog);
    /** This definition's catalog row, read one read at a time: where its draft stands, for the footer. */
    private readonly catalog = new CatalogRowReader(this.destroyRef);
    readonly catalogRow = this.catalog.row;

    /**
     * Unsaved-work flag, PUBLIC so `unsavedChangesGuard` can read it off
     * the route component.
     */
    private readonly dirtyState = signal(false);
    /** The page's element, whose focused field may hold an edit not yet committed. */
    private readonly pendingEdit = new PendingEdit(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    /** Unsaved work. A field's edit still in progress is committed first, so it counts (Esc, a route change, closing the tab). */
    dirty(): boolean {
        this.pendingEdit.commit();
        return this.dirtyState();
    }

    /**
     * Optional inputs for hosting this page inside the generic
     * {@link DesignerEditorDialogComponent} modal. `key` overrides the
     * route param (a modal has no route context); `embedded` hides the
     * `<cms-page-header>` (the modal supplies its own header chrome).
     */
    readonly key      = input<string | null>(null);
    readonly embedded = input<boolean>(false);
    /** A deployed version to show read only, as the workflow page's viewer does; null is the editable draft. */
    readonly version = input<number | null>(null);
    /** Emitted by the footer Cancel button; the modal host binds it to close. */
    readonly cancel   = output<void>();

    private editor?: Editor;
    private tableEditor?: DmnTableEditor;
    /** `protected` so the no-table empty state can name the decision + link to its DRD. */
    protected decisionKey = '';

    readonly isLoading     = signal<boolean>(true);
    readonly loadError     = signal<string | null>(null);
    /** The failure the message describes; the banner shows a refusal for want of elevation as the Elevate state. */
    readonly loadErrorFailure = signal<unknown>(null);
    /**
     * The draft could not be read (the read failed, or the decision has no table here): its canvas and footer are not
     * shown, and Save and Deploy refuse -- a blank saved over a draft it never showed would replace it.
     */
    readonly draftUnread   = signal<boolean>(false);
    /** The version of the draft the canvas was read at, named by every save; null: the read found no draft. */
    private draftVersion: DraftVersion = null;
    /**
     * The draft moved on since it was read -- saved by someone else, or deleted. The banner says so; the edits stay on
     * the canvas; Save and Deploy refuse until Reload reads it again.
     */
    readonly conflict = signal<DraftConflict | null>(null);
    /**
     * True when the body parsed but carries no decision table -- a DRD
     * document rather than a broken one. Rendered as a purposeful
     * empty state, not an error.
     */
    readonly noDecisionTable = signal<boolean>(false);
    readonly title         = signal<string>('Decision editor');
    readonly lastSavedAt   = signal<string | null>(null);
    readonly latestVersion = signal<number>(0);

    /** A deploy refused for an older draft: the question, then a discard or a deploy of this draft. */
    private async settleOlderDraft(): Promise<void> {
        await settleOlderDraft({
            dialog: this.dialogs, designer: this.designer, toast: this.toast, kind: 'decisions', key: this.decisionKey,
            row: await this.catalog.fresh(this.definitions.catalogRow('decision', this.decisionKey)),
            reload: () => this.loadDraft(),
            deployed: version => { this.latestVersion.set(version); this.readCatalogRow(); },
        });
        this.readCatalogRow();
    }

    /** Reads this definition's catalog row again; a read still going is ended, and a failed read leaves the plain badge. */
    private readCatalogRow(): void {
        if (this.decisionKey === '') return;
        this.catalog.read(this.definitions.catalogRow('decision', this.decisionKey));
    }

    async ngAfterViewInit(): Promise<void> {
        const key = this.key() ?? this.route.snapshot.paramMap.get('key');
        if (!key) {
            this.loadError.set('No decision key in the URL.');
            this.isLoading.set(false);
            return;
        }
        this.decisionKey = key;
        const viewing = this.version();
        if (viewing === null) this.readCatalogRow();
        this.title.set(viewing === null ? `Decision: ${key}` : `Decision: ${key}, version ${viewing} (read only)`);

        // Bind the editor lifecycle to the existing host DOM. The
        // page sets `surface: 'dmn-table'`; the shell mounts toolbar
        // + body + (hidden) canvas, and we mount the DMN table editor
        // into `editor.body` next.
        // Save / Deploy live in the page footer (Image-Editor chrome), not
        // the shell toolbar -- DMN-table has no connect/fit, so the toolbar
        // is undo/redo/zoom only. `hideSidebar` because the decision-table
        // editor has no property panel (it mounts a spreadsheet into the
        // body); without this the shell renders an empty expanded sidebar.
        await this.i18n.ensureLoaded();
        this.editor = createEditor(this.hostRef.nativeElement, {
            t: this.i18n.translate,
            surface: 'dmn-table',
            hideSidebar: true,
        });
        this.tableEditor = new DmnTableEditor({
            t: this.i18n.translate,
            host:     this.editor.body,
            commands: this.editor.commands,
            // Read only for a deployed version, and, drawn in a host page, as the host's mode says (the host draws
            // this editor again when its mode changes).
            readOnly: viewing !== null || (this.editorHost?.readOnly() ?? false),
        });

        if (viewing !== null) {
            // A deployed version: shown, never changed or saved; nothing to watch for unsaved changes.
            await this.loadVersion(viewing);
            return;
        }
        await this.loadDraft();

        //  Subscribed AFTER the draft is in. `fromXml()` goes through
        // `model.load()`, and whether that reaches the command stack is
        // not something this page should have to know -- starting the
        // watch here makes it irrelevant rather than load-bearing.
        this.destroyRef.onDestroy(
            this.editor.commands.onChange(() => this.dirtyState.set(!this.editor!.commands.atSavedPoint)),
        );
        this.destroyRef.onDestroy(this.unsaved.watch(this, () => this.dirty(), {
            save: () => this.saveChanges(),
            name: () => this.decisionKey || undefined,
        }));
        this.tellHost();
    }

    /**
     * Drawn in a host page: the host is told once the draft is read that it can save it, or why it cannot (the draft
     * unread, or the decision's table is the requirements diagram's), and when the table changes from saved.
     */
    private tellHost(): void {
        const host = this.editorHost;
        if (host === null || this.tableEditor === undefined) return;
        if (this.draftUnread()) {
            host.refused(this.noDecisionTable()
                ? 'This decision has no table here: its requirements diagram edits it.'
                : 'This decision could not be read, so it cannot be edited here.');
            return;
        }
        host.register({ save: version => this.saveOver(version), text: () => this.tableEditor?.toXml() ?? '' });
        this.destroyRef.onDestroy(this.editor!.commands.onChange(() => {
            if (!this.editor!.commands.atSavedPoint) host.changed();
        }));
    }

    /**
     * Hosted: the table saved over `version` (If-Match), answering the version written. Saved or deleted meanwhile
     * is refused and nothing is overwritten or made again; any other refusal carries its words.
     */
    async saveOver(version: string): Promise<string> {
        if (!this.tableEditor || this.draftUnread()) throw new HostedSaveRefused(0, null);
        const xml = this.tableEditor.toXml();
        const sent = this.editor?.commands.savePoint();
        try {
            const next = await firstValueFrom(this.designer.saveDraft(this.decisionKey, xml, version));
            this.savedDraft(next, sent);
            // Typed while the save ran and not left yet: said before the host may draw the editor again, reading.
            this.pendingEdit.commit();
            return next ?? version;
        } catch (err) {
            if (err instanceof HostedSaveRefused) throw err;
            const status = err instanceof HttpErrorResponse ? err.status : 0;
            throw new HostedSaveRefused(status, status === 412 || status === 404 ? null : errorMessage(err));
        }
    }

    /** A save answered: the version the draft is at, and the table at its saved point. */
    private savedDraft(next: DraftVersion, sent: SavePoint | undefined): void {
        this.draftVersion = next;
        this.lastSavedAt.set(new Date().toISOString());
        this.readCatalogRow();
        this.markSaved(sent);
        this.toast.success(`Saved draft for "${this.decisionKey}".`);
    }

    /** The state a save sent is the saved one: what was changed while it ran stays unsaved. */
    private markSaved(sent: SavePoint | undefined): void {
        this.editor?.commands.markSaved(sent);
        this.dirtyState.set(this.editor !== undefined && !this.editor.commands.atSavedPoint);
    }

    /** A deployed version's XML, read only. */
    private async loadVersion(version: number): Promise<void> {
        if (this.tableEditor === undefined) return;
        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.draftUnread.set(false);
        try {
            const xml = await firstValueFrom(this.designer.getDecisionVersion(this.decisionKey, version));
            if (xml.trim() !== '') this.tableEditor.fromXml(xml);
        } catch (err) {
            this.loadError.set(`Version ${version} of this decision could not be opened. ${openFailure(err)}`);
            this.loadErrorFailure.set(err);
            this.draftUnread.set(true);
        } finally {
            this.isLoading.set(false);
        }
    }

    /** GET the current draft XML + seed the editor. Re-runnable from the error-banner Retry. */
    private async loadDraft(): Promise<void> {
        if (this.tableEditor === undefined) return;
        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.noDecisionTable.set(false);
        this.draftUnread.set(false);
        this.conflict.set(null);
        this.draftVersion = null;
        try {
            const draft = await firstValueFrom(this.designer.getDraft(this.decisionKey));
            this.draftVersion = draft.version;
            const xml = draft.xml;
            if (xml.trim() !== '') {
                this.tableEditor.fromXml(xml);
            } else {
                this.startBlank();
            }
        } catch (err) {
            /**
             * A decision with NO `<decisionTable>` is not corruption --
             * it is a decision node in a requirements diagram that has
             * no rules yet, which is exactly what the DRD editor
             * authors. Showing the parser's message in a red banner told
             * authors their definition was broken and left them stuck,
             * because the Definitions list only ever opens the TABLE
             * surface. Branch on the typed code (never the message text)
             * and offer the requirements diagram instead.
             */
            if (isNewDecisionBody(err)) {
                /**
                 * A FRESH decision key. Its draft is stored as an empty
                 * `<definitions/>` stub, which has no `<decision>` -- so
                 * every newly created decision used to open with a red
                 * "parse error" banner over a perfectly usable blank
                 * table. Nothing is wrong: start blank and let the
                 * author fill it in.
                 */
                this.loadError.set(null);
                this.loadErrorFailure.set(null);
                this.startBlank();
            } else if (isMissingDecisionTable(err)) {
                // A decision with no table is the requirements diagram's to edit: a blank table saved here would
                // replace the definitions it holds.
                this.noDecisionTable.set(true);
                this.draftUnread.set(true);
            } else {
                // Error state ONLY -- no toast. The error state exists
                // precisely "instead of a blank panel + a transient toast
                // that scrolls away"; firing both showed the author the
                // same sentence twice, once in a place they cannot
                // dismiss and once in a place that vanishes.
                this.loadError.set(`This decision could not be opened. ${openFailure(err)}`);
                this.loadErrorFailure.set(err);
                this.draftUnread.set(true);
            }
        } finally {
            this.isLoading.set(false);
        }
    }

    /** A draft with nothing in it: a blank table, also in place of the one shown before a Reload, which is not in it. */
    private startBlank(): void {
        this.tableEditor?.load(emptyDecisionTable());
    }

    /** Retry from the error banner: the version shown, read again; else the draft. Never the draft under a version. */
    protected retryLoad(): void {
        if (this.decisionKey === '') return;
        const viewing = this.version();
        void (viewing === null ? this.loadDraft() : this.loadVersion(viewing));
    }

    ngOnDestroy(): void {
        try {
            this.tableEditor?.dispose();
        } finally {
            this.editor?.destroy();
        }
    }

    /** The conflict banner's Reload: the draft as it is now, and its version, in place of the edits. */
    protected reloadAfterConflict(): void {
        this.dirtyState.set(false);
        this.editor?.commands.markSaved();
        void this.loadDraft();
    }

    /** Saves as the footer's Save does; true when nothing is left unsaved (false when the save did not happen). */
    async saveChanges(): Promise<boolean> {
        await this.onSave();
        return !this.dirty();
    }

    /** Footer Save -> PUT current XML. */
    protected async onSave(): Promise<void> {
        if (!this.tableEditor || this.draftUnread() || this.conflict() !== null) return;
        const xml = this.tableEditor.toXml();
        const sent = this.editor?.commands.savePoint();
        try {
            this.savedDraft(await firstValueFrom(this.designer.saveDraft(this.decisionKey, xml, this.draftVersion)), sent);
        } catch (err) {
            const conflict = draftConflictOf(err);
            if (conflict !== null) {
                this.conflict.set(conflict);
            } else {
                this.toast.error(`Save failed: ${errorMessage(err)}`);
            }
            throw err;
        }
    }

    /**
     * Toolbar Deploy -> Save first (so the backend deploys the
     * freshest bytes), then POST deploy. Two HTTP round-trips by
     * design: the user wants to deploy what they see, and the
     * backend deployer reads from VFS not request body.
     */
    protected async onDeploy(): Promise<void> {
        if (!this.tableEditor || this.draftUnread() || this.conflict() !== null) return;
        try {
            await this.onSave();
        } catch {
            // Save already raised a toast; abort deploy.
            return;
        }
        try {
            const result = await firstValueFrom(this.designer.deploy(this.decisionKey));
            this.latestVersion.set(result.version);
            this.readCatalogRow();
            this.toast.success(
                `Deployed "${this.decisionKey}" v${result.version}.`,
            );
        } catch (err) {
            if (isOlderDraftRefusal(err)) {
                await this.settleOlderDraft();
                return;
            }
            this.toast.error(`Deploy failed: ${errorMessage(err)}`);
        }
    }
}
