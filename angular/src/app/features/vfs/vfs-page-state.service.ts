import { DestroyRef, computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Subject } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngxs/store';
import { AppConfigState, AuthState, ElevationService, ErrorHandlerService, NaviGraphNode } from '@coolms/core-angular';
import { listedFor } from './vfs-hidden';
import { VfsHomeLabelService } from './vfs-home-label.service';
import { isPageLinkInvalid } from './page-link-invalid';
import { UploadItem, VfsDirectoryPage, VfsNodeDto, VfsViewMode } from '@coolms/ui-angular';

/**
 * Scoped shared state for the VFS File Manager page.
 *
 * Provided in VfsManagerComponent's `providers` array so every slot component
 * loaded under the page's DI tree (VfsTree, VfsGrid, VfsFileDetail) can inject
 * it without any prop-drilling.
 *
 * Replaces VfsManagerState (NGXS) -- all directory loading, selection, view mode,
 * and upload tracking now live here as plain Angular signals.
 */
@Injectable()
export class VfsPageStateService {
    private readonly http       = inject(HttpClient);
    private readonly store      = inject(Store);
    private readonly errors     = inject(ErrorHandlerService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly homeLabels = inject(VfsHomeLabelService);
    private readonly elevation  = inject(ElevationService);

    constructor() {
        // The listing's rule: every entry's read/write/execute flags are the
        // server's reading of the elevation state AT FETCH TIME. A grant, a
        // drop (this tab, another tab, the beacon, the tripwire) or the
        // expiry read at `expiresAt` changes what the server would now say,
        // so the listing is fetched again -- a `write: true` must not outlive
        // the state that produced it. The service emits only on a real
        // change, never on a same-state refresh.
        this.elevation.changes$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reload());
    }

    // -- Navigation & directory state ------------------------------------------

    readonly currentPath   = signal<string>('/');
    readonly nodes         = signal<VfsNodeDto[]>([]);

    /** Whether this person sees hidden nodes: an administrator does; for anyone else the listing leaves them out. */
    showsHidden(): boolean {
        return (this.store.selectSnapshot(AuthState.currentUser)?.roles ?? []).includes('ROLE_ADMIN');
    }
    readonly loading       = signal<boolean>(false);
    readonly error         = signal<string | null>(null);
    /** Whether the person may write in the open folder, as the server reads it with the listing; null until known. */
    readonly currentFolderWritable = signal<boolean | null>(null);
    /** The open folder's own node, read with its first page: its `capabilities` are the subject of the folder's buttons. */
    readonly currentFolderNode = signal<VfsNodeDto | null>(null);
    /** The file kinds the server says can be created in the open folder (its listing's `creatable`); none when absent. */
    readonly currentCreatable = signal<readonly string[]>([]);
    /** The folder whose kinds currentCreatable holds: another folder's first page clears them until it answers. */
    private creatableFor: string | null = null;

    // -- Pagination ------------------------------------------------------------

    /** Whether there are more items beyond the currently loaded set. */
    readonly hasMore    = signal<boolean>(false);
    /** The whole directory's counts, as the server gives them with each page; null when it gives none. */
    readonly totals     = signal<{ directories: number; files: number } | null>(null);
    /** Opaque cursor token for the next page; null when there is no next page. */
    readonly nextCursor = signal<string | null>(null);

    // -- Selection & view ------------------------------------------------------

    readonly selectedNodes = signal<VfsNodeDto[]>([]);
    readonly viewMode      = signal<VfsViewMode>('grid');
    readonly showHidden    = signal<boolean>(false);

    /** Active node shown in the right detail panel (replaces DrawerService). */
    readonly activeItem    = signal<VfsNodeDto | null>(null);

    /**
     * Right-panel decoupling: panel visibility is now an explicit
     * signal rather than implicit on selection. Open via the
     * Properties action (toolbar or context menu), close via the
     * panel's Close X / ESC. Mirrors Document Library's
     * `propertiesPanelOpen` pattern post- hotfix #3.
     */
    readonly panelOpen     = signal<boolean>(false);

    /**
     * NaviGraph node whose meta drives the right-panel header. Reads
     * the `VfsProperties` action node from `vfsToolbarNodes` so the
     * panel's icon + title come from the same source of truth that
     * builds the toolbar / context menu buttons.
     */
    readonly panelNode = computed<NaviGraphNode | null>(() => {
        if (!this.panelOpen()) return null;
        return this.vfsToolbarNodes().find((n) => n.meta?.['action'] === 'VfsProperties') ?? null;
    });

    // -- Upload tracking -------------------------------------------------------

    readonly uploads       = signal<UploadItem[]>([]);

    /**
     * NaviGraph nodes for `navi.toolbar.vfs`, set once by VfsManagerComponent
     * on init. Consumed by both the toolbar and the canonical context menu so
     * the tree fetch happens once per page mount.
     */
    readonly vfsToolbarNodes = signal<readonly NaviGraphNode[]>([]);

    /**
     * Incremented after a reload() lands -- a change in the files (create, delete, rename, upload, paste) or an
     * elevation change -- never after a plain navigation or a next page. VfsTreeComponent subscribes (skip initial 0)
     * to start its folders over.
     */
    readonly reloadTrigger = signal(0);
    /** Set by reload(): the next first page that lands tells the tree to start over. */
    private treeStartsOver = false;

    // -- Action subjects --------------------------------------------------------

    /** Toolbar or drop-zone triggers a file-input click. */
    readonly uploadRequested$ = new Subject<void>();

    /** Files dropped on the grid drop-zone. */
    readonly filesDropped$    = new Subject<File[]>();

    // -- Navigation ------------------------------------------------------------

    navigateTo(path: string): void {
        this.currentPath.set(path);
        this.selectedNodes.set([]);
        this.loadDirectory(path);
    }

    /**
     * Open `directory` and select the child called `name` once the
     * listing lands.
     *
     * `?path=` is a DIRECTORY contract: the list endpoint answers
     * "'.../x.docx' is not a directory" when handed a file, so a deep link
     * that knows a FILE -- a notification announcing a generated document
     * -- passes the folder in `path` and the file name in
     * `select`. Selection has to wait for the HTTP response because the
     * node objects only exist once the page is loaded.
     */
    revealInDirectory(directory: string, name: string): void {
        // AFTER navigateTo: loadDirectory clears any pending reveal, so a
        // stale name can never select something in a folder the user
        // navigates to later.
        this.navigateTo(directory);
        this.pendingReveal = name;
    }

    /** Re-load the current directory (call after create/delete/rename/upload). */
    reload(): void {
        this.treeStartsOver = true;
        this.loadDirectory(this.currentPath());
    }

    /**
     * Append the next page of items to the current node list.
     * No-op when already loading, no cursor is available, or there is no next page.
     */
    loadMore(): void {
        const cursor = this.nextCursor();
        if (!cursor || !this.hasMore() || this.loading()) return;
        this.loadPage(this.currentPath(), cursor);
    }

    private loadDirectory(path: string): void {
        // Reset pagination state on every new directory navigation
        this.restarted = false;
        this.hasMore.set(false);
        this.nextCursor.set(null);
        this.totals.set(null);
        this.pendingReveal = null;
        this.loadPage(path);
    }

    /**
     * File name a deep link asked us to select, pending the listing that
     * will contain it. Not a signal: nothing renders it, and it must not
     * participate in change detection.
     */
    private pendingReveal: string | null = null;

    /**
     * Select the pending deep-link target if this page carried it.
     *
     * Directories page at 100 entries, so the target may legitimately be
     * on a later page -- keep waiting while more can arrive, and drop the
     * request once the listing is exhausted rather than letting a name
     * that was never here linger.
     */
    private consumePendingReveal(page: readonly VfsNodeDto[]): void {
        if (this.pendingReveal === null) return;

        const match = page.find(n => n.name === this.pendingReveal);
        if (match) {
            this.pendingReveal = null;
            this.selectedNodes.set([match]);
            return;
        }
        if (!this.hasMore()) this.pendingReveal = null;
    }

    /**
     * A restart was made in this folder and no next page has been read since: a second one is the error, never a loop.
     * Cleared by a next page read and by another folder.
     */
    private restarted = false;

    /** The open folder's own write permission, read with its first page; unknown (null) when it cannot be read. */
    private readFolderWritable(baseUrl: string, path: string): void {
        this.currentFolderWritable.set(null);
        this.currentFolderNode.set(null);
        this.http.get<VfsNodeDto>(`${baseUrl}/vfs/files?path=${encodeURIComponent(path)}`, {
            headers: { Accept: 'application/ld+json' },
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: (folder) => {
                if (this.currentPath() === path) {
                    this.currentFolderWritable.set(folder?.permissions?.write === true);
                    this.currentFolderNode.set(folder ?? null);
                }
            },
            error: () => undefined,
        });
    }

    private loadPage(path: string, cursor?: string, restart = false): void {
        const manifest = this.store.selectSnapshot(AppConfigState.manifest);
        const baseUrl  = manifest?.apiBase ?? '';

        // Guard: skip when manifest hasn't been loaded yet (auth failure on bootstrap).
        if (!baseUrl) {
            this.loading.set(false);
            this.error.set(null);
            return;
        }

        this.loading.set(true);
        this.error.set(null);
        if (!cursor) this.readFolderWritable(baseUrl, path);
        // Another folder: its kinds are unknown until its first page answers, and stay none if it fails.
        if (!cursor && path !== this.creatableFor) {
            this.currentCreatable.set([]);
            this.creatableFor = path;
        }

        const showHidden = this.showHidden();
        let url = `${baseUrl}/vfs/directories/list?path=${encodeURIComponent(path)}&showHidden=${showHidden}&limit=100`;
        if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;

        this.http.get<VfsDirectoryPage>(url, {
            headers: { Accept: 'application/ld+json' },
        }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: r => {
                const raw   = Array.isArray(r.member) ? r.member : [];
                // The folder's creatable kinds come with its first page; an answer without them offers none.
                if (!cursor) {
                    const creatable = (r as { creatable?: unknown }).creatable;
                    this.currentCreatable.set(Array.isArray(creatable) ? creatable.filter((k): k is string => typeof k === 'string') : []);
                }
                // The server orders the whole listing (folders first, then by name) before it pages it: a page is
                // appended as it comes, never sorted here, or a later page's folders would follow an earlier one's files.
                // A hidden node (a module's service folder) is listed to an administrator only, marked as hidden.
                const sorted = listedFor(raw, this.showsHidden());
                const totals = (r as { totals?: { directories?: unknown; files?: unknown } }).totals;
                this.totals.set(totals && typeof totals.directories === 'number' && typeof totals.files === 'number'
                    ? { directories: totals.directories, files: totals.files } : null);

                if (cursor) {
                    // Append new page at the end, preserving sort within the new items
                    this.restarted = false;
                    this.nodes.update(prev => [...prev, ...sorted]);
                } else {
                    this.nodes.set(sorted);
                    // A restart keeps the selection by id: what was picked on a later page is still picked.
                    if (!restart) this.refreshSelection(sorted);
                }

                this.hasMore.set(r.hasMore ?? false);
                this.nextCursor.set(r.nextCursor ?? null);
                this.homeLabels.register(sorted);
                this.consumePendingReveal(sorted);
                this.loading.set(false);
                if (this.treeStartsOver && !cursor) {
                    this.treeStartsOver = false;
                    this.reloadTrigger.update(v => v + 1);
                }
            },
            error: err => {
                // A next page whose link is no longer valid: the folder from its first page, once.
                if (cursor && !this.restarted && isPageLinkInvalid(err)) {
                    this.restarted = true;
                    this.loading.set(false);
                    this.loadPage(path, undefined, true);
                    return;
                }
                this.error.set(this.errors.humanize(err));
                this.loading.set(false);
            },
        });
    }

    // -- Selection -------------------------------------------------------------

    selectNode(node: VfsNodeDto): void {
        this.selectedNodes.set([node]);
    }

    setSelection(nodes: VfsNodeDto[]): void {
        this.selectedNodes.set(nodes);
    }

    clearSelection(): void {
        this.selectedNodes.set([]);
    }

    /**
     * After the listing is read again, the selection takes the node objects it now holds, by id, and drops the
     * nodes it no longer lists. The bar and the menus read the selection's own objects -- their `capabilities`
     * and `permissions` -- so an object from before the read would keep answering for the session as it was:
     * after an elevation ended, a still-selected node's Delete stayed unlocked until it was clicked again.
     */
    private refreshSelection(listed: readonly VfsNodeDto[]): void {
        const selected = this.selectedNodes();
        if (0 === selected.length) {
            return;
        }
        const byId = new Map(listed.map(n => [n.id, n] as const));
        this.selectedNodes.set(
            selected.map(n => byId.get(n.id)).filter((n): n is VfsNodeDto => undefined !== n),
        );
    }

    // -- View mode -------------------------------------------------------------

    setViewMode(mode: VfsViewMode): void {
        this.viewMode.set(mode);
    }

    toggleShowHidden(): void {
        this.showHidden.update(v => !v);
        this.loadDirectory(this.currentPath());
    }

    // -- Upload tracking -------------------------------------------------------

    startUpload(item: UploadItem): void {
        this.uploads.update(arr => [...arr, item]);
    }

    updateUpload(id: string, progress: number, status: UploadItem['status'], error?: string): void {
        this.uploads.update(arr =>
            arr.map(u => u.id === id ? { ...u, progress, status, error } : u),
        );
    }

    clearUploads(): void {
        this.uploads.set([]);
    }
}
