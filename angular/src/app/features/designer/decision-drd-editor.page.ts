
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  DestroyRef,
  inject,
  input,
  output,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { createEditor, type Editor, type SavePoint } from '@coolms/designer';
import {
    DmnDrdEditor,
    DmnDrdPropertyPanel,
    AddElementCommand,
    AddRequirementCommand,
    RemoveElementCommand,
    RemoveRequirementCommand,
    emptyDmnDrdModel,
    defaultSizeForKind,
    writeDrdXml,
    readDrdXml,
    type DmnDrdElementKind,
    type DmnDrdModel,
} from '@coolms/designer/dmn-drd';

import {
  bindKeys,
  CmsPageHeaderComponent,
  LoadingComponent,
  StateComponent,
  ToastService,
  UnsavedChangesService,
  EDITOR_HOST,
  HostedSaveRefused,
} from '@coolms/ui-angular';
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
import { UserPreferencesService } from '@coolms/core-angular';
import { rememberPanelWidth } from './panel-width';

/**
 * Slice 5 -- DMN DRD (Decision Requirements Diagram) designer page.
 * Hosts the vanilla-TS {@link DmnDrdEditor} (from
 * `@coolms/designer/dmn-drd`) inside the shared editor shell, wired to
 * the decision VFS draft via {@link DesignerService} (`getDraft` /
 * `saveDraft`, the same `/decisions/{key}/draft` XML endpoint the
 * table editor uses).
 *
 * Mirrors the BPMN-Lite + state-machine editor chrome: the
 * shell toolbar carries Undo-Redo / Fit-Zoom / Connect + this page's
 * create-tools (Decision / InputData / Delete / Auto-arrange, mounted into
 * the toolbar creation group via {@link paletteHost}); the primary
 * **Save / Deploy** actions + the status (connect hint + saved-at +
 * deploy-pending badge) live in the single bottom bar ({@link
 * DesignerActionFooterComponent}, Image-Editor chrome) -- there is no
 * separate status strip above the canvas, matching the BPMN/state-machine
 * pages.
 *
 * Interaction: **add** Decision/InputData nodes, **connect** them with
 * InformationRequirement edges (click the required node, then the
 * requiring decision), **delete** (toolbar + Delete key), **auto-arrange**,
 * plus selection + property editing. Save serialises the model to DMN 1.3
 * DRD XML via {@link writeDrdXml}; load seeds it via {@link readDrdXml}.
 *
 * **Deploy** validates the DRD graph (backend `DmnDrdValidator`) + mints
 * an immutable `v{N}.dmn` version -- save-then-deploy, mirroring the BPMN
 * and state-machine editors. The backend auto-provisions a fresh key on
 * first save. Route: `/admin/designer/decision/:key`.
 */
@Component({
    selector: 'app-decision-drd-editor-page',
    standalone: true,
    imports: [
    StateComponent,
    CmsPageHeaderComponent,
    DesignerActionFooterComponent,
    LoadingComponent,
    DraftConflictBannerComponent
],
    template: `
        @if (!embedded()) {
            <cms-page-header [title]="title()" />
        }

        <div class="drd-editor-page">
            @if (isLoading()) {
                <div class="drd-editor-page__overlay">
                    <app-loading label="Loading draft…" />
                </div>
            }
            @if (loadError()) {
                <cms-state kind="error" [title]="loadError()!" [error]="loadErrorFailure()" actionLabel="Retry" (acted)="retryLoad()" />
            }
            @if (conflict(); as c) {
                <app-draft-conflict [kind]="c" (reload)="reloadAfterConflict()" />
            }

            <div class="drd-editor-page__chrome" [class.d-none]="draftUnread()">
                <div #host class="drd-editor-page__host"></div>
                <app-designer-action-footer
                    [catalogRow]="version() === null ? catalogRow() : null"
                    [savedAt]="lastSavedAt()"
                    [deployedVersion]="version() ?? latestVersion()"
                    [connectHint]="connectActive() ? connectHint() : null"
                    draftLabel="DMN draft · not deployed"
                    [showSave]="version() === null"
                    [showDeploy]="version() === null"
                    [showCancel]="embedded()"
                    (save)="onSave()"
                    (deploy)="onDeploy()"
                    (cancel)="cancel.emit()" />
            </div>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [
        `
            :host {
                display: flex;
                flex: 1;
                flex-direction: column;
                min-height: 0;
            }
            .drd-editor-page {
                position: relative;
                flex: 1;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .drd-editor-page__chrome {
                flex: 1;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .drd-editor-page__host {
                flex: 1;
                display: flex;
                min-height: 0;
            }
            .drd-editor-page__overlay {
                position: absolute;
                inset: 0;
                display: grid;
                place-items: center;
                background: color-mix(in srgb, var(--cms-surface) 70%, transparent);
                z-index: 5;
                font: 500 14px/1.4 sans-serif;
            }
        `,
    ],
})
export class DecisionDrdEditorPage implements AfterViewInit, OnDestroy {
    @ViewChild('host', { static: true })
    private readonly hostRef!: ElementRef<HTMLElement>;

    // Delete/Backspace/Escape belong to the layer the designer lies in (the page, or the dialog it is opened in):
    // none reaches the canvas while a dialog is open over it. Bound in text fields too; onKeyDown keeps its own
    // field guard for Delete/Backspace.
    private readonly unbindKeys = bindKeys(event => {
        this.onKeyDown(event);
        return event.defaultPrevented;
    }, { inControls: true });

    /**
     * For hosting this page in the editor dialog, as the table editor is: `key` in place of the route's (a dialog has
     * no route of its own); `embedded` hides the page header, the dialog drawing its own.
     */
    readonly key = input<string | null>(null);
    /** A deployed version to show read only (no create tools, connect, properties or deletes); null is the draft. */
    readonly version = input<number | null>(null);
    readonly embedded = input<boolean>(false);
    /** The footer's Cancel; the dialog binds it to its close, which asks about unsaved changes. */
    readonly cancel = output<void>();

    private readonly route = inject(ActivatedRoute);
    private readonly designer = inject(DesignerService);
    private readonly i18n = inject(DesignerI18nService);
    private readonly toast = inject(ToastService);
    private readonly unsaved = inject(UnsavedChangesService);
    private readonly destroyRef = inject(DestroyRef);
    /** The page this editor is drawn in, under its bar; null in the designer's own dialog or page. */
    private readonly editorHost = inject(EDITOR_HOST, { optional: true });
    /** The person's preferences: where the properties panel's width is kept. */
    private readonly prefs = inject(UserPreferencesService);
    private readonly definitions = inject(DefinitionsApiService);
    private readonly dialogs = inject(Dialog);
    /** This definition's catalog row, read one read at a time: where its draft stands, for the footer. */
    private readonly catalog = new CatalogRowReader(this.destroyRef);
    readonly catalogRow = this.catalog.row;

    /**
     * Unsaved-work flag, PUBLIC so `unsavedChangesGuard` can read it off the
     * route component. Driven by the COMMAND STACK: `load()` emits a change
     * but pushes no command, so subscribing to the editor would mark a
     * freshly opened draft dirty before the user touched it.
     */
    private readonly dirtyState = signal(false);
    /** The page's element, whose focused field may hold an edit not yet committed. */
    private readonly pendingEdit = new PendingEdit(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    /** Unsaved work. A field's edit still in progress is committed first, so it counts (Esc, a route change, closing the tab). */
    dirty(): boolean {
        this.pendingEdit.commit();
        return this.dirtyState();
    }

    private shellEditor?: Editor;
    private drdEditor?: DmnDrdEditor;
    private panel?: DmnDrdPropertyPanel;
    private offSelectionAutoToggle?: () => void;
    private offConnect?: () => void;

    private definitionKey = '';
    /** The pending source node while connect-mode awaits the requiring decision. */
    private connectSource: string | null = null;

    readonly isLoading = signal<boolean>(true);
    readonly loadError = signal<string | null>(null);
    /** The failure the message describes; the banner shows a refusal for want of elevation as the Elevate state. */
    readonly loadErrorFailure = signal<unknown>(null);
    /**
     * The draft could not be read (the read failed, or its body did not parse): the canvas and its footer are not
     * shown, and Save and Deploy refuse -- a blank saved over a draft it never showed would replace it.
     */
    readonly draftUnread = signal<boolean>(false);
    /** The version of the draft the canvas was read at, named by every save; null: the read found no draft. */
    private draftVersion: DraftVersion = null;
    /**
     * The draft moved on since it was read -- saved by someone else, or deleted. The banner says so; the edits stay on
     * the canvas; Save and Deploy refuse until Reload reads it again.
     */
    readonly conflict = signal<DraftConflict | null>(null);
    readonly title = signal<string>('Decision requirements editor');
    readonly lastSavedAt = signal<string | null>(null);
    readonly latestVersion = signal<number>(0);
    readonly connectActive = signal<boolean>(false);
    readonly connectHint = signal<string>('');

    /** A deploy refused for an older draft: the question, then a discard or a deploy of this draft. */
    private async settleOlderDraft(): Promise<void> {
        await settleOlderDraft({
            dialog: this.dialogs, designer: this.designer, toast: this.toast, kind: 'decisions', key: this.definitionKey,
            row: await this.catalog.fresh(this.definitions.catalogRow('decision', this.definitionKey)),
            reload: () => this.loadDraft(this.definitionKey),
            deployed: version => { this.latestVersion.set(version); this.readCatalogRow(); },
        });
        this.readCatalogRow();
    }

    /** Reads this definition's catalog row again; a read still going is ended, and a failed read leaves the plain badge. */
    private readCatalogRow(): void {
        if (this.definitionKey === '') return;
        this.catalog.read(this.definitions.catalogRow('decision', this.definitionKey));
    }

    async ngAfterViewInit(): Promise<void> {
        const key = this.key() ?? this.route.snapshot.paramMap.get('key');
        if (key === null || key === '') {
            this.loadError.set('No decision key in the URL.');
            this.isLoading.set(false);
            return;
        }
        this.definitionKey = key;
        const viewing = this.version();
        if (viewing === null) this.readCatalogRow();
        this.title.set(viewing === null ? `Decision requirements: ${key}` : `Decision requirements: ${key}, version ${viewing} (read only)`);

        await this.i18n.ensureLoaded();
        // Drawn in a host page that is reading: the draft painted only, as a deployed version is (the host draws this
        // editor again when its mode changes).
        const hostReads = viewing === null && (this.editorHost?.readOnly() ?? false);
        this.shellEditor = createEditor(this.hostRef.nativeElement, {
            t: this.i18n.translate,
            surface: 'dmn-drd',
            // Save / Deploy live in the page footer (Image-Editor chrome);
            // the toolbar keeps Connect + Fit + the create-tools palette.
            onFit: () => this.fitToContent(),
            // Renders the Connect button in the shell toolbar's creation
            // group (BPMN/state-machine parity); the page owns the 2-click
            // connect state machine + syncs the button via setConnectActive.
            // A deployed version shown read only has no Connect.
            ...(viewing === null && !hostReads ? { onToggleConnect: () => this.toggleConnect() } : {}),
        });

        if (viewing !== null || hostReads) {
            // A deployed version: painted only. No create tools, connect, property panel or deletes, and nothing
            // watched for unsaved changes.
            this.drdEditor = new DmnDrdEditor({
                t: this.i18n.translate,
                host: this.shellEditor.body,
                svgGroup: this.shellEditor.canvasGroup,
                commands: this.shellEditor.commands,
            });
            this.shellEditor.sidebar?.setCollapsed(true);
            if (viewing !== null) {
                await this.loadVersion(key, viewing);
            } else {
                await this.loadDraft(key);
                this.tellHost(false);
            }
            return;
        }

        // Two of the three guard layers wire up here; the third is
        // `canDeactivate` on this page's route.
        this.destroyRef.onDestroy(
            this.shellEditor.commands.onChange(() => this.dirtyState.set(!this.shellEditor!.commands.atSavedPoint)),
        );
        this.destroyRef.onDestroy(this.unsaved.watch(this, () => this.dirty(), {
            save: () => this.saveChanges(),
            name: () => this.definitionKey || undefined,
        }));

        this.drdEditor = new DmnDrdEditor({
            t: this.i18n.translate,
            host: this.shellEditor.body,
            svgGroup: this.shellEditor.canvasGroup,
            commands: this.shellEditor.commands,
        });

        // Mount the DRD create-tools into the shell toolbar's creation
        // group, right after the shell-rendered Connect button -- the same
        // seam the BPMN-Lite Palette uses. They share the shell button
        // styling so the toolbar reads as one native row. Disposed with
        // the toolbar when the shell is destroyed (it owns the DOM).
        this.mountToolbarTools();

        if (this.shellEditor.sidebar !== undefined) {
            const sidebar = this.shellEditor.sidebar;
            rememberPanelWidth(sidebar, this.prefs, 'designer.decision.properties', this.destroyRef);
            this.panel = new DmnDrdPropertyPanel({
                t: this.i18n.translate,
                host: sidebar.propertyHost,
                editor: this.drdEditor,
            });
            this.offSelectionAutoToggle = this.drdEditor.selection.onChange(
                (target) => sidebar.setCollapsed(target === null),
            );
            sidebar.setCollapsed(true);
        }

        // Connect-mode advances on node selection (the editor's click ->
        // selection drives it); the property panel + auto-collapse share
        // the same selection stream harmlessly.
        this.offConnect = this.drdEditor.selection.onChange((target) =>
            this.onSelectionForConnect(target),
        );

        await this.loadDraft(key);
        this.tellHost(true);
    }

    /**
     * Drawn in a host page: the host is told once the draft is read that it can save it (when editing), or why it
     * cannot be edited (the draft unread), and when the diagram moves off its saved point.
     */
    private tellHost(editing: boolean): void {
        const host = this.editorHost;
        if (host === null || this.drdEditor === undefined) return;
        if (this.draftUnread()) {
            host.refused('This decision could not be read, so it cannot be edited here.');
            return;
        }
        host.register({
            save: version => this.saveOver(version),
            text: () => (this.drdEditor === undefined ? '' : writeDrdXml(this.drdEditor.state)),
        });
        if (!editing) return;
        this.destroyRef.onDestroy(this.shellEditor!.commands.onChange(() => {
            if (!this.shellEditor!.commands.atSavedPoint) host.changed();
        }));
    }

    /**
     * Hosted: the diagram saved over `version` (If-Match), answering the version written. Saved or deleted meanwhile
     * is refused and nothing is overwritten or made again; any other refusal carries its words.
     */
    async saveOver(version: string): Promise<string> {
        if (this.drdEditor === undefined || this.draftUnread()) throw new HostedSaveRefused(0, null);
        const sent = this.shellEditor?.commands.savePoint();
        try {
            const next = await firstValueFrom(this.designer.saveDraft(this.definitionKey, writeDrdXml(this.drdEditor.state), version));
            this.savedDraft(next, sent);
            // Typed while the save ran and not left yet: said before the host may draw the editor again, reading.
            this.pendingEdit.commit();
            return next ?? version;
        } catch (err) {
            const status = err instanceof HttpErrorResponse ? err.status : 0;
            throw new HostedSaveRefused(status, status === 412 || status === 404 ? null : errorMessage(err));
        }
    }

    /** A save answered: the version the draft is at, and the diagram at its saved point. */
    private savedDraft(next: DraftVersion, sent: SavePoint | undefined): void {
        this.draftVersion = next;
        this.lastSavedAt.set(new Date().toISOString());
        this.readCatalogRow();
        this.markSaved(sent);
        this.toast.success('Draft saved.');
    }

    /** The state a save sent is the saved one: what was changed while it ran stays unsaved. */
    private markSaved(sent: SavePoint | undefined): void {
        this.shellEditor?.commands.markSaved(sent);
        this.dirtyState.set(this.shellEditor !== undefined && !this.shellEditor.commands.atSavedPoint);
    }

    // --- load / save ------------------------------------------------------

    /** A deployed version's XML, painted read only. */
    private async loadVersion(key: string, version: number): Promise<void> {
        if (this.drdEditor === undefined) return;
        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.draftUnread.set(false);
        try {
            const xml = await firstValueFrom(this.designer.getDecisionVersion(key, version));
            this.drdEditor.load(readDrdXml(xml));
            queueMicrotask(() => this.fitToContent());
        } catch (err) {
            this.loadError.set(`Version ${version} of this decision could not be opened. ${openFailure(err)}`);
            this.loadErrorFailure.set(err);
            this.draftUnread.set(true);
        } finally {
            this.isLoading.set(false);
        }
    }

    private async loadDraft(key: string): Promise<void> {
        if (this.drdEditor === undefined) return;
        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.draftUnread.set(false);
        this.conflict.set(null);
        this.draftVersion = null;
        try {
            const draft = await firstValueFrom(this.designer.getDraft(key));
            this.draftVersion = draft.version;
            const xml = draft.xml;
            let model: DmnDrdModel;
            try {
                model = readDrdXml(xml);
            } catch {
                // Not an empty diagram: the stored decisions could not be read, and a blank saved over them would
                // replace the file, its tables included.
                model = emptyDmnDrdModel(key);
                this.loadError.set('The decision file could not be read as a requirements diagram, so it is not shown and nothing is saved over it.');
                this.draftUnread.set(true);
            }
            this.drdEditor.load(model);
            queueMicrotask(() => this.fitToContent());
        } catch (err) {
            // A fresh decision key legitimately has no draft yet (404) --
            // mount a blank DRD. Surface only genuine failures.
            if (httpStatus(err) === 404) {
                this.drdEditor.load(emptyDmnDrdModel(key));
                queueMicrotask(() => this.fitToContent());
            } else {
                this.loadError.set(`This decision could not be opened. ${openFailure(err)}`);
                this.loadErrorFailure.set(err);
                this.draftUnread.set(true);
            }
        } finally {
            this.isLoading.set(false);
        }
    }

    /** Retry from the error banner: the version shown, read again; else the draft. Never the draft under a version. */
    protected retryLoad(): void {
        if (this.definitionKey === '') return;
        const viewing = this.version();
        void (viewing === null ? this.loadDraft(this.definitionKey) : this.loadVersion(this.definitionKey, viewing));
    }

    /** The conflict banner's Reload: the draft as it is now, and its version, in place of the edits. */
    protected reloadAfterConflict(): void {
        this.dirtyState.set(false);
        this.shellEditor?.commands.markSaved();
        void this.loadDraft(this.definitionKey);
    }

    /** Saves as the footer's Save does; true when nothing is left unsaved (false when the save did not happen). */
    async saveChanges(): Promise<boolean> {
        await this.onSave();
        return !this.dirty();
    }

    protected async onSave(): Promise<void> {
        if (this.drdEditor === undefined || this.definitionKey === '' || this.draftUnread() || this.conflict() !== null) return;
        const xml = writeDrdXml(this.drdEditor.state);
        const sent = this.shellEditor?.commands.savePoint();
        try {
            this.savedDraft(await firstValueFrom(this.designer.saveDraft(this.definitionKey, xml, this.draftVersion)), sent);
        } catch (err) {
            const conflict = draftConflictOf(err);
            if (conflict !== null) {
                this.conflict.set(conflict);

                return;
            }
            this.toast.error(`Save failed: ${errorMessage(err)}`);
        }
    }

    protected async onDeploy(): Promise<void> {
        if (this.drdEditor === undefined || this.definitionKey === '' || this.draftUnread() || this.conflict() !== null) return;
        // Save first -- the deployer reads the persisted draft from VFS, not
        // the request body (mirrors the BPMN + state-machine designers).
        const xml = writeDrdXml(this.drdEditor.state);
        const sent = this.shellEditor?.commands.savePoint();
        let saved = false;
        try {
            this.draftVersion = await firstValueFrom(this.designer.saveDraft(this.definitionKey, xml, this.draftVersion));
            saved = true;
            this.lastSavedAt.set(new Date().toISOString());
            this.readCatalogRow();
            this.markSaved(sent);
            const result = await firstValueFrom(this.designer.deploy(this.definitionKey));
            this.latestVersion.set(result.version);
            this.readCatalogRow();
            this.toast.success(`Deployed "${this.definitionKey}" v${result.version}.`);
        } catch (err) {
            // Only the save's own refusal is a conflict; a deploy that fails after it is a failed deploy.
            const conflict = saved ? null : draftConflictOf(err);
            if (conflict !== null) {
                this.conflict.set(conflict);

                return;
            }
            if (isOlderDraftRefusal(err)) {
                await this.settleOlderDraft();
                return;
            }
            // A DRD validation failure surfaces as 422 with the validator's
            // message (dangling/self/cyclic requirement, id mismatch, ...).
            this.toast.error(`Deploy failed: ${errorMessage(err)}`);
        }
    }

    // --- interactive authoring --------------------------------------------

    /**
     * Append the DRD create-tools to the shell toolbar's creation group
     * (`paletteHost`). Buttons carry the shell's own button classes so
     * they match the native Save/Undo/Zoom/Connect controls. No explicit
     * teardown: `shellEditor.destroy()` disposes the toolbar, which
     * removes its host element (and these children) from the DOM.
     */
    private mountToolbarTools(): void {
        const toolbar = this.shellEditor?.toolbar;
        if (toolbar === undefined) return;
        const host = toolbar.paletteHost;
        this.makeToolbarButton(host, '+ Decision', undefined, () => this.addNode('decision'));
        this.makeToolbarButton(host, '+ Input', undefined, () => this.addNode('inputData'));
        this.makeToolbarButton(host, 'Delete selected', 'bi-trash', () => this.deleteSelected());
        this.makeToolbarButton(host, 'Auto-arrange', 'bi-diagram-3', () => this.autoArrange());
    }

    /** Mint a shell-styled toolbar button (text, or an icon when `icon` is set). */
    private makeToolbarButton(
        host: HTMLElement,
        label: string,
        icon: string | undefined,
        onClick: () => void,
    ): void {
        const doc = host.ownerDocument;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.classList.add('coolms-designer__toolbar-button');
        btn.setAttribute('aria-label', label);
        btn.title = label;
        if (icon !== undefined) {
            btn.classList.add('coolms-designer__toolbar-button--icon');
            const i = doc.createElement('i');
            i.classList.add('bi', icon);
            i.setAttribute('aria-hidden', 'true');
            btn.appendChild(i);
        } else {
            btn.textContent = label;
        }
        btn.addEventListener('click', onClick);
        host.appendChild(btn);
    }

    addNode(kind: DmnDrdElementKind): void {
        if (this.drdEditor === undefined) return;
        const els = this.drdEditor.state.elements;
        // Place to the right of the rightmost node so it never overlaps;
        // the user can Auto-arrange to tidy. Computed placement keeps undo
        // clean (no separate layout pass to reverse).
        const x = els.length === 0
            ? 48
            : Math.max(...els.map((e) => e.position.x + e.size.width)) + 48;
        const id = this.drdEditor.suggestElementId(kind);
        this.drdEditor.commandStack.execute(
            new AddElementCommand(this.drdEditor, {
                id,
                kind,
                name: '',
                position: { x, y: 48 },
                size: defaultSizeForKind(kind),
            }),
        );
        this.drdEditor.selection.select({ kind: 'element', id });
        this.fitToContent();
    }

    toggleConnect(): void {
        if (this.drdEditor === undefined) return;
        const next = !this.connectActive();
        this.connectActive.set(next);
        // Keep the shell toolbar's Connect button pressed-state in sync.
        this.shellEditor?.toolbar?.setConnectActive(next);
        if (next) {
            const sel = this.drdEditor.selection.target;
            this.connectSource = sel?.kind === 'element' ? sel.id : null;
            this.connectHint.set(
                this.connectSource !== null
                    ? `Connecting from "${this.connectSource}". Click the requiring decision.`
                    : 'Click the required node, then the requiring decision.',
            );
        } else {
            this.connectSource = null;
            this.connectHint.set('');
        }
    }

    private onSelectionForConnect(
        target: { kind: 'element' | 'requirement'; id: string } | null,
    ): void {
        if (!this.connectActive() || this.drdEditor === undefined) return;
        if (target === null || target.kind !== 'element') return;
        const id = target.id;
        if (this.connectSource === null) {
            this.connectSource = id;
            this.connectHint.set(`Connecting from "${id}". Click the requiring decision.`);
            return;
        }
        if (id === this.connectSource) return; // a node can't require itself
        this.drdEditor.commandStack.execute(
            new AddRequirementCommand(this.drdEditor, {
                id: this.drdEditor.suggestRequirementId(),
                from: this.connectSource,
                to: id,
            }),
        );
        this.connectSource = null;
        this.connectHint.set('Click the required node, then the requiring decision.');
        this.toast.success('Requirement added.');
    }

    deleteSelected(): void {
        if (this.drdEditor === undefined) return;
        const sel = this.drdEditor.selection.target;
        if (sel === null) return;
        if (sel.kind === 'element') {
            this.drdEditor.commandStack.execute(
                new RemoveElementCommand(this.drdEditor, sel.id),
            );
        } else {
            this.drdEditor.commandStack.execute(
                new RemoveRequirementCommand(this.drdEditor, sel.id),
            );
        }
    }

    autoArrange(): void {
        if (this.drdEditor === undefined) return;
        this.drdEditor.autoLayout();
        this.fitToContent();
    }

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        // A deployed version shown read only takes no deletes.
        if (this.version() !== null) return;
        // Escape leaves connect mode (mirrors the BPMN editor's Esc handler).
        if (event.key === 'Escape') {
            if (this.connectActive()) this.toggleConnect();
            return;
        }
        if (event.key !== 'Delete' && event.key !== 'Backspace') return;
        const t = event.target as HTMLElement | null;
        if (
            t !== null &&
            (t.tagName === 'INPUT' ||
                t.tagName === 'TEXTAREA' ||
                t.tagName === 'SELECT' ||
                t.isContentEditable)
        ) {
            return; // typing in a property field — don't delete the node
        }
        if (this.drdEditor?.selection.target == null) return;
        event.preventDefault();
        this.deleteSelected();
    };

    private fitToContent(): void {
        if (this.drdEditor === undefined || this.shellEditor === undefined) return;
        const bbox = this.drdEditor.contentBbox();
        if (bbox === null) return;
        const svg = this.shellEditor.canvasGroup.ownerSVGElement;
        if (svg === null) return;
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        this.shellEditor.viewport.fitToContent(
            bbox,
            { width: rect.width, height: rect.height },
            { padding: 0.1 },
        );
    }

    ngOnDestroy(): void {
        this.unbindKeys();
        try {
            this.offSelectionAutoToggle?.();
            this.offConnect?.();
        } catch {
            // ignore
        }
        try {
            this.panel?.dispose();
        } catch {
            // ignore
        }
        try {
            this.drdEditor?.dispose();
        } finally {
            this.shellEditor?.destroy();
        }
    }
}

/** The HTTP status of an unknown error, or 0 when not an HttpErrorResponse-shaped value. */
function httpStatus(err: unknown): number {
    if (err !== null && typeof err === 'object' && 'status' in err) {
        const status = (err as { status?: unknown }).status;
        if (typeof status === 'number') return status;
    }
    return 0;
}
