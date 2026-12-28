import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    OnInit,
    signal,
    untracked,
    ViewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';

import { HttpClient } from '@angular/common/http';
import { Dialog } from '@angular/cdk/dialog';
import { firstValueFrom, Observable } from 'rxjs';
import {
    CoolmsImageEditorHostComponent,
    type CoolmsImageEditorHostData,
    type CoolmsImageEditorHostResult,
} from '@coolms/image-editor-angular';
import { Store } from '@ngxs/store';
import {
    AppConfigState, ErrorHandlerService, isElevationRefusal, NaviGraphService, resolvePattern, UserPreferencesService,
} from '@coolms/core-angular';
import {
    catchError,
    debounce,
    debounceTime,
    distinctUntilChanged,
    EMPTY,
    filter,
    forkJoin,
    map,
    of,
    Subject,
    switchMap,
    timer,
} from 'rxjs';
import { failureWords } from '../../shared/failure-words';
import { MediaService } from './media.service';
import { DisplayUrlRefetchGate, refreshWhileVisible } from './display-url-refresh';
import { MediaAssetDto, MediaViewMode, mediaAssetSourceUrl } from './media.types';
import { MediaPermissionsComponent } from './media-permissions.component';
import { CollectionPermissionsComponent } from './collection-permissions.component';
import { MoveToDialogComponent } from './move-to-dialog.component';
import {
    bindKeys,
    CmsPageHeaderComponent,
    ConfirmDialogService,
    DeleteNodeDialogComponent,
    DeleteNodeDialogResult,
    ExplorerLayoutComponent,
    ExplorerViewSwitcherComponent,
    PageFooterService,
    PageToolbarComponent,
    ToastService,
    ToolbarAction,
} from '@coolms/ui-angular';
import { MediaPageStateService } from './media-page-state.service';
import { downloadMediaAsset } from './media-download';
import { VfsDownloadService } from '../vfs/vfs-download.service';
import { VfsLiveEventsService } from '../vfs/vfs-live-events.service';
import { deleteQuestion, KEPT_OUT_OF_REACH } from '../../shared/delete-question';

export type ToolbarContext =
    | { type: 'none' }
    | { type: 'collection'; path: string; name: string }
    | { type: 'files'; assets: MediaAssetDto[] };

/**
 * Media Library page -- thin orchestrator.
 *
 * Provides MediaPageStateService (scoped to this page subtree) and
 * subscribes to its action Subjects to perform API calls / open dialogs.
 *
 * All UI (collections tree, grid, detail panel, status bar) is rendered by
 * slot components loaded dynamically via ExplorerLayoutComponent.
 *
 * Only the page toolbar (breadcrumb + search + mime filter) is rendered
 * directly here and projected into ExplorerLayoutComponent via ng-content.
 */
@Component({
    selector: 'app-media-library',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [MediaPageStateService, PageFooterService],
    imports: [
    PageToolbarComponent,
    CmsPageHeaderComponent,
    ExplorerLayoutComponent,
    ExplorerViewSwitcherComponent
],
    template: `
        <div class="media-library-page">

            <app-explorer-layout
                #layout
                layoutId="media:library"
                [context]="pageContext()"
                (backgroundClick)="state.selectedIds.set([])">

                <!-- Page header: fixed title + global primary actions -->
                <cms-page-header
                    explorer-header
                    title="Media library"
                    icon="images"
                    [actions]="headerActions()"
                    (actionClick)="onToolbarAction($event)" />

                <!-- Toolbar projected into ExplorerLayoutComponent's ng-content.
                     The breadcrumb has moved to a dedicated row at the top of
                     the grid (rendered by MediaGridSlotComponent). -->
                <!-- alwaysShow: this bar hosts the search, the type filter and
                     the view switcher, none of which are "actions". Without it
                     the whole row vanishes whenever nothing is selected. -->
                <app-page-toolbar
                    [alwaysShow]="true"
                    [treeSlug]="toolbarTree"
                    [context]="actionContext()"
                    (headerActionsChanged)="headerActions.set($event)"
                    (actionClick)="onToolbarAction($event)">

                    <div toolbar-filters class="d-flex gap-2">
                        <input type="text"
                               class="cms-input"
                               placeholder="Search…"
                               style="width: 200px"
                               (input)="onSearchChange($any($event.target).value)" />

                        <select class="cms-select"
                                style="width: 130px"
                                (change)="onMimeFilterChange($any($event.target).value)">
                            <option value="">All types</option>
                            <option value="image/">Images</option>
                            <option value="video/">Videos</option>
                            <option value="audio/">Audio</option>
                        </select>
                    </div>

                    <!-- — the same switcher Pages uses, fed by the modes
                         media:library declares. Media used to seed four view-*
                         NaviGraph nodes with its own icons and its own word for
                         the wide row ("list", which meant the TABLE in Pages).
                         One component, one vocabulary. -->
                    <app-explorer-view-switcher
                        toolbar-right-extra
                        [modes]="layout.viewModes()"
                        [active]="state.viewMode()"
                        (modeChange)="state.viewMode.set($event)" />

                </app-page-toolbar>

                <!-- Hidden file input — triggered by uploadRequested$ / toolbar Upload -->
                <input #fileInput type="file" hidden multiple
                       (change)="onFileInputChange($event)" />

            </app-explorer-layout>

        </div>
    `,
    styles: [`
        :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
        .media-library-page { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; }
    `],
})
export class MediaLibraryPage implements OnInit {
    // -- Injected services ---------------------------------------------------

    readonly state = inject(MediaPageStateService);
    private readonly footer     = inject(PageFooterService);

    private readonly svc        = inject(MediaService);
    private readonly dialog     = inject(Dialog);
    private readonly prefs      = inject(UserPreferencesService);
    private readonly naviGraph  = inject(NaviGraphService);
    private readonly store      = inject(Store);
    private readonly confirmSvc = inject(ConfirmDialogService);
    private readonly toast      = inject(ToastService);
    private readonly downloads  = inject(VfsDownloadService);
    private readonly errors     = inject(ErrorHandlerService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly http       = inject(HttpClient);
    private readonly liveEvents = inject(VfsLiveEventsService);

    @ViewChild('fileInput') fileInputRef!: ElementRef<HTMLInputElement>;

    // -- Page-local pagination state -----------------------------------------

    private readonly search     = signal('');
    private readonly mimeFilter = signal('');
    private readonly page       = signal(1);
    private readonly limit      = signal(24);
    private loadId              = 0;
    private readonly searchSubject = new Subject<string>();
    /** When the listing reads itself again so its signed display URLs never go stale. */
    private readonly displayUrls = new DisplayUrlRefetchGate(() => this.refreshInPlace());
    /** A quiet in-place refresh of the listed rows (re-signed display URLs) is in flight. */
    private refreshing = false;

    // -- Computed context passed to ExplorerLayout ---------------------------

    readonly pageContext = computed((): Record<string, unknown> => ({
        // The right panel hosts either an asset OR a collection -- show it for both.
        activeItem: this.state.activeAsset() ?? this.state.activeCollection(),
    }));

    // -- Computed toolbar state ----------------------------------------------

    readonly selectedAssets = computed(() =>
        this.state.assets().filter(a => this.state.selectedIds().includes(a.id))
    );

    readonly toolbarContext = computed((): ToolbarContext => {
        const files = this.selectedAssets();
        if (files.length > 0) return { type: 'files', assets: files };
        const dir = this.state.currentDir();
        if (dir !== '/media') return { type: 'collection', path: dir, name: dir.split('/').at(-1) ?? dir };
        return { type: 'none' };
    });

    /**
     * The bar and the header both render `navi.toolbar.media`; this page only
     * says what state it is in.
     *
     * Three computeds used to live here: one picking header actions out of the
     * tree by a hardcoded id set, one mapping the rest into the bar (with its
     * own divider trimming), one for the right-hand group. The tree says
     * `position: header` now, and the shared toolbar does the rest -- the same
     * conversion the VFS explorer got, which is where the second copy of this
     * mapper lived.
     */
    readonly toolbarTree = 'navi.toolbar.media';
    readonly headerActions = signal<ToolbarAction[]>([]);

    /**
     * What the tree's conditions are evaluated against.
     *
     * `mimeType` is set when exactly one asset is selected so showWhen rules can
     * filter by it (Edit Image only appears for `image/*`). Multi-select and
     * non-asset contexts do not expose it.
     *
     * `status` exposes the focused asset's processing status (asset actions
     * carry `status eq 'ready'` -- operating on pending / failed assets risks
     * acting on pre-process bytes). A multi-selection reports `ready` only if
     * every asset is, otherwise `mixed` so the strict predicate hides them.
     * Non-asset contexts do not expose it at all, and treats an absent
     * field as false, which is the outcome we want.
     */
    readonly actionContext = computed((): Record<string, unknown> => {
        const ctx      = this.toolbarContext();
        const selected = this.selectedAssets();

        const _context = ctx.type === 'none'
            ? 'background'
            : ctx.type === 'collection' ? 'collection' : 'asset';

        const focusedMime = (_context === 'asset' && selected.length === 1) ? selected[0]?.mimeType : undefined;

        let focusedStatus: string | undefined;
        if (_context === 'asset') {
            if (selected.length === 1) {
                focusedStatus = selected[0]?.status;
            } else if (selected.length > 1) {
                focusedStatus = selected.every(a => a.status === 'ready') ? 'ready' : 'mixed';
            }
        }

        return {
            _context,
            _single:  selected.length <= 1,
            _surface: 'toolbar',
            _propertiesPanelOpen: this.state.activeAsset() !== null,
            _collectionPanelOpen: this.state.activeCollection() !== null,
            mimeType: focusedMime,
            status:   focusedStatus,
        };
    });

    // -- Constructor ---------------------------------------------------------

    constructor() {
        // The library's shortcuts belong to the page: none fires while the image editor, a viewer or a dialog is
        // open over it, nor while the person types.
        bindKeys(event => this.onKeydown(event));

        // Keep footer status bar in sync with media state
        // The count says what the grid shows: nothing while the list failed, and "24 of 25" while
        // a later page has not loaded yet ("All 25 files loaded" over 24 tiles, or over none, is what it
        // said before).
        effect(() => {
            const loading  = this.state.loading();
            const total    = this.state.totalItems();
            const loaded   = this.state.assets().length;
            const failed   = this.state.listError() !== null;
            const selected = this.state.selectedIds().length;

            this.footer.set({
                loading,
                count:    loading || failed || total === 0
                            ? undefined
                            : loaded >= total
                                ? `${total} file${total === 1 ? '' : 's'}`
                                : `${loaded} of ${total} files loaded`,
                selected: selected > 0 ? `${selected} selected` : undefined,
            });
        });

        this.state.reloadRequested$.pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(() => this.resetAndLoad());

        // Signed display URLs stop working 15 to 30 minutes after a read: read the
        // listing again every 15 minutes while the page is visible, and once on an
        // image error (at most once a minute).
        refreshWhileVisible(this.displayUrls, this.destroyRef);
        this.state.displayUrlFailed$.pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(src => this.displayUrls.imageFailed(src));

        // Debounce search input
        this.searchSubject.pipe(
            debounceTime(300),
            distinctUntilChanged(),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(value => this.search.set(value));

        // Reload assets when search / mime / dir changes
        effect(() => {
            this.search();
            this.mimeFilter();
            this.state.currentDir();
            untracked(() => this.resetAndLoad());
        });

        // Live updates: when another session creates / deletes / renames /
        // moves an asset in the collection we're viewing, the backend
        // publishes to `vfs.parent.{collectionNodeId}` (every VFS mutation
        // emits). Refetch the grid (debounced to collapse bursts
        // like a multi-file upload). Mirrors the VFS File Explorer's
        // `VfsLiveEventsService` wiring, resolving the collection path to its
        // Node id via the same `/vfs/files` stat the explorer uses; switchMap
        // tears down the previous channel subscription on navigation.
        toObservable(this.state.currentDir).pipe(
            switchMap(dir => this.changesIn(dir)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(change => this.followChange(change));

        // The right panel follows the selection in MediaPageStateService.
    }

    // -- Lifecycle -----------------------------------------------------------

    ngOnInit(): void {
        // Load toolbar navgraph
        const naviManifest = this.store.selectSnapshot(AppConfigState.manifest)?.navi;
        if (naviManifest?.nodesByTree) {
            const url = resolvePattern(naviManifest.nodesByTree, { slug: 'navi.toolbar.media' });
            this.naviGraph.loadTree(url).pipe(
                takeUntilDestroyed(this.destroyRef),
            ).subscribe(nodes => this.state.toolbarNodes.set(nodes));
        }

        // Subscribe to action subjects from slot components

        this.state.uploadRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.fileInputRef?.nativeElement.click());

        this.state.filesDropped$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(files => this.uploadFiles(files));

        this.state.permissionsRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(asset => this.openPermissions(asset));

        this.state.collectionPermsRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(path => this.openCollectionPermissions(path));

        this.state.moveRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(asset => this.openMoveDialog(asset));

        this.state.assetDeleteRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(assets => this.deleteAssets(assets));

        this.state.editImageRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(asset => { void this.openImageEditor(asset); });

        this.state.propertiesToggleRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(asset => this.togglePropertiesPanel(asset));

        this.state.assetSaved$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(updated => {
                this.state.assets.update(list => list.map(a => a.id === updated.id ? updated : a));
            });

        this.state.loadNextPageRequested$.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.page.update(p => p + 1);
                this.loadNextPage();
            });

        // Initial collections load
        this.loadCollections();
    }

    // -- Toolbar action handler ----------------------------------------------

    onToolbarAction(action: string): void {
        switch (action) {
            case 'upload':
                this.fileInputRef?.nativeElement.click();
                break;

            case 'new-collection':
            case 'new-sub':
                this.state.newCollectionRequested$.next();
                break;

            case 'col-perms':
                this.openCollectionPermissions(this.state.currentDir());
                break;

            case 'col-properties': {
                const path = this.state.currentDir();
                this.toggleCollectionProperties(path, path.split('/').at(-1) ?? path);
                break;
            }

            case 'rename':
                this.state.renameCollectionRequested$.next(this.state.currentDir());
                break;

            case 'delete-col': {
                const colPath = this.state.currentDir();
                const colName = colPath.split('/').at(-1) ?? '';
                const ref = this.dialog.open<DeleteNodeDialogResult | null>(DeleteNodeDialogComponent, {
                    data: {
                        name:           colName,
                        message:        KEPT_OUT_OF_REACH,
                        showRecursive:  true,
                        recursiveLabel: 'Delete all files inside this collection',
                    },
                });
                ref.closed.pipe(
                    filter((result): result is DeleteNodeDialogResult => result !== null && result !== undefined),
                    switchMap(result => this.svc.deleteCollection(colPath, result.recursive).pipe(
                        catchError((err: unknown) => { this.toast.error(failureWords(err)); return EMPTY; }),
                    )),
                    takeUntilDestroyed(this.destroyRef),
                ).subscribe(() => {
                    this.state.currentDir.set('/media');
                    this.loadCollections();
                });
                break;
            }

            // Right-panel decoupling: `case 'edit':` retired alongside
            // the `/edit` NaviGraph node. The Properties action now
            // owns the Details-panel open path.

            case 'edit-image': {
                const target = this.selectedAssets()[0];
                if (target) void this.openImageEditor(target);
                break;
            }

            case 'perms':
                if (this.selectedAssets()[0]) this.openPermissions(this.selectedAssets()[0]);
                break;

            case 'move':
                if (this.selectedAssets().length > 0) this.openMoveDialog(this.selectedAssets()[0]);
                break;

            case 'download':
                downloadMediaAsset(this.selectedAssets()[0], this.downloads, this.toast);
                break;

            case 'delete':
                this.deleteAssets(this.selectedAssets());
                break;

            case 'properties': {
                // Media decoupling: Properties toggles the Details
                // panel for the single selected asset. Multi-select
                // is gated out by the NaviGraph showWhen predicate
                // (`_single eq true`), so this handler assumes one
                // asset is in scope.
                const sel = this.selectedAssets();
                if (sel.length !== 1) return;
                this.togglePropertiesPanel(sel[0]);
                break;
            }
        }
    }

    /**
     * Toggle the Details panel for the given asset. Open if closed
     * (or showing a different asset); close if it's already the
     * active asset. Shared by the toolbar Properties action and the
     * context-menu Properties action.
     */
    private togglePropertiesPanel(asset: MediaAssetDto): void {
        void this.state.showPanel(this.state.activeAsset()?.id === asset.id ? null : { asset });
    }

    /**
     * Open / close the collection Properties panel (localized title + description)
     * for the given directory path. Mutually exclusive with the asset panel.
     */
    private toggleCollectionProperties(path: string, name: string): void {
        void this.state.showPanel(this.state.activeCollection()?.path === path ? null : { collection: { path, name } });
    }

    // -- File upload ---------------------------------------------------------

    onFileInputChange(event: Event): void {
        const input = event.target as HTMLInputElement;
        const files = Array.from(input.files ?? []);
        input.value = '';
        this.uploadFiles(files);
    }

    private uploadFiles(files: File[]): void {
        for (const file of files) {
            this.svc.upload(file, this.state.currentDir()).pipe(
                takeUntilDestroyed(this.destroyRef),
            ).subscribe(progress => {
                if (progress.status === 'done')  this.resetAndLoad();
                if (progress.status === 'error') this.toast.error(progress.error ?? 'Upload failed', file.name);
            });
        }
    }

    // -- Dialogs -------------------------------------------------------------

    /**
     * Phase 1C: opens the headless image editor on the focused asset.
     * Same flow as the existing Edit Image button in the detail panel,
     * fired from the toolbar / context-menu surfaces via the
     * `'edit-image'` NaviGraph action.
     *
     * Defence in depth: NaviGraph showWhen already gates the
     * `edit-image` action to `status eq 'ready'`, and the grid
     * dblclick path filters too. This guard handles flows that
     * bypass both surfaces (deep links, race where status flips
     * during the click sequence). Toasts and returns instead of
     * throwing so the click feels like a no-op to the user.
     */
    private async openImageEditor(asset: MediaAssetDto): Promise<void> {
        if (asset.status !== 'ready') {
            this.toast.info(
                asset.status === 'failed'
                    ? 'Image failed to process and cannot be edited.'
                    : 'Image is still processing. Please wait a moment and try again.',
                asset.originalFilename,
            );
            return;
        }
        const data: CoolmsImageEditorHostData = {
            context: 'media',
            asset: {
                uuid:        asset.id,
                originalUrl: asset.originalUrl ?? '',
                // Pixels and version from one read: the replace names that version (If-Match).
                sourceUrl:   mediaAssetSourceUrl(
                    this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '',
                    asset.path,
                ),
                filename:    asset.originalFilename,
                mimeType:    asset.mimeType,
                path:        asset.path ?? null,
                dimensions:  asset.dimensions
                    ? { width: asset.dimensions.width, height: asset.dimensions.height }
                    : null,
            },
        };
        const dialogRef = this.dialog.open<CoolmsImageEditorHostResult, CoolmsImageEditorHostData>(
            CoolmsImageEditorHostComponent,
            { data, backdropClass: 'cdk-overlay-dark-backdrop', disableClose: true },
        );
        const result = await firstValueFrom(dialogRef.closed);
        if (!result || result.kind === 'cancelled') return;

        // Refresh the asset list so the new bytes / variants surface
        // once thumbnail regeneration completes server-side.
        this.resetAndLoad();
    }

    private openPermissions(asset: MediaAssetDto): void {
        this.dialog.open(MediaPermissionsComponent, {
            data: { asset, icon: this.getActionIcon('perms') },
        });
    }

    private openCollectionPermissions(path: string): void {
        this.dialog.open(CollectionPermissionsComponent, {
            data: { path, icon: this.getActionIcon('col-perms') },
        });
    }

    private openMoveDialog(asset: MediaAssetDto): void {
        this.dialog.open(MoveToDialogComponent, {
            data: {
                asset,
                currentDir: this.state.currentDir(),
                icon: this.getActionIcon('move', 'folder-symlink-fill'),
            },
        }).closed.pipe(
            filter(Boolean),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(() => this.resetAndLoad());
    }

    // -- Asset deletion ------------------------------------------------------

    private deleteAssets(assets: MediaAssetDto[]): void {
        if (!assets.length) return;
        this.confirmSvc.open(deleteQuestion(assets.map(a => a.originalFilename))).pipe(
            filter(Boolean),
            switchMap(() => forkJoin(
                assets.map(a => this.svc.delete(a.id).pipe(
                    map(() => null),
                    catchError((err: unknown) => of({ id: a.id, why: failureWords(err) })),
                )),
            )),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(answers => {
            // What was not deleted stays selected, and the person reads why.
            const left = answers.filter(answer => answer !== null);
            this.state.selectedIds.set(left.map(one => one.id));
            if (left.length > 0) {
                const title = assets.length === 1 ? assets[0].originalFilename : `${left.length} of ${assets.length} files not deleted`;
                this.toast.error(left[0].why, title || undefined);
            }
            const active = this.state.activeAsset()?.id;
            if (assets.some(a => a.id === active) && !left.some(one => one.id === active)) {
                this.state.activeAsset.set(null);
            }
            this.resetAndLoad();
        });
    }

    // -- Collections ---------------------------------------------------------

    private loadCollections(): void {
        // Load collections relative to the currently active space root.
        // currentDir always points at a path under the active space's
        // root, so deriving the root segment from it scopes the
        // listing to the right subtree (Personal / Shared / per-site).
        const root = this.deriveSpaceRoot(this.state.currentDir());
        this.svc.listCollections(root, 5).pipe(
            catchError(() => of([])),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(flat => {
            this.state.collections.set(this.buildTree(flat));
        });
    }

    /**
     * Best-effort derivation of the active space root from a
     * `currentDir` path. The wrapper {@link MediaSpaceAccordionComponent}
     * also owns this rebinding once it loads spaces from the API;
     * this fallback covers the brief window before the accordion's
     * spaces[] signal is populated.
     */
    private deriveSpaceRoot(currentDir: string): string {
        if (currentDir.startsWith('/home/')) {
            // /home/{uuid}/media/...
            const parts = currentDir.split('/').filter(Boolean);
            return parts.length >= 3 ? '/' + parts.slice(0, 3).join('/') : '/media';
        }
        if (currentDir.startsWith('/content/')) {
            // /content/{slug}/media/...
            const parts = currentDir.split('/').filter(Boolean);
            return parts.length >= 3 ? '/' + parts.slice(0, 3).join('/') : '/media';
        }
        return '/media';
    }

    /**
     * What happens in a collection while it is shown; `gone` when it is the collection itself that was deleted. Several
     * changes in a row are one, the last; the end of the collection is said at once, so that no later one hides it.
     */
    private changesIn(dir: string): Observable<{ dir: string; gone: boolean }> {
        return this.statFolderId(dir).pipe(
            switchMap(id => id === null ? EMPTY : this.liveEvents.watch(id).pipe(
                map(event => ({ dir, gone: event.type === 'node.deleted' && event.nodeId === id })),
                debounce(change => (change.gone ? of(true) : timer(300))),
            )),
        );
    }

    /** A deleted collection is left for its space, with a word: read again, it would only look empty. */
    private followChange({ dir, gone }: { dir: string; gone: boolean }): void {
        if (!gone) {
            this.resetAndLoad();
            return;
        }
        // Left already: the person deleted it here, or went elsewhere.
        if (this.state.currentDir() !== dir) return;
        this.toast.info('This collection was deleted', dir.split('/').at(-1));
        this.state.currentDir.set(this.deriveSpaceRoot(dir));
        this.loadCollections();
    }

    private buildTree(flat: { path: string; name: string; depth: number }[]): import('./media.types').CollectionNode[] {
        const root:   import('./media.types').CollectionNode[] = [];
        const byPath  = new Map<string, import('./media.types').CollectionNode>();
        for (const item of flat) {
            const node: import('./media.types').CollectionNode = { ...item, children: [] };
            byPath.set(item.path, node);
            const parentPath = item.path.split('/').slice(0, -1).join('/');
            const parent     = byPath.get(parentPath);
            if (parent) parent.children.push(node);
            else root.push(node);
        }
        return root;
    }

    /**
     * Resolve a collection path to its VFS Node id -- the
     * `vfs.parent.{id}` channel selector for live updates. Mirrors the
     * VFS File Explorer's folder stat (`GET /vfs/files?path=`). Returns
     * null on any error (missing path, permission denied, transport) so
     * the realtime layer degrades to silence; the REST grid fetch stays
     * authoritative.
     */
    private statFolderId(path: string): Observable<string | null> {
        const manifest = this.store.selectSnapshot(AppConfigState.manifest);
        const baseUrl  = manifest?.apiBase ?? '';
        if (!baseUrl || '' === path) {
            return of<string | null>(null);
        }
        const url = `${baseUrl}/vfs/files?path=${encodeURIComponent(path)}`;

        return this.http.get<{ id?: string }>(url, {
            headers: { Accept: 'application/ld+json' },
        }).pipe(
            map(node => (typeof node?.id === 'string' ? node.id : null)),
            catchError(() => of<string | null>(null)),
        );
    }

    // -- Pagination ----------------------------------------------------------

    private resetAndLoad(): void {
        this.loadId++;
        this.page.set(1);
        this.state.assets.set([]);
        this.state.totalItems.set(0);
        this.state.loading.set(false);
        // A quiet refresh in flight is dropped (its answer fails the loadId check): the reset loads now.
        this.refreshing = false;
        this.loadNextPage();
    }

    /**
     * Read every loaded row again in one request, replacing the list in place:
     * selection, the open Properties panel and the scroll position stay. Fresh
     * rows carry freshly signed display URLs. Skipped while a load runs (that
     * read signs anew) or the list is in error.
     */
    private refreshInPlace(): void {
        if (this.refreshing || this.state.loading() || this.state.listError() !== null) return;
        const loaded = this.state.assets().length;
        const limit  = this.limit();
        const pages  = Math.max(1, Math.ceil(loaded / limit));

        // Quiet: no loader, and the next page waits until the list is swapped.
        this.refreshing = true;
        const myLoadId = this.loadId;
        this.svc.list({
            search:   this.search(),
            mimeType: this.mimeFilter(),
            page:     1,
            limit:    pages * limit,
            dir:      this.state.currentDir(),
        }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: r => {
                this.refreshing = false;
                if (myLoadId !== this.loadId) return;
                // Whole pages only while more rows exist past them: a server that caps the page size answers fewer
                // rows than asked, and the next scroll then asks for the page right after, never skipping or
                // repeating a row (a new page is appended as it comes).
                const got = r.member.length;
                const partial = got % limit !== 0 && r.totalItems > got;
                const kept = partial ? r.member.slice(0, Math.floor(got / limit) * limit) : r.member;
                this.state.assets.set(kept);
                this.state.totalItems.set(r.totalItems);
                this.page.set(Math.max(1, Math.ceil(kept.length / limit)));
                this.displayUrls.markFetched();
            },
            error: () => {
                // Leave the list as it was; the next check or image error tries again.
                this.refreshing = false;
            },
        });
    }

    private loadNextPage(): void {
        if (this.state.loading() || this.refreshing) return;
        if (this.page() > 1 && !this.state.hasMore()) return;

        this.state.loading.set(true);
        const myLoadId = this.loadId;
        const isReset  = this.page() === 1;

        this.svc.list({
            search:   this.search(),
            mimeType: this.mimeFilter(),
            page:     this.page(),
            limit:    this.limit(),
            dir:      this.state.currentDir(),
        }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: r => {
                if (myLoadId !== this.loadId) return;
                const merged = isReset ? r.member : [...this.state.assets(), ...r.member];
                this.state.assets.set(merged);
                // Clamp totalItems when a non-initial page returns zero
                // items: without it, `hasMore` stays `true` forever, the
                // scroll-sentinel re-triggers `loadNextPageRequested$` on
                // every CD cycle, and the page hammers `/api/v1/media` with
                // empty-page requests until the tab is closed (the 1198-
                // request storm reported on Media Library page loads).
                // Past-the-end pages don't change the assets length, so
                // pinning totalItems to that length flips `hasMore` off.
                const isPastEnd = !isReset && r.member.length === 0;
                this.state.totalItems.set(isPastEnd ? merged.length : r.totalItems);
                this.state.listError.set(null);
                this.state.loading.set(false);
                if (isReset) this.displayUrls.markFetched();
            },
            error: (err: unknown) => {
                if (myLoadId !== this.loadId) return;
                this.state.listError.set({
                    kind:    isElevationRefusal(err) ? 'elevation'
                           : (err as { status?: number })?.status === 403 ? 'denied' : 'error',
                    message: this.errors.humanize(err),
                });
                this.state.loading.set(false);
            },
        });
    }

    // -- Keyboard shortcuts --------------------------------------------------

    /** Bound through the keyboard scope (the constructor); true when it acted on the key. */
    onKeydown(event: KeyboardEvent): boolean {
        // A dialog that this key has just closed took it: Escape on the question about unsaved words must not ask it again.
        if (event.defaultPrevented) return false;
        if (event.key === 'Delete' && this.state.selectedIds().length > 0) {
            this.deleteAssets(this.selectedAssets());
            return true;
        }
        if (event.key === 'Escape') {
            // Clears the selection, which closes the file's panel, and lets the key go on: ESC still closes whatever
            // else it closes.
            this.state.selectedIds.set([]);
            return false;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === 'a') {
            this.state.selectedIds.set(this.state.assets().map(a => a.id));
            return true;
        }
        return false;
    }

    // -- Input handlers ------------------------------------------------------

    onSearchChange(value: string): void     { this.searchSubject.next(value); }
    onMimeFilterChange(value: string): void { this.mimeFilter.set(value); }

    // -- Helpers -------------------------------------------------------------

    private getActionIcon(actionId: string, fallback = 'key'): string {
        const node = this.state.toolbarNodes().find(n => n.meta['action'] === actionId);
        return node ? String(node.meta['icon'] ?? fallback) : fallback;
    }


}
