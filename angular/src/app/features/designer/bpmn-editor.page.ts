
import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    HostListener,
    OnDestroy,
    ViewChild,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { createEditor, XRefs, type Editor, type SavePoint } from '@coolms/designer';
import {
    BpmnLiteEditor,
    BpmnLiteKeyboardController,
    BpmnLitePropertyPanel,
    BpmnLiteSelectionController,
    ConnectMode,
    ConnectHandleController,
    DeclaredActions,
    MoveElementController,
    Palette,
    PanMode,
    bpmnLiteJsonToModel,
    bpmnLiteModelToJson,
    BpmnLiteParseError,
    emptyBpmnLiteModel,
} from '@coolms/designer/bpmn-lite';

import {
    CmsPageHeaderComponent,
    ConfirmDialogService,
    KeyboardScopeService,
    LoadingComponent,
    PageTitleService,
    StateComponent,
    ToastService,
    UnsavedChangesService,
    EDITOR_HOST,
    HostedSaveRefused,
} from '@coolms/ui-angular';
import { contributorSourceVersion, isContributorSource409 } from './shared/contributor-source';
import { DesignerActionFooterComponent } from './shared/designer-action-footer.component';
import { Dialog } from '@angular/cdk/dialog';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { settleOlderDraft } from './shared/older-draft';
import { CatalogRowReader } from '../definitions/catalog-row-reader';
import { errorMessage, sentence } from './shared/error-message';
import { decisionChoices, DesignerService, type DraftVersion, formChoices, isOlderDraftRefusal } from './designer.service';
import { DraftConflictBannerComponent } from './shared/draft-conflict-banner.component';
import { ModuleShippedCardComponent } from './shared/module-shipped-card.component';
import { draftConflictOf, type DraftConflict } from './shared/draft-conflict';
import { DesignerI18nService } from './designer-i18n.service';
import { ActionFormHost } from './shared/action-form-host';
import { declaredActionsOf, stepRefusalsOf } from './shared/declared-actions';
import { RefusedStepsComponent, type RefusedStep } from './shared/refused-steps.component';
import { PendingEdit } from './shared/pending-edit';
import { ElevationService, UserPreferencesService } from '@coolms/core-angular';
import { rememberPanelWidth } from './panel-width';
import { panToKeepInView } from './keep-in-view';

/**
 * FE -- BPMN-Lite designer page mounted at
 * `/admin/designer/bpmn/:key`.
 *
 * **Closes the authoring -> deploy loop end-to-end.**
 * Mounts the `BpmnLiteEditor` ( paint, flows,
 * palette, connect mode, property panel,
 * JSON serializer) inside the editor shell + wires
 * Save/Deploy buttons to the backend endpoints via
 * {@link DesignerService}.
 *
 * **Lifecycle**:
 *  1. `ngAfterViewInit` mounts the shell + the BpmnLiteEditor + the
 * Palette into `editor.sidebar.paletteHost` + the
 *     property panel into `editor.sidebar.propertyHost` + the
 *     selection controller. Connect mode is constructed lazily on
 *     the first toggle click.
 *  2. Fetches the draft via `getWorkflowDraft(key)`. If body is
 *     non-empty, parses with `bpmnLiteJsonToModel` and seeds
 *     via `editor.load(model)`. Empty body OR parse error -> empty
 *     model + toast (so the editor mounts cleanly even when the
 *     backend has a half-written body).
 *  3. Toolbar **Save** -> `bpmnLiteModelToJson(editor.state)` ->
 *     `saveWorkflowDraft(key, body)`. Updates the `lastModifiedAt`
 *     signal for the indicator.
 *  4. Toolbar **Deploy** -> Save first, then
 *     `deployWorkflow(key)`. Surfaces the new version number in a
 *     toast.
 *  5. **Esc** keyboard binding exits connect mode (matching the
 *     standard BPMN modeler convention).
 *  6. `ngOnDestroy` -> dispose order: connect mode, selection
 *     controller, palette, property panel, BpmnLiteEditor, shell
 *     editor. Each is null-guarded so partial-mount teardown is
 *     safe.
 *
 * **Connect mode toggle**: Connect mode is a modal state.
 * The page exposes a button in its own toolbar row (the shell
 * toolbar already carries Save/Deploy/Undo/Redo; the connect
 * button lives in a page-level button group so it can show
 * pressed-state when active). The button's `aria-pressed`
 * reflects `connectMode.active`.
 *
 * **Deferred (+)**:
 *  - Decision-key / handler-key autocomplete in the property panel
 *    -- needs handler catalog + decision list piping
 *    into the XRefs registry.
 *  - Structured violation rendering: the deploy processor
 *    maps `DefinitionValidationException` to a 400 with the message
 *    string; will plumb the structured violation list +
 *    surface it in an inline error panel.
 *  - Dirty-state tracking with beforeunload guard.
 *  - Auto-save on idle.
 *  - Collaborative-edit warning via the Centrifugo realtime
 *    bus when another author opens the same draft.
 */
@Component({
    selector: 'app-bpmn-editor-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
    StateComponent,
    CmsPageHeaderComponent,
    DesignerActionFooterComponent,
    LoadingComponent,
    DraftConflictBannerComponent,
    ModuleShippedCardComponent,
    RefusedStepsComponent,
],
    template: `
        @if (!embedded()) {
            <cms-page-header [title]="title()" />
        }

        <div
            class="bpmn-editor-page"
            [class.bpmn-editor-page--loading]="isLoading()"
        >
            @if (isLoading()) {
                <div class="bpmn-editor-page__overlay">
                    <app-loading label="Loading draft…" />
                </div>
            }
            @if (loadError()) {
                <cms-state kind="error" [title]="loadError()!" [error]="loadErrorFailure()" actionLabel="Retry" (acted)="retryLoad()" />
            }
            @if (conflict(); as c) {
                <app-draft-conflict [kind]="c" (reload)="reloadAfterConflict()" />
            }
            @if (refusedSteps().length > 0) {
                <app-refused-steps [steps]="refusedSteps()" (chosen)="selectStep($event)" (closed)="refusedSteps.set([])" />
            }

            <!--
              Contributor-source banner.
              Renders when the draft GET returns 409 with
              X-CoolMS-Workflow-Source: contributor. The editor itself
              does NOT mount in this state; the user must fork-to-VFS
              first or click through to the read-only viewer.
            -->
            @if (contributorBanner(); as banner) {
                <app-module-shipped-card
                    [name]="catalogRow()?.displayName || definitionKey"
                    [version]="banner.viewVersion"
                    [busy]="forkPending()"
                    [closeLabel]="embedded() ? 'Close' : 'Back to dashboard'"
                    (view)="onViewReadOnly($event)"
                    (copy)="onForkToVfs()"
                    (closed)="onLeaveBanner()"
                />
            }

            <!-- Why what is shown cannot be changed, and the way to change it where there is one. -->
            @if (readOnlyLine(); as line) {
                <div class="bpmn-editor-page__read-only" role="status" data-test="read-only">
                    <i class="bi bi-eye" aria-hidden="true"></i>
                    <span>{{ line.text }}</span>
                    @if (line.action) {
                        <button type="button" class="cms-btn cms-btn-sm cms-btn-primary" data-test="read-only-action"
                                [disabled]="startingDraft()" (click)="onReadOnlyAction()">{{ line.action }}</button>
                    }
                </div>
            }

            <!-- Not shown when nothing could be read: a blank canvas under an error reads as an empty process. -->
            <div
                class="bpmn-editor-page__chrome"
                [class.d-none]="contributorBanner() !== null || draftUnread() || loadError() !== null"
            >
                <div #host class="bpmn-editor-page__host"></div>
                <!--
                  UI-polish — the consolidated bottom bar (Image-Editor
                  chrome): status on the left (saved-at + Deployed-vN badge +
                  connect hint + the forked-from-module chip / Revert projected
                  into its slot), Cancel/Save/Deploy on the right. The separate
                  top status strip is retired so it no longer wastes a band
                  between the header and the canvas. In viewer mode
                  (version != null) the write actions are withheld, so the bar
                  shows status only.
                -->
                <app-designer-action-footer
                    [catalogRow]="effectiveVersion() === null ? catalogRow() : null"
                    [savedAt]="lastSavedAt()"
                    [deployedVersion]="effectiveVersion() ?? latestVersion()"
                    [connectHint]="connectActive() ? 'Click a source element, then a target to connect.' : null"
                    draftLabel="Not deployed yet"
                    [showDraftBadge]="catalogRow() !== null"
                    [showSave]="effectiveVersion() === null && !draftReadOnly()"
                    [showDeploy]="effectiveVersion() === null && !draftReadOnly()"
                    [showCancel]="embedded()"
                    (save)="onSave()"
                    (deploy)="onDeploy()"
                    (cancel)="cancel.emit()"
                >
                    <!--
                      Forked-from-module
                      chip + Revert button. Visible only when the draft we
                      loaded sits atop a contributor row with moduleLock=true.
                    -->
                    @if (forkedFromModule()) {
                        <span
                            class="badge bg-warning text-dark"
                            title="This draft was forked from a module-shipped baseline. Subsequent module body upgrades are ignored until you revert."
                        >
                            Forked from module
                        </span>
                        <button
                            type="button"
                            class="cms-btn cms-btn-sm"
                            [disabled]="revertPending()"
                            (click)="onRevertToModule()"
                        >
                            {{ revertPending() ? 'Reverting…' : 'Revert to module' }}
                        </button>
                    }
                </app-designer-action-footer>
            </div>
        </div>
    `,
    styles: [
        `
            :host {
                display: flex;
                flex: 1;
                flex-direction: column;
                min-height: 0;
            }
            .bpmn-editor-page {
                position: relative;
                flex: 1;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .bpmn-editor-page__chrome {
                flex: 1;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .bpmn-editor-page__host {
                flex: 1;
                display: flex;
                min-height: 0;
            }
            .bpmn-editor-page__overlay {
                position: absolute;
                inset: 0;
                display: grid;
                place-items: center;
                background: color-mix(in srgb, var(--cms-surface) 70%, transparent);
                z-index: 5;
                font: 500 14px/1.4 sans-serif;
            }
            .bpmn-editor-page__read-only {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 8px 16px;
                border-bottom: 1px solid var(--cms-info-subtle-border);
                background: var(--cms-info-subtle);
                color: var(--cms-text);
                flex-shrink: 0;
            }
            .bpmn-editor-page__read-only > span { flex: 1; }
        `,
    ],
})
export class BpmnEditorPage implements AfterViewInit, OnDestroy {
    @ViewChild('host', { static: true })
    private readonly hostRef!: ElementRef<HTMLElement>;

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
    private readonly actionHost = inject(ActionFormHost);
    /** The actions that declare a form: a tile in the palette, and their fields on the step. */
    private readonly actions = new DeclaredActions();
    /** The steps the last deploy refused, until the next one. */
    protected readonly refusedSteps = signal<ReadonlyArray<RefusedStep>>([]);
    /** This definition's catalog row, read one read at a time: where its draft stands, for the footer. */
    private readonly catalog = new CatalogRowReader(this.destroyRef);
    readonly catalogRow = this.catalog.row;
    private readonly keyboardScope = inject(KeyboardScopeService);
    private readonly elevation = inject(ElevationService);
    private readonly confirm = inject(ConfirmDialogService);
    private readonly pageEl = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

    /**
     * Unsaved-work flag, PUBLIC because `unsavedChangesGuard` reads it off
     * the route component structurally.
     *
     *  Driven by the COMMAND STACK, not by `editor.onChange`. `load()`
     * emits a change event but pushes no command, so subscribing to the
     * editor would mark a freshly opened draft dirty before the user had
     * touched it -- a prompt on every exit, which trains people to click
     * through the one that matters.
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
     *
     * `version` switches the page into **read-only viewer mode**: when
     * non-null the page loads the pinned bytes of `v{N}` via
     * {@link DesignerService.getWorkflowVersion} (instead of the editable
     * draft) and mounts the editor display-only -- no palette, no
     * move-controller, keyboard `readOnly`, and Save/Deploy/Connect/Hand
     * withheld from the shell toolbar (their `createEditor` callbacks are
     * omitted, so the buttons never render). This is the mode the File
     * Explorer uses for a `v{N}.bpmn.json` node; the routed page never
     * sets it (route deep-links are always editor mode).
     */
    readonly key      = input<string | null>(null);
    readonly embedded = input<boolean>(false);
    readonly version  = input<number | null>(null);
    /**
     * A new workflow's name, from the Definitions list's New (or `?name=` on the routed page): the title shows it
     * until the workflow has a name of its own, and the save that makes the workflow sends it.
     */
    readonly newName  = input<string | null>(null);
    /**
     * The version the page ACTUALLY mounted at: the `version` input, or
     * `?version=N` on the routed page.
     *
     * The template must bind to THIS, never the raw input -- the
     * contributor "View read-only" path supplies the version via query
     * param, and binding `version()` left Save/Deploy on screen in a
     * viewer that had already disabled every canvas interaction.
     */
    readonly effectiveVersion = signal<number | null>(null);
    /** Emitted by the footer Cancel button; the modal host binds it to close. */
    readonly cancel   = output<void>();
    /**
     * Embedded only: "open this deployed version read-only". The host
     * re-renders this page with `[version]`, which recreates the
     * component in viewer mode without touching the browser location.
     */
    readonly viewReadOnly = output<number>();
    /** Embedded only: open the editable draft; the host recreates this page without a version. */
    readonly editDraft = output<void>();
    /** Whether this page says above the canvas why it cannot be changed; false where the host says it. */
    readonly viewNotice = input<boolean>(true);
    /**
     * The draft is shown to read only: changing it needs an elevated session, which this one is not. Elevation is
     * offered when the person starts to change it, never before the read.
     */
    readonly draftReadOnly = signal<boolean>(false);
    /** True while a new draft is being started from the version shown. */
    readonly startingDraft = signal<boolean>(false);

    /** Why what is shown cannot be changed, in one sentence, and the action that changes it where there is one. */
    protected readonly readOnlyLine = computed((): { text: string; action: string | null } | null => {
        if (this.loadError() !== null || this.contributorBanner() !== null || this.isLoading()) return null;
        const row = this.catalogRow();
        const pinned = this.effectiveVersion();
        if (row?.retiredAt) {
            return { text: 'This workflow is retired, so it cannot be edited. Restore it on the Definitions page to edit it.', action: null };
        }
        if (pinned !== null) {
            if (!this.viewNotice()) return null;
            if (row?.latestVersionSource === 'contributor') {
                return row.hasDraft
                    ? { text: `This is version ${pinned}, as shipped by a module. It cannot be changed here; your editable copy is kept as a draft.`, action: null }
                    : { text: `This is version ${pinned}, as shipped by a module. It cannot be changed here; make an editable copy to change it.`, action: 'Make an editable copy' };
            }
            const latest = row?.latestVersion ?? null;
            return latest === pinned
                ? { text: `This is version ${pinned} as deployed. A deployed version cannot be changed; editing starts a new draft from it.`, action: `New draft from version ${pinned}` }
                : { text: `This is version ${pinned} as deployed. A deployed version cannot be changed.`, action: null };
        }
        if (this.draftReadOnly()) {
            return { text: 'You can read this workflow. Changing it needs an elevated session.', action: 'Edit' };
        }
        return null;
    });

    private shellEditor?: Editor;
    private bpmnEditor?: BpmnLiteEditor;
    private palette?: Palette;
    private panel?: BpmnLitePropertyPanel;
    private selectionController?: BpmnLiteSelectionController;
    private connect?: ConnectMode;
    private connectHandle?: ConnectHandleController;
    private pan?: PanMode;
    private moveController?: MoveElementController;
    private keyboard?: BpmnLiteKeyboardController;
    /**
     * F-8 redesign -- unsubscribe thunk for the auto-toggle that
     * mirrors selection state into the sidebar's collapsed state.
     */
    private offSelectionAutoToggle?: () => void;
    /**
     * -- XRefs registry handed to the property panel. The
     * page populates scopes `workflow.handlers` + `workflow.forms`
     * on mount + the panel's SELECT fields subscribe to it.
     */
    private xrefs?: XRefs;

    /** `protected` so the contributor banner can link to its read-only viewer. */
    protected definitionKey = '';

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
    /** The workflow's key, and the deployed version it is pinned to (null: the draft); the title reads them. */
    private readonly titleKey = signal('');
    private readonly titleVersion = signal<number | null>(null);
    /** The workflow by the name people read (its catalog row's display name), the key until the row has come. */
    private readonly workflowName = computed(
        () => this.catalogRow()?.displayName?.trim() || this.givenName() || this.titleKey(),
    );
    /** The name New gave a workflow not made yet; '' when none was given. */
    private readonly givenName = computed(
        () => (this.newName() ?? this.route.snapshot.queryParamMap.get('name') ?? '').trim(),
    );
    readonly title = computed(() => {
        const name = this.workflowName();
        if (name === '') return 'Workflow editor';
        const version = this.titleVersion();
        return version !== null ? `Workflow: ${name}, v${version} (read-only)` : `Workflow: ${name}`;
    });
    /**
     * The routed page names itself in the breadcrumb by the workflow's name; in a dialog (a key given) the page under it
     * keeps its own.
     */
    private readonly pageTitle = inject(PageTitleService);
    private readonly crumbName = effect(() => {
        if (this.key() !== null) return;
        const name = this.workflowName();
        if (name !== '') this.pageTitle.set(name);
    });
    readonly lastSavedAt = signal<string | null>(null);
    /** Latest deployed version (in-session); > 0 -> the shared status bar's "Deployed vN" badge. */
    readonly latestVersion = signal<number>(0);
    readonly connectActive = signal<boolean>(false);
    readonly panActive = signal<boolean>(false);
    /**
     * When non-null, the editor mount
     * is suppressed and the "shipped by module" banner is rendered
     * instead. Set by the 409 detection path in `ngAfterViewInit`.
     */
    readonly contributorBanner = signal<{
        title: string;
        message: string;
        /** Deployed version to open read-only, or null when none is deployed. */
        viewVersion: number | null;
    } | null>(null);
    /**
     * Open the module-shipped body read-only.
     *
     * **Embedded (modal): stays in the modal.** It asks the host to
     * re-render this page in viewer mode; the host swaps template
     * branches, so Angular destroys and recreates the component and
     * `ngAfterViewInit` runs again with a version -- the mode decision
     * stays in ONE place instead of being duplicated into a re-init
     * path. The previous `location.assign()` reloaded the entire SPA to
     * accomplish a panel swap, which also destroyed the dialog the user
     * was working in.
     *
     * **Routed page: a full navigation, deliberately.** The router
     * REUSES this component when only query params change, so an in-app
     * navigation would update the URL and leave the banner on screen
     * (observed). A document load is what a deep link does anyway.
     */
    protected onViewReadOnly(version: number): void {
        if (this.embedded()) {
            this.viewReadOnly.emit(version);

            return;
        }
        window.location.assign(
            `/admin/designer/bpmn/${encodeURIComponent(this.definitionKey)}?version=${version}`,
        );
    }

    /**
     * Leave the banner.
     *
     * The two hosts need opposite things and the banner had only the
     * routed one: inside the modal a `routerLink` navigated the
     * BACKGROUND page (landing on whatever `/` resolves to) and left the
     * dialog wide open over it.
     */
    protected onLeaveBanner(): void {
        if (this.embedded()) {
            this.cancel.emit();

            return;
        }
        window.location.assign('/admin/');
    }

    /**
     * `?version=N` on the routed page -> read-only viewer. Returns null
     * for an absent/garbage value so the page falls back to editor mode.
     */
    private readVersionQueryParam(): number | null {
        const raw = this.route.snapshot.queryParamMap.get('version');
        if (raw === null) {
            return null;
        }
        const parsed = Number.parseInt(raw, 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }

    /** Disables the Fork button while the POST is in flight. */
    readonly forkPending = signal<boolean>(false);
    /** Disables the Revert button while the POST is in flight. */
    readonly revertPending = signal<boolean>(false);
    /**
     * True when the loaded draft sits
     * atop a contributor-source row with `moduleLock=true`. Drives
     * the "Forked from module" chip + Revert button in the toolbar.
     */
    readonly forkedFromModule = signal<boolean>(false);

    /** A deploy refused for an older draft: the question, then a discard or a deploy of this draft. */
    private async settleOlderDraft(): Promise<void> {
        await settleOlderDraft({
            dialog: this.dialogs, designer: this.designer, toast: this.toast, kind: 'workflows', key: this.definitionKey,
            row: await this.catalog.fresh(this.definitions.catalogRow('workflow', this.definitionKey)),
            reload: () => this.loadDraft(this.definitionKey),
            deployed: version => { this.latestVersion.set(version); this.readCatalogRow(); },
        });
        this.readCatalogRow();
    }

    /** Reads this definition's catalog row again; a read still going is ended, and a failed read leaves the plain badge. */
    private readCatalogRow(): void {
        if (this.definitionKey === '') return;
        this.catalog.read(this.definitions.catalogRow('workflow', this.definitionKey));
    }

    async ngAfterViewInit(): Promise<void> {
        const key = this.key() ?? this.route.snapshot.paramMap.get('key');
        if (!key) {
            this.loadError.set('No workflow key in the URL.');
            this.isLoading.set(false);
            return;
        }
        this.definitionKey = key;
        this.readCatalogRow();

        /**
         * Viewer mode: the `version` input pins the page to a deployed
         * version, loaded read-only (File Explorer -> `v{N}.bpmn.json`,
         * and the modal). Null = editor mode.
         *
         * The routed page also honours `?version=N`, which is how the
         * "shipped by module" banner opens a module workflow read-only
         * WITHOUT forking it. Read explicitly from the snapshot because
         * this app does not enable `withComponentInputBinding()`, so
         * query params do NOT populate `input()`s.
         */
        const versionNumber = this.version() ?? this.readVersionQueryParam();
        // Publish it so the TEMPLATE (Save/Deploy visibility) agrees with
        // the mount decision, whichever source supplied the version.
        this.effectiveVersion.set(versionNumber);
        if (versionNumber === null) {
            this.draftReadOnly.set(await this.changeNeedsElevation());
        }
        // Drawn in a host page that is reading: the draft shown as a viewer is (the host draws this editor again when
        // its mode changes).
        const hostReads = versionNumber === null && (this.editorHost?.readOnly() ?? false);
        const isViewer = versionNumber !== null || this.draftReadOnly() || hostReads;
        this.titleKey.set(key);
        this.titleVersion.set(versionNumber);

        // Mount the shell. The shell creates the toolbar (Save + Deploy
        // right-aligned, undo/redo + zoom + palette + mode-toggle
        // buttons left-aligned) + canvas + sidebar. The page's chrome
        // is intentionally identical to the modal dialog's editor
        // chrome -- only the host (route vs. CDK dialog) differs.
        // `onFit`, `onToggleConnect`, `onToggleHand` mirror the dialog
        // wiring (F-6 / F-7.4): Connect + Hand + Fit live in the shell
        // action bar so the page stays canvas-maximum without an
        // extra row of page-level chrome.
        await this.i18n.ensureLoaded();
        this.shellEditor = createEditor(this.hostRef.nativeElement, {
            t: this.i18n.translate,
            surface: 'bpmn-lite',
            // The element palette on the left of the canvas, the properties on the right (an editor has a palette;
            // a pinned version is display-only and gets none).
            paletteRail: !isViewer,
            // Save / Deploy are NOT wired into the shell toolbar -- they
            // live in the page footer (Image-Editor chrome). Fit is wired
            // in both modes (a read-only viewer benefits from re-fit too).
            // Connect / Hand are editor-only: omitting their callbacks in
            // viewer mode makes the shell Toolbar suppress those buttons,
            // so a pinned version is display-only with no write affordances.
            onFit: () => this.fitToContent(),
            ...(isViewer
                ? {}
                : {
                      onToggleConnect: () => this.toggleConnect(),
                      onToggleHand: () => this.togglePan(),
                  }),
        });

        // Mount the BpmnLiteEditor inside the shell. The banner mounts
        // into `shell.body`; the SVG element paints into the shell's
        // canvas viewport group; the command stack is the shell's so
        // toolbar undo/redo stays coherent with editor mutations.
        this.bpmnEditor = new BpmnLiteEditor({
            t: this.i18n.translate,
            host: this.shellEditor.body,
            commands: this.shellEditor.commands,
            svgGroup: this.shellEditor.canvasGroup,
        });

        // All three guard layers for this page: the command stack marks it
        // dirty, the registry covers a tab close, and the route's
        // canDeactivate covers in-SPA navigation.
        this.destroyRef.onDestroy(
            this.shellEditor.commands.onChange(() => this.dirtyState.set(!this.shellEditor!.commands.atSavedPoint)),
        );
        this.destroyRef.onDestroy(this.unsaved.watch(this, () => this.dirty(), {
            save: () => this.saveChanges(),
            name: () => this.definitionKey || undefined,
        }));

        // -- the XRefs registry is constructed first so the
        // property panel subscribes to live scope updates from the
        // moment it mounts; the page then kicks off the async
        // populate (handler + form catalogs) in parallel with the
        // draft load. If the picker dropdown is opened before the
        // catalog HTTP completes, it renders an empty options list
        // + auto-refreshes once `registerLookup()` fires the
        // change emit.
        this.xrefs = new XRefs();

        // The Palette mounts into the shell's palette rail, on the left of the canvas, its tiles each showing their
        // element's shape and name; the toolbar's create-tools cluster stays the place for a shell without a rail.
        // The Sidebar is property-panel-only, on the right, and auto-toggles based on selection.
        const paletteHost = this.shellEditor.paletteRail?.host ?? this.shellEditor.toolbar?.paletteHost;
        if (!isViewer && paletteHost !== undefined) {
            this.palette = new Palette({
                host: paletteHost,
                editor: this.bpmnEditor,
                actions: this.actions,
            });
        }
        if (this.shellEditor.sidebar !== undefined) {
            this.panel = new BpmnLitePropertyPanel({
                t: this.i18n.translate,
                host: this.shellEditor.sidebar.propertyHost,
                editor: this.bpmnEditor,
                xrefs: this.xrefs,
                actions: this.actions,
                actionHost: this.actionHost,
                // A viewer has every canvas gesture suppressed already;
                // leaving the property fields typable told the author
                // they could change something this surface will never
                // save.
                readOnly: isViewer,
            });
        }

        // -- populate XRefs in the background so the editor
        // mounts on a hot path even when the catalog endpoints lag.
        // Errors are non-fatal: a missing handler catalog just leaves
        // the dropdown empty + raises a toast; it doesn't block
        // authoring (the user can still hand-type a key + save).
        void this.populateXRefs();

        // Click-to-select wiring: pointerdown on a painted element /
        // flow `<g>` selects it via the editor's selection state. The
        // panel + the highlight pass both subscribe to the same
        // selection.
        this.selectionController = new BpmnLiteSelectionController({
            editor: this.bpmnEditor,
            // A drag on empty canvas selects by marquee, except while the hand tool or connect mode owns the canvas.
            isMarqueeSuppressed: () => this.panActive() || this.connectActive(),
        });

        //-7.1 -- drag-to-move on existing canvas elements.
        // The isConnectActive / isPanActive gates flip OFF the move
        // gesture whenever ConnectMode or PanMode is active, keeping
        // the three pointer paths (connect / pan / move) mutually
        // exclusive without the controllers cross-referencing each
        // other.
        // Drag-to-move is editor-only; a read-only viewer must not let
        // the diagram be rearranged (the edits couldn't be persisted).
        if (!isViewer) {
            this.moveController = new MoveElementController({
                editor: this.bpmnEditor,
                isConnectActive: () => this.connectActive(),
                isPanActive: () => this.panActive(),
            });

            // Hover connect-handle -- the always-on, Camunda-style
            // connect affordance. Hovering an element surfaces a small
            // arrow puck at its right edge; dragging it to a target
            // draws a sequence flow, no modal toggle needed. Suppressed
            // while the hand-tool owns the canvas or the modal Connect
            // mode is armed (a redundant second connect path). Grabbing
            // the element BODY still moves it -- the handle is a distinct
            // target, so move + connect never collide.
            this.connectHandle = new ConnectHandleController({
                editor: this.bpmnEditor,
                isSuppressed: () =>
                    this.panActive() || this.connectActive(),
            });
        }

        //-4 / F-5 -- keyboard shortcuts (Delete to remove
        // selection; arrow-key pan + +/-/0 zoom hotkeys). Mirrors
        // the dialog wiring with `readOnly: false` because the
        // standalone page is always in editor mode.
        // `readOnly: isViewer` suppresses the Delete/Backspace bindings
        // in viewer mode while keeping arrow-pan + zoom navigation.
        this.keyboard = new BpmnLiteKeyboardController({
            editor: this.bpmnEditor,
            commands: this.shellEditor.commands,
            viewport: this.shellEditor.viewport,
            readOnly: isViewer,
            // The page's layer: while a dialog is open over the canvas, Delete there deletes nothing on it.
            keys: handler => this.keyboardScope.bind(this.pageEl, handler),
        });

        // F-8 redesign -- auto-toggle the sidebar based on selection
        // state. Selecting an element/flow expands the property
        // panel; clicking empty canvas (selection -> null) slides it
        // back off. Matches Figma's right-rail behaviour. The
        // sidebar starts collapsed (F-8 default).
        if (this.shellEditor.sidebar !== undefined) {
            const sidebar = this.shellEditor.sidebar;
            rememberPanelWidth(sidebar, this.prefs, 'designer.bpmn.properties', this.destroyRef);
            this.offSelectionAutoToggle =
                this.bpmnEditor.selection.onChange((target) => {
                    const opening = sidebar.isCollapsed && target !== null;
                    sidebar.setCollapsed(target === null);
                    // An open panel leaves the canvas as it is: a shape selected now is kept in sight at once. One
                    // that opens the panel is kept in sight when the canvas has narrowed (below).
                    if (!opening && target?.kind === 'element') this.keepInView(target.id);
                });
            // The panel narrows the canvas from the right, on opening and on a resize: once the canvas has its new
            // width, the selected shape is moved back into sight if it is past the edge.
            const canvas = this.shellEditor.canvasGroup.ownerSVGElement;
            if (canvas !== null && typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(() => {
                    const target = this.bpmnEditor?.selection.target ?? null;
                    if (target?.kind === 'element') this.keepInView(target.id);
                });
                observer.observe(canvas);
                this.destroyRef.onDestroy(() => observer.disconnect());
            }
        }

        // Connect mode is constructed lazily on first toggle (saves
        // the listener attach when the user never enters it).

        if (isViewer && versionNumber !== null) {
            await this.loadVersion(key, versionNumber);
        } else {
            await this.loadDraft(key);
            this.tellHost(!isViewer);
        }
    }

    /**
     * Drawn in a host page: the host is told once the draft is read that it can save it, or why it cannot be edited
     * (the draft unread, or changing it needs an elevated session), and, editing, when the workflow moves off its
     * saved point.
     */
    private tellHost(editing: boolean): void {
        const host = this.editorHost;
        if (host === null || this.bpmnEditor === undefined) return;
        if (this.draftUnread()) {
            host.refused('This workflow could not be read, so it cannot be edited here.');
            return;
        }
        if (this.draftReadOnly()) {
            host.refused('You can read this workflow. Changing it needs an elevated session.');
            return;
        }
        host.register({
            save: version => this.saveOver(version),
            text: () => (this.bpmnEditor === undefined ? '' : bpmnLiteModelToJson(this.bpmnEditor.state)),
        });
        if (!editing) return;
        this.destroyRef.onDestroy(this.shellEditor!.commands.onChange(() => {
            if (!this.shellEditor!.commands.atSavedPoint) host.changed();
        }));
    }

    /**
     * Hosted: the workflow saved over `version` (If-Match), answering the version written. Saved or deleted meanwhile
     * is refused and nothing is overwritten or made again; any other refusal carries its words.
     */
    async saveOver(version: string): Promise<string> {
        if (!this.bpmnEditor || this.draftUnread()) throw new HostedSaveRefused(0, null);
        const sent = this.shellEditor?.commands.savePoint();
        try {
            const result = await firstValueFrom(
                this.designer.saveWorkflowDraft(this.definitionKey, bpmnLiteModelToJson(this.bpmnEditor.state), version),
            );
            this.savedDraft(result, sent);
            // Typed while the save ran and not left yet: said before the host may draw the editor again, reading.
            this.pendingEdit.commit();
            return result.contentHash ?? version;
        } catch (err) {
            const status = err instanceof HttpErrorResponse ? err.status : 0;
            throw new HostedSaveRefused(status, status === 412 || status === 404 ? null : errorMessage(err));
        }
    }

    /** A save answered: the version the draft is at, and the workflow at its saved point (its undo history kept). */
    private savedDraft(result: { contentHash?: string | null; lastModifiedAt: string }, sent: SavePoint | undefined): void {
        this.draftVersion = result.contentHash ?? null;
        this.lastSavedAt.set(result.lastModifiedAt);
        this.readCatalogRow();
        this.markSaved(sent);
        this.toast.success(`Saved draft for "${this.definitionKey}".`);
    }

    /** The state a save sent is the saved one: what was changed while it ran stays unsaved. */
    private markSaved(sent: SavePoint | undefined): void {
        this.shellEditor?.commands.markSaved(sent);
        this.dirtyState.set(this.shellEditor !== undefined && !this.shellEditor.commands.atSavedPoint);
    }

    /**
     * Extracted from `ngAfterViewInit`
     * so the post-fork flow can re-invoke it without re-mounting the
     * shell / palette / panel chrome.
     *
     * Three paths:
     *  1. **200 OK** -- normal draft load; seeds the editor model +
     *     stamps the `lastSavedAt` indicator + reads `latestVersionSource`
     *     + `moduleLock` to decide whether to surface the
     *     "Forked from module" chip.
     *  2. **HTTP 409 + `X-CoolMS-Workflow-Source: contributor`** --
     *     the typed `ContributorSourceHasNoDraftException` from the
     *     backend. Switch into the contributor banner state; the
     *     editor stays hidden until Fork-to-VFS lands.
     *  3. **Other error** -- generic load failure; renders the
     *     legacy `loadError` alert. Pre-existing behaviour.
     */
    private async loadDraft(key: string): Promise<void> {
        if (!this.bpmnEditor) return;

        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.draftUnread.set(false);
        this.conflict.set(null);
        this.draftVersion = null;
        this.contributorBanner.set(null);
        this.forkedFromModule.set(false);

        try {
            const payload = await firstValueFrom(
                this.designer.getWorkflowDraft(key),
            );
            this.lastSavedAt.set(payload.lastModifiedAt);
            this.draftVersion = payload.contentHash ?? null;

            // The forked-from-module chip is keyed off the
            // latest version row's (source, moduleLock) tuple, both
            // surfaced on the draft resource.
            this.forkedFromModule.set(
                payload.latestVersionSource === 'contributor'
                    && payload.moduleLock === true,
            );

            this.loadBody(payload.body, key);
        } catch (err) {
            if (isContributorSource409(err)) {
                // The backend signalled a
                // contributor-source definition with no editable
                // draft. Render the banner; the editor stays unmounted
                // until the user forks or navigates away.
                const shippedVersion = contributorSourceVersion(err);
                this.contributorBanner.set({
                    title: this.definitionKey,
                    message: '',
                    // Drives the read-only "View" action. Viewing a
                    // module's workflow should never require forking it.
                    viewVersion: shippedVersion,
                });
            } else if (err instanceof HttpErrorResponse && err.status === 404) {
                // No such workflow yet (New on the Definitions list): an empty canvas, and nothing is made until Save,
                // which creates it and never writes over one made since (no version read: If-None-Match).
                this.lastSavedAt.set(null);
                this.loadBody('', key);
            } else {
                // Banner ONLY -- see the note in `loadVersion`. The inline
                // banner is the durable surface AND carries Retry; a
                // duplicate toast just says the same thing twice.
                this.loadError.set(`This workflow could not be opened. ${sentence(errorMessage(err))}`);
                this.loadErrorFailure.set(err);
                this.draftUnread.set(true);
            }
        } finally {
            this.isLoading.set(false);
        }
    }

    /**
     * Viewer-mode load (slice-3 unification, was the bespoke
     * `bpmn-editor-dialog`'s viewer path). Fetches the pinned bytes of a
     * deployed `v{N}` via {@link DesignerService.getWorkflowVersion} and
     * seeds the editor read-only. No contributor / fork / revert logic --
     * a deployed version is immutable by construction. The "Deployed vN"
     * badge is surfaced by stamping `latestVersion`.
     */
    private async loadVersion(key: string, version: number): Promise<void> {
        if (!this.bpmnEditor) return;
        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.contributorBanner.set(null);
        this.forkedFromModule.set(false);
        try {
            const payload = await firstValueFrom(
                this.designer.getWorkflowVersion(key, version),
            );
            this.lastSavedAt.set(payload.deployedAt);
            this.latestVersion.set(version);
            this.loadBody(payload.body, key);
        } catch (err) {
            /**
             * Error state ONLY, no toast. The error state was built
             * "instead of a blank panel + a transient toast that scrolls
             * away" -- emitting both showed the same sentence twice and
             * was what the designer's error UI got flagged for. Toasts
             * stay for ACTIONS the user just triggered (Save / Deploy /
             * Fork), where there is no inline surface to carry them.
             */
            this.loadError.set(`Version ${version} of this workflow could not be opened. ${sentence(errorMessage(err))}`);
            this.loadErrorFailure.set(err);
        } finally {
            this.isLoading.set(false);
        }
    }

    /**
     * Seed the editor from a fetched JSON body, tolerating a malformed
     * body by falling back to an empty model + a toast (so the editor
     * always mounts cleanly even atop half-written bytes). Shared by the
     * draft + version load paths. `queueMicrotask` defers the fit past
     * `load()`'s synchronous repaint so the canvas SVG has its size
     * before `getBoundingClientRect()` runs.
     */
    private loadBody(body: string, key: string): void {
        if (!this.bpmnEditor) return;
        if (body.trim() === '') {
            this.bpmnEditor.load(emptyBpmnLiteModel(key));
            this.fitToContent();
            return;
        }
        try {
            const model = bpmnLiteJsonToModel(body);
            this.bpmnEditor.load(model);
            queueMicrotask(() => this.fitToContent());
        } catch (parseErr: unknown) {
            this.bpmnEditor.load(emptyBpmnLiteModel(key));
            this.fitToContent();
            const msg =
                parseErr instanceof BpmnLiteParseError
                    ? parseErr.message
                    : errorMessage(parseErr);
            // Not an empty diagram: the stored one could not be read, so the blank is not shown and never saved over it.
            this.loadError.set(`This workflow is stored in a form the editor cannot read, so it is not shown. ${sentence(msg)}`);
            this.draftUnread.set(true);
        }
    }

    /**
     * Whether a change would need an elevated session this one is not: an account that may elevate and has not. An
     * account that cannot elevate opens the draft as before, and the server answers its first change.
     */
    private async changeNeedsElevation(): Promise<boolean> {
        try {
            const state = await firstValueFrom(this.elevation.refresh());
            return !state.elevated && state.mayElevate === true;
        } catch {
            return false;
        }
    }

    /** The read-only line's action: Edit elevates first; on a deployed version, a new draft is started from it. */
    protected async onReadOnlyAction(): Promise<void> {
        const pinned = this.effectiveVersion();
        if (pinned === null) {
            const granted = await firstValueFrom(this.elevation.offerFor());
            if (granted || this.elevation.elevated()) this.reopenEditable();
            return;
        }
        if (this.catalogRow()?.latestVersionSource === 'contributor') {
            await this.copyThenEdit();
            return;
        }
        await this.newDraftFrom(pinned);
    }

    /** A module's workflow, viewed: an editable copy is made, and the draft opens to edit. */
    private async copyThenEdit(): Promise<void> {
        if (this.forkPending() || !this.definitionKey) return;
        this.forkPending.set(true);
        this.startingDraft.set(true);
        try {
            await firstValueFrom(this.designer.forkWorkflowToVfs(this.definitionKey));
            this.reopenEditable();
        } catch (err) {
            this.toast.error(`The editable copy was not made: ${errorMessage(err)}`);
        } finally {
            this.forkPending.set(false);
            this.startingDraft.set(false);
        }
    }

    /**
     * Starts the draft again from the version shown: a draft that exists already is replaced, asked once first, and
     * the editable draft opens.
     */
    private async newDraftFrom(version: number): Promise<void> {
        let row = this.catalogRow();
        try {
            row = await this.catalog.fresh(this.definitions.catalogRow('workflow', this.definitionKey));
        } catch {
            // The row last read decides.
        }
        const state = row?.draftState ?? 'none';
        if (state !== 'none') {
            const what = state === 'older_draft'
                ? `the older draft${row?.draftBaseVersion ? `, made from version ${row.draftBaseVersion},` : ''}`
                : 'the draft with changes not deployed';
            const yes = await firstValueFrom(this.confirm.open({
                title: `Start a new draft from version ${version}?`,
                message: `This replaces ${what} and its changes are lost.`,
                confirmLabel: 'Replace draft',
                danger: true,
            }));
            if (!yes) return;
        }
        this.startingDraft.set(true);
        try {
            if (state !== 'none') {
                await firstValueFrom(this.designer.discardDraft('workflows', this.definitionKey));
            }
            this.reopenEditable();
        } catch (err) {
            this.toast.error(`The new draft was not started: ${errorMessage(err)}`);
        } finally {
            this.startingDraft.set(false);
        }
    }

    /** Opens the editable draft: the dialog recreates this page; the routed page loads again without a version. */
    private reopenEditable(): void {
        if (this.embedded()) {
            this.editDraft.emit();
            return;
        }
        window.location.assign(window.location.pathname);
    }

    /**
     * UI-polish -- retry handler for the error state (`cms-state`) shown
     * on a failed initial load. Re-runs the correct load path (the pinned
     * version in viewer mode, else the editable draft). No-op until the
     * definition key is known (the malformed-route case).
     */
    protected retryLoad(): void {
        const key = this.definitionKey;
        if (key === '') return;
        // Effective, not the raw input -- a `?version=` viewer must retry
        // the VERSION load, not fall through to the draft (which 409s for
        // a contributor-source definition and would re-show the banner).
        const v = this.effectiveVersion();
        if (v !== null) {
            void this.loadVersion(key, v);
        } else {
            void this.loadDraft(key);
        }
    }

    /**
     * Fork-to-VFS click handler.
     * POSTs the lifecycle action + on success reloads the draft (now
     * editable). The backend returns the freshly-minted draft body
     * in the same response, but reusing `loadDraft` keeps the
     * editor-mount path consistent with the normal opening flow.
     */
    async onForkToVfs(): Promise<void> {
        if (this.forkPending() || !this.definitionKey) return;
        this.forkPending.set(true);
        try {
            await firstValueFrom(
                this.designer.forkWorkflowToVfs(this.definitionKey),
            );
            this.toast.success(`An editable copy of "${this.definitionKey}" is ready to edit.`);
            await this.loadDraft(this.definitionKey);
        } catch (err) {
            this.toast.error(`The editable copy was not made: ${errorMessage(err)}`);
        } finally {
            this.forkPending.set(false);
        }
    }

    /**
     * Revert-to-module click handler.
     * POSTs the lifecycle action + navigates the user back to the
     * contributor-banner state (the canonical body is now the
     * module's again, so the draft they were editing is orphan
     * history). Confirms before firing because revert discards
     * lifecycle state that won't come back without a fresh fork.
     */
    async onRevertToModule(): Promise<void> {
        if (this.revertPending() || !this.definitionKey) return;
        const ok = window.confirm(
            `Revert "${this.definitionKey}" to the module-shipped baseline?`
            + '\n\n'
            + 'The local draft will be orphaned (kept in history but no '
            + 'longer active). Subsequent module body upgrades will '
            + 'resume drift detection. You can fork again at any time.',
        );
        if (!ok) return;

        this.revertPending.set(true);
        try {
            await firstValueFrom(
                this.designer.revertWorkflowToModule(this.definitionKey),
            );
            this.toast.success(
                `Reverted "${this.definitionKey}" to module baseline.`,
            );
            // Reload the draft -- which will now 409 + render the
            // contributor banner, mirroring the cold-open path for
            // an unforked contributor-source definition.
            await this.loadDraft(this.definitionKey);
        } catch (err) {
            this.toast.error(`Revert failed: ${errorMessage(err)}`);
        } finally {
            this.revertPending.set(false);
        }
    }

    ngOnDestroy(): void {
        // F-8 -- drop selection auto-toggle subscription first so a
        // teardown-driven selection clear can't fire setCollapsed on
        // a half-torn-down sidebar.
        try {
            this.offSelectionAutoToggle?.();
        } catch {
            // ignore
        }
        try {
            this.keyboard?.dispose();
        } catch {
            // ignore
        }
        try {
            this.pan?.dispose();
        } catch {
            // ignore
        }
        try {
            this.connect?.dispose();
        } catch {
            // ignore
        }
        try {
            this.connectHandle?.dispose();
        } catch {
            // ignore
        }
        try {
            this.moveController?.dispose();
        } catch {
            // ignore
        }
        try {
            this.selectionController?.dispose();
        } catch {
            // ignore
        }
        try {
            this.palette?.dispose();
        } catch {
            // ignore
        }
        try {
            this.panel?.dispose();
        } catch {
            // ignore
        }
        try {
            this.bpmnEditor?.dispose();
        } catch {
            // ignore
        }
        try {
            // Dispose XRefs AFTER the panel so the panel's field
            // unsubscribe sequencing stays clean (the field
            // renderers' `destroy()` calls already ran).
            this.xrefs?.dispose();
        } finally {
            this.shellEditor?.destroy();
        }
    }

    /**
     * -- fetch + register the XRefs scopes the
     * property panel's variant-specific SELECT fields consume:
     *  - `'workflow.handlers'` <- `GET /api/v1/workflow/handlers`
     *  - `'workflow.forms'`    <- `GET /api/v1/workflow/forms` (for workflow authors)
     *  - `'workflow.decisions'` <- `GET /api/v1/workflow/decisions` (the tables a service task may call)
     *
     * Each fetch runs independently so a slow / failing form
     * catalog doesn't block the handler catalog (or vice versa).
     * Both lists are optional: a failed load (an account without the
     * right, a fault) raises no toast and leaves the scope empty, so the
     * field shows its declared empty state and the author can still
     * save the draft.
     */
    private async populateXRefs(): Promise<void> {
        if (this.xrefs === undefined) return;
        const xrefs = this.xrefs;

        const handlersTask = firstValueFrom(this.designer.listWorkflowHandlers())
            .then((response) => {
                this.actions.replace(declaredActionsOf(response.member));
                xrefs.registerLookup(
                    'workflow.handlers',
                    response.member.map((row) => ({
                        id: row.key,
                        label: row.label,
                        ...(row.description !== undefined
                            ? { description: row.description }
                            : {}),
                    })),
                );
            })
            .catch(() => {
                // Optional: the field shows its empty state.
            });

        const formsTask = firstValueFrom(this.designer.listForms())
            .then((response) => {
                xrefs.registerLookup('workflow.forms', formChoices(response.member ?? []));
            })
            .catch(() => {
                // Optional: the field shows its empty state.
            });

        const decisionsTask = firstValueFrom(this.designer.listDecisions())
            .then((response) => {
                xrefs.registerLookup('workflow.decisions', decisionChoices(response.member ?? []));
            })
            .catch(() => {
                // Optional: the field shows its empty state.
            });

        await Promise.all([handlersTask, formsTask, decisionsTask]);
    }

    /**
     * Toggle the connect mode. First click constructs the
     * controller + enters; subsequent clicks toggle enter/exit.
     *-4 -- mutually exclusive with PanMode: entering Connect
     * forces Pan to exit, so the three pointer paths (connect / pan /
     * move) stay mutually exclusive without the controllers having
     * to know about each other.
     */
    toggleConnect(): void {
        if (!this.bpmnEditor) return;
        if (this.connect === undefined) {
            this.connect = new ConnectMode({ editor: this.bpmnEditor });
        }
        if (this.connect.active) {
            this.connect.exit();
            this.connectActive.set(false);
        } else {
            this.exitPan();
            this.connect.enter();
            this.connectActive.set(true);
        }
        this.syncToolbarModeButtons();
    }

    /**
     *-4 / F-6 -- toggle the hand-tool (pan) mode. Mirrors
     * {@link toggleConnect} but for {@link PanMode}: lazy-mount on
     * first toggle, mutually exclusive with Connect, surfaces in the
     * action-bar Toolbar via the `bi-hand-index` button.
     */
    togglePan(): void {
        if (!this.bpmnEditor || !this.shellEditor) return;
        if (this.pan === undefined) {
            this.pan = new PanMode({
                editor: this.bpmnEditor,
                viewport: this.shellEditor.viewport,
            });
        }
        if (this.pan.active) {
            this.pan.exit();
            this.panActive.set(false);
        } else {
            this.exitConnect();
            this.pan.enter();
            this.panActive.set(true);
        }
        this.syncToolbarModeButtons();
    }

    /** Internal -- exit Connect mode if active. Used by the mode-exclusivity guards. */
    private exitConnect(): void {
        if (this.connect !== undefined && this.connect.active) {
            this.connect.exit();
            this.connectActive.set(false);
        }
    }

    /** Internal -- exit Pan mode if active. Used by the mode-exclusivity guards. */
    private exitPan(): void {
        if (this.pan !== undefined && this.pan.active) {
            this.pan.exit();
            this.panActive.set(false);
        }
    }

    /**
     *-6 -- push the page's mode-active signals through to the
     * shell Toolbar so the action-bar Connect + Hand buttons show
     * their pressed state. Called from every mode-toggle path
     * (toggleConnect / togglePan / onEscape).
     */
    private syncToolbarModeButtons(): void {
        this.shellEditor?.toolbar?.setConnectActive(this.connectActive());
        this.shellEditor?.toolbar?.setHandActive(this.panActive());
    }

    /**
     *-7.4 -- fit the loaded model into the canvas viewport
     * with a 10% padding margin. Mirrors the dialog implementation:
     * computes the model's element bounding box + reads the canvas
     * SVG's DOM dimensions, then asks the viewport to atomically set
     * zoom + pan so the bbox is centred. No-op when the model has
     * no elements (empty scaffolds open at identity zoom) OR when
     * the canvas hasn't received its layout yet
     * (`getBoundingClientRect()` returning 0x0). Called from the
     * `onFit` shell callback + once after `loadDraft`/`loadBody`.
     */
    /**
     * Pan across just enough that the element stays inside the canvas as it is laid out now (read after the
     * properties panel has opened and narrowed it), and up or down too when asked. Nothing moves when it is in view
     * already.
     */
    private keepInView(id: string, upAndDown = false): void {
        if (this.bpmnEditor === undefined || this.shellEditor === undefined) return;
        const element = this.bpmnEditor.findElement(id);
        const svg = this.shellEditor.canvasGroup.ownerSVGElement;
        if (element === null || svg === null) return;
        const { panX, panY, zoom } = this.shellEditor.viewport.state;
        const { position, size } = element;
        const canvas = svg.getBoundingClientRect();
        const left = position.x * zoom + panX;
        const top = position.y * zoom + panY;
        const dx = panToKeepInView(left, left + size.width * zoom, canvas.width);
        const dy = upAndDown ? panToKeepInView(top, top + size.height * zoom, canvas.height) : 0;
        if (dx !== 0 || dy !== 0) this.shellEditor.viewport.panBy(dx, dy);
    }

    private fitToContent(): void {
        if (this.bpmnEditor === undefined) return;
        if (this.shellEditor === undefined) return;
        const bbox = this.bpmnEditor.contentBbox();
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

    /**
     * Esc exits any active mode (Connect or Pan) so the user has a
     * single muscle memory for "back to default select mode" regardless
     * of which mode they're in. Standard BPMN modeler convention.
     */
    @HostListener('document:keydown.escape')
    onEscape(): void {
        this.exitConnect();
        this.exitPan();
        this.syncToolbarModeButtons();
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

    /** Footer Save -> serialize current model + PUT to the draft endpoint. */
    protected async onSave(): Promise<void> {
        if (!this.bpmnEditor || this.draftUnread() || this.conflict() !== null) return;
        const body = bpmnLiteModelToJson(this.bpmnEditor.state);
        const sent = this.shellEditor?.commands.savePoint();
        try {
            // The save that makes the workflow (no version read) names it; a later one keeps its name.
            const name = this.draftVersion === null && this.givenName() !== '' ? this.givenName() : undefined;
            const result = await firstValueFrom(name === undefined
                ? this.designer.saveWorkflowDraft(this.definitionKey, body, this.draftVersion)
                : this.designer.saveWorkflowDraft(this.definitionKey, body, this.draftVersion, name));
            // Saved IS the clean point. The undo history is deliberately left intact -- clearing the stack to reset
            // the flag would cost the user every undo they had earned.
            this.savedDraft(result, sent);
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
     * Footer Deploy -> Save first (so the backend reads the freshest
     * bytes), then POST deploy. Two HTTP round-trips by design: the
     * user wants to deploy what they see + the backend deployer
     * reads from VFS not request body.
     */
    protected async onDeploy(): Promise<void> {
        if (!this.bpmnEditor || this.draftUnread() || this.conflict() !== null) return;
        this.refusedSteps.set([]);
        try {
            await this.onSave();
        } catch {
            // Save already raised a toast; abort deploy.
            return;
        }
        try {
            const result = await firstValueFrom(
                this.designer.deployWorkflow(this.definitionKey),
            );
            this.latestVersion.set(result.version);
            this.readCatalogRow();
            this.toast.success(
                `Deployed "${this.definitionKey}" v${result.version}.`,
            );
        } catch (err) {
            if (isOlderDraftRefusal(err)) {
                await this.settleOlderDraft();
                return;
            }
            const refused = stepRefusalsOf(err);
            if (refused !== null) {
                const names = new Map(this.bpmnEditor.state.elements.map((element) => [element.id, element.label]));
                this.refusedSteps.set(refused.map((step) => ({ ...step, name: names.get(step.elementId) || step.elementId })));
                return;
            }
            this.toast.error(`Deploy failed: ${errorMessage(err)}`);
        }
    }

    protected selectStep(id: string): void {
        if (!this.bpmnEditor?.findElement(id)) return;
        this.bpmnEditor.selection.select({ kind: 'element', id });
        // Chosen by its name and not on the canvas, so it can stand above or below what is seen.
        this.keepInView(id, true);
    }
}

