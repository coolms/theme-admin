
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  DestroyRef,
  inject,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { createEditor, type Editor, type SavePoint } from '@coolms/designer';
import {
    StateMachineEditor,
    StateMachinePropertyPanel,
    AddPlaceCommand,
    AddTransitionCommand,
    RemovePlaceCommand,
    RemoveTransitionCommand,
    DEFAULT_PLACE_SIZE,
    emptyStateMachineModel,
    type StateMachineModel,
} from '@coolms/designer/state-machine';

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
import { errorMessage, openFailure } from './shared/error-message';
import { DesignerService, type DraftVersion } from './designer.service';
import { DraftConflictBannerComponent } from './shared/draft-conflict-banner.component';
import { draftConflictOf, type DraftConflict } from './shared/draft-conflict';
import { DesignerI18nService } from './designer-i18n.service';
import { PendingEdit } from './shared/pending-edit';
import { UserPreferencesService } from '@coolms/core-angular';
import { rememberPanelWidth } from './panel-width';

/**
 * -- State Machine designer page. Hosts the vanilla-TS
 * {@link StateMachineEditor} (from `@coolms/designer/state-machine`)
 * inside the shared editor shell, wired to the VFS-backed
 * draft + deploy API via {@link DesignerService}. Mirrors the BPMN-Lite
 * designer page but is simpler: the SM editor ships selection +
 * property panel + click-to-select + auto-layout internally, so there's
 * no palette / connect-mode / move-controller / keyboard-controller
 * wiring here.
 *
 * Route: `/admin/designer/state/:key`. A fresh key opens a blank
 * machine (the backend draft GET returns a starter model); Save persists
 * the editor's model JSON; Deploy versions it.
 */
@Component({
    selector: 'app-state-machine-editor-page',
    standalone: true,
    imports: [
    StateComponent,
    CmsPageHeaderComponent,
    DesignerActionFooterComponent,
    LoadingComponent,
    DraftConflictBannerComponent
],
    template: `
        <cms-page-header [title]="title()" />

        <div class="sm-editor-page">
            @if (isLoading()) {
                <div class="sm-editor-page__overlay">
                    <app-loading label="Loading draft…" />
                </div>
            }
            @if (loadError()) {
                <cms-state kind="error" [title]="loadError()!" [error]="loadErrorFailure()" actionLabel="Retry" (acted)="retryLoad()" />
            }
            @if (conflict(); as c) {
                <app-draft-conflict [kind]="c" (reload)="reloadAfterConflict()" />
            }

            <div class="sm-editor-page__chrome" [class.d-none]="draftUnread()">
                <div #host class="sm-editor-page__host"></div>
                <app-designer-action-footer
                    [savedAt]="lastSavedAt()"
                    [deployedVersion]="latestVersion()"
                    [connectHint]="connectActive() ? connectHint() : null"
                    draftLabel="State machine draft · not deployed"
                    (save)="onSave()"
                    (deploy)="onDeploy()" />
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
            .sm-editor-page {
                position: relative;
                flex: 1;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .sm-editor-page__chrome {
                flex: 1;
                display: flex;
                flex-direction: column;
                min-height: 0;
            }
            .sm-editor-page__host {
                flex: 1;
                display: flex;
                min-height: 0;
            }
            .sm-editor-page__overlay {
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
export class StateMachineEditorPage implements AfterViewInit, OnDestroy {
    @ViewChild('host', { static: true })
    private readonly hostRef!: ElementRef<HTMLElement>;

    // Delete/Backspace/Escape belong to the layer the designer lies in (the page, or the dialog it is opened in):
    // none reaches the canvas while a dialog is open over it. Bound in text fields too; onKeyDown keeps its own
    // field guard for Delete/Backspace.
    private readonly unbindKeys = bindKeys(event => {
        this.onKeyDown(event);
        return event.defaultPrevented;
    }, { inControls: true });

    private readonly route = inject(ActivatedRoute);
    private readonly designer = inject(DesignerService);
    private readonly i18n = inject(DesignerI18nService);
    private readonly toast = inject(ToastService);
    private readonly unsaved = inject(UnsavedChangesService);
    private readonly destroyRef = inject(DestroyRef);
    /** The page this editor is drawn in, under its bar; null in the designer's own dialog or page. */
    private readonly editorHost = inject(EDITOR_HOST, { optional: true });
    /**
     * Drawn in a host page that is reading: the machine shown with no create tools, connect, property panel or
     * deletes (the host draws this editor again when its mode changes).
     */
    private readonly reading = this.editorHost?.readOnly() ?? false;
    /** The person's preferences: where the properties panel's width is kept. */
    private readonly prefs = inject(UserPreferencesService);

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
    private smEditor?: StateMachineEditor;
    private panel?: StateMachinePropertyPanel;
    private offSelectionAutoToggle?: () => void;
    /** Unsubscribe for the connect-mode selection listener. */
    private offConnectSelection?: () => void;
    /** Pending source state while connect-mode awaits the target. */
    private connectSource: string | null = null;
    /** True while two-click connect is armed (syncs the toolbar button). */
    readonly connectActive = signal<boolean>(false);
    /** Footer hint text shown while connecting. */
    readonly connectHint = signal<string>('');

    private definitionKey = '';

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
    readonly title = signal<string>('State machine editor');
    readonly lastSavedAt = signal<string | null>(null);
    readonly latestVersion = signal<number>(0);

    async ngAfterViewInit(): Promise<void> {
        const key = this.route.snapshot.paramMap.get('key');
        if (key === null || key === '') {
            this.loadError.set('No state machine key in the URL.');
            this.isLoading.set(false);
            return;
        }
        this.definitionKey = key;
        this.title.set(`State machine: ${key}`);

        // Save / Deploy live in the page footer (Image-Editor chrome), so
        // they are NOT wired into the shell toolbar -- only canvas tools
        // (undo/redo/zoom/fit) stay there.
        await this.i18n.ensureLoaded();
        this.shellEditor = createEditor(this.hostRef.nativeElement, {
            t: this.i18n.translate,
            surface: 'state-machine',
            onFit: () => this.fitToContent(),
            // Renders the Connect button in the shell toolbar's creation
            // group; the page owns the 2-click connect state, exactly as
            // the DRD page does.
            ...(this.reading ? {} : { onToggleConnect: () => this.toggleConnect() }),
        });

        // Two of the three guard layers wire up here; the third is
        // `canDeactivate` on this page's route.
        this.destroyRef.onDestroy(
            this.shellEditor.commands.onChange(() => this.dirtyState.set(!this.shellEditor!.commands.atSavedPoint)),
        );
        if (!this.reading) this.destroyRef.onDestroy(this.unsaved.watch(this, () => this.dirty()));

        // The SM editor's command stack IS the shell's, so the shell
        // toolbar's undo/redo drive the same history the property panel
        // dispatches through.
        this.smEditor = new StateMachineEditor({
            t: this.i18n.translate,
            host: this.shellEditor.body,
            svgGroup: this.shellEditor.canvasGroup,
            commands: this.shellEditor.commands,
        });

        // Create-tools. Until these existed the editor could rename,
        // re-point, property-edit and PRUNE a machine but never BUILD
        // one -- the blank canvas said "Add a place to start modelling"
        // with no way to do it, so new machines were VFS-JSON-only.
        if (!this.reading) this.mountToolbarTools();

        if (this.reading) {
            this.shellEditor.sidebar?.setCollapsed(true);
        } else if (this.shellEditor.sidebar !== undefined) {
            const sidebar = this.shellEditor.sidebar;
            rememberPanelWidth(sidebar, this.prefs, 'designer.state.properties', this.destroyRef);
            this.panel = new StateMachinePropertyPanel({
                host: sidebar.propertyHost,
                editor: this.smEditor,
            });
            // Two-click connect authors a transition: click the source
            // state, then the target.
            this.offConnectSelection = this.smEditor.selection.onChange(
                (target) => this.onSelectionForConnect(target),
            );
            // Expand the property rail when something is selected; slide
            // it back on empty-canvas (workflow scope still edits via the
            // panel, but the rail collapses to maximise canvas).
            this.offSelectionAutoToggle = this.smEditor.selection.onChange(
                (target) => sidebar.setCollapsed(target === null),
            );
            sidebar.setCollapsed(true);
        }

        // Canvas keyboard parity with the BPMN / DRD designers: Delete or
        // Backspace removes the selected place (cascading its transitions) or
        // transition; Esc clears the selection. Document-level for the page's
        // lifetime; torn down in ngOnDestroy.

        await this.loadDraft(key);
        this.tellHost();
    }

    /**
     * Drawn in a host page: the host is told once the draft is read that it can save it, or why it cannot be edited
     * (the draft unread), and, editing, when the machine moves off its saved point.
     */
    private tellHost(): void {
        const host = this.editorHost;
        if (host === null || this.smEditor === undefined) return;
        if (this.draftUnread()) {
            host.refused('This state machine could not be read, so it cannot be edited here.');
            return;
        }
        host.register({
            save: version => this.saveOver(version),
            text: () => (this.smEditor === undefined ? '' : JSON.stringify(this.smEditor.state)),
        });
        if (this.reading) return;
        this.destroyRef.onDestroy(this.shellEditor!.commands.onChange(() => {
            if (!this.shellEditor!.commands.atSavedPoint) host.changed();
        }));
    }

    /**
     * Hosted: the machine saved over `version` (If-Match), answering the version written. Saved or deleted meanwhile
     * is refused and nothing is overwritten or made again; any other refusal carries its words.
     */
    async saveOver(version: string): Promise<string> {
        if (this.smEditor === undefined || this.draftUnread()) throw new HostedSaveRefused(0, null);
        const sent = this.shellEditor?.commands.savePoint();
        try {
            const result = await firstValueFrom(
                this.designer.saveStateMachineDraft(this.definitionKey, JSON.stringify(this.smEditor.state), version),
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

    /** A save answered: the version the draft is at, and the machine at its saved point. */
    private savedDraft(result: { contentHash?: string | null; latestVersion: number }, sent: SavePoint | undefined): void {
        this.draftVersion = result.contentHash ?? null;
        this.latestVersion.set(result.latestVersion);
        this.lastSavedAt.set(new Date().toISOString());
        this.markSaved(sent);
        this.toast.success('Draft saved.');
    }

    /** The state a save sent is the saved one: what was changed while it ran stays unsaved. */
    private markSaved(sent: SavePoint | undefined): void {
        this.shellEditor?.commands.markSaved(sent);
        this.dirtyState.set(this.shellEditor !== undefined && !this.shellEditor.commands.atSavedPoint);
    }

    /**
     * Mount the create-tools into the shell toolbar's creation group,
     * mirroring the DRD page so the two surfaces read the same.
     */
    private mountToolbarTools(): void {
        const toolbar = this.shellEditor?.toolbar;
        if (toolbar === undefined) return;
        const host = toolbar.paletteHost;
        this.makeToolbarButton(host, '+ State', undefined, () => this.addPlace());
        this.makeToolbarButton(host, 'Delete selected', 'bi-trash', () =>
            this.deleteSelected(),
        );
        this.makeToolbarButton(host, 'Auto-arrange', 'bi-diagram-3', () =>
            this.autoArrange(),
        );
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

    /**
     * Add a state. The FIRST one becomes the initial place (see
     * {@link AddPlaceCommand}) so a freshly built machine validates.
     * The id doubles as the Symfony place NAME, so it is selected
     * immediately for renaming in the property panel.
     */
    protected addPlace(): void {
        if (this.smEditor === undefined) return;
        const id = this.smEditor.suggestPlaceId();
        this.smEditor.commandStack.execute(
            new AddPlaceCommand(this.smEditor, {
                id,
                position: this.smEditor.suggestPlacePosition(),
                size: DEFAULT_PLACE_SIZE,
            }),
        );
        this.smEditor.selection.select({ kind: 'place', id });
        this.fitToContent();
    }

    /** Toggle two-click connect mode (source state -> target state). */
    protected toggleConnect(): void {
        if (this.smEditor === undefined) return;
        const next = !this.connectActive();
        this.connectActive.set(next);
        this.shellEditor?.toolbar?.setConnectActive(next);
        if (next) {
            const sel = this.smEditor.selection.target;
            this.connectSource = sel?.kind === 'place' ? sel.id : null;
            this.connectHint.set(
                this.connectSource !== null
                    ? `Connecting from "${this.connectSource}". Click the target state.`
                    : 'Click the source state, then the target state.',
            );
        } else {
            this.connectSource = null;
            this.connectHint.set('');
        }
    }

    /**
     * Second half of the connect gesture. A transition needs a NAME (it
     * is the Symfony transition key), so the new edge is named after the
     * pair and selected for renaming -- an unnamed transition would
     * serialize to a blank config key.
     */
    private onSelectionForConnect(
        target: { kind: 'place' | 'transition'; id: string } | null,
    ): void {
        if (!this.connectActive() || this.smEditor === undefined) return;
        if (target === null || target.kind !== 'place') return;
        const id = target.id;
        if (this.connectSource === null) {
            this.connectSource = id;
            this.connectHint.set(`Connecting from "${id}". Click the target state.`);
            return;
        }
        if (id === this.connectSource) return; // self-transition not authored here
        const transitionId = this.smEditor.suggestTransitionId();
        this.smEditor.commandStack.execute(
            new AddTransitionCommand(this.smEditor, {
                id: transitionId,
                name: `${this.connectSource}_to_${id}`,
                from: this.connectSource,
                to: id,
            }),
        );
        this.connectSource = null;
        this.connectHint.set('Click the source state, then the target state.');
        this.smEditor.selection.select({ kind: 'transition', id: transitionId });
        this.toast.success('Transition added.');
    }

    /** Re-run the column layout over the current machine. */
    protected autoArrange(): void {
        this.smEditor?.autoLayout();
        this.fitToContent();
    }

    private async loadDraft(key: string): Promise<void> {
        if (this.smEditor === undefined) return;
        this.isLoading.set(true);
        this.loadError.set(null);
        this.loadErrorFailure.set(null);
        this.draftUnread.set(false);
        this.conflict.set(null);
        this.draftVersion = null;
        try {
            const payload = await firstValueFrom(
                this.designer.getStateMachineDraft(key),
            );
            this.latestVersion.set(payload.latestVersion);
            this.draftVersion = payload.contentHash ?? null;

            let model: StateMachineModel;
            try {
                model = JSON.parse(payload.body) as StateMachineModel;
            } catch {
                // Not an empty machine: the stored one could not be read, so the blank is not shown and never saved
                // over it.
                model = emptyStateMachineModel(key);
                this.loadError.set('The draft body is not valid JSON, so it is not shown and nothing is saved over it.');
                this.draftUnread.set(true);
            }
            this.smEditor.load(model);
            // Defer the fit past the synchronous repaint so the canvas SVG
            // has received its initial size (getBoundingClientRect != 0x0).
            queueMicrotask(() => this.fitToContent());
        } catch (err) {
            this.loadError.set(`This state machine could not be opened. ${openFailure(err)}`);
            this.loadErrorFailure.set(err);
            this.draftUnread.set(true);
        } finally {
            this.isLoading.set(false);
        }
    }

    /** UI-polish -- retry the initial draft load from the shared error banner. */
    protected retryLoad(): void {
        if (this.definitionKey === '') return;
        void this.loadDraft(this.definitionKey);
    }

    /** The conflict banner's Reload: the draft as it is now, and its version, in place of the edits. */
    protected reloadAfterConflict(): void {
        this.dirtyState.set(false);
        this.shellEditor?.commands.markSaved();
        void this.loadDraft(this.definitionKey);
    }

    protected async onSave(): Promise<void> {
        if (this.smEditor === undefined || this.definitionKey === '' || this.draftUnread() || this.conflict() !== null) return;
        const body = JSON.stringify(this.smEditor.state);
        const sent = this.shellEditor?.commands.savePoint();
        try {
            const result = await firstValueFrom(
                this.designer.saveStateMachineDraft(this.definitionKey, body, this.draftVersion),
            );
            this.savedDraft(result, sent);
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
        if (this.smEditor === undefined || this.definitionKey === '' || this.draftUnread() || this.conflict() !== null) return;
        // Save first -- the deployer reads the persisted draft, not the
        // request body (mirrors the BPMN designer's save-then-deploy).
        const body = JSON.stringify(this.smEditor.state);
        const sent = this.shellEditor?.commands.savePoint();
        let saved = false;
        try {
            const draft = await firstValueFrom(
                this.designer.saveStateMachineDraft(this.definitionKey, body, this.draftVersion),
            );
            this.draftVersion = draft.contentHash ?? null;
            saved = true;
            const result = await firstValueFrom(
                this.designer.deployStateMachine(this.definitionKey),
            );
            this.latestVersion.set(result.version);
            this.lastSavedAt.set(new Date().toISOString());
            this.markSaved(sent);
            this.toast.success(
                `Deployed "${this.definitionKey}" v${result.version}.`,
            );
        } catch (err) {
            // Only the save's own refusal is a conflict; a deploy that fails after it is a failed deploy.
            const conflict = saved ? null : draftConflictOf(err);
            if (conflict !== null) {
                this.conflict.set(conflict);

                return;
            }
            this.toast.error(`Deploy failed: ${errorMessage(err)}`);
        }
    }

    private fitToContent(): void {
        if (this.smEditor === undefined || this.shellEditor === undefined) return;
        const bbox = this.smEditor.contentBbox();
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
     * Delete the selected place (cascading its incident transitions) or the
     * selected transition, as one undoable command. Clears the selection
     * afterwards so the property rail collapses to workflow scope.
     */
    private deleteSelected(): void {
        if (this.reading) return;
        if (this.smEditor === undefined) return;
        const target = this.smEditor.selection.target;
        if (target === null) return;
        if (target.kind === 'place') {
            this.smEditor.commandStack.execute(
                new RemovePlaceCommand(this.smEditor, target.id),
            );
        } else {
            this.smEditor.commandStack.execute(
                new RemoveTransitionCommand(this.smEditor, target.id),
            );
        }
        this.smEditor.selection.clear();
    }

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        if (this.smEditor === undefined) return;
        // Esc clears the selection (the SM editor has no connect/transient mode).
        if (event.key === 'Escape') {
            this.smEditor.selection.clear();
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
        if (this.smEditor.selection.target === null) return;
        event.preventDefault();
        this.deleteSelected();
    };

    ngOnDestroy(): void {
        this.unbindKeys();
        try {
            this.offConnectSelection?.();
            this.offSelectionAutoToggle?.();
        } catch {
            // ignore
        }
        try {
            this.panel?.dispose();
        } catch {
            // ignore
        }
        try {
            this.smEditor?.dispose();
        } finally {
            this.shellEditor?.destroy();
        }
    }
}
