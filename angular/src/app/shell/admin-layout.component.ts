import { Component, computed, DestroyRef, HostListener, inject, Injector, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgClass, NgComponentOutlet } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, tap } from 'rxjs';
import { Store } from '@ngxs/store';
import { AppConfigState, ConsoleActivation, ElevationEndingBarComponent, ConsolePanelHost, ElevationService, NaviGraphService, NaviGraphNode, UserPreferencesService, ThemeService, SidebarStateService } from '@coolms/core-angular';
import {
    bindKeys,
    BottomDrawerService,
    ContextMenuComponent,
    ContextMenuService,
    PAGE_CLOSURE,
    RELOAD_PAGE,
    DrawerService,
    ElevationRequiredComponent,
    ToastOutletComponent,
} from '@coolms/ui-angular';
import { AdminTopbarComponent } from './admin-topbar.component';
import { InstallationBannerComponent } from './installation-banner.component';
import { SidebarNavItemComponent } from './sidebar-nav-item.component';
import { navFollowsElevation } from './nav-follows-elevation';
import { togglePanelByRule } from './open-panel';
import { panelAccessIn } from './nav-offers';
import { afterElevation } from './after-elevation';
import { lockedPageHint, PageLock, routeOfNavItem } from './locked-page';
import { PageReload } from './page-reload';
import { ShellPageClosure } from './shell-page-closure';

/**
 * Root admin shell -- three-zone layout: topbar / sidebar / main / right drawer.
 * Terminal panel slides in from the bottom on demand (Ctrl+` or >_ button).
 *
 * Sidebar navigation is fully driven by the navi.admin NaviGraph tree.
 * Drawer content is controlled by DrawerService -- any component can open it.
 *
 * NOTE: Intentionally uses Default CD (no OnPush).
 * Routed child components use store.select().subscribe() with plain property
 * assignment -- they rely on zone-triggered top-down CD traversal. An OnPush
 * shell would block that traversal when not dirty, freezing the main area.
 */
@Component({
    selector: 'coolms-admin-layout',
    standalone: true,
    // A page that shows a refusal for want of elevation loads again after the grant: made anew, not reloaded.
    providers: [
        PageReload,
        ShellPageClosure,
        { provide: PAGE_CLOSURE, useExisting: ShellPageClosure },
        { provide: RELOAD_PAGE, useFactory: () => { const pages = inject(PageReload); return () => pages.reload(); } },
    ],
    imports: [
        RouterOutlet, NgClass, NgComponentOutlet, AdminTopbarComponent, ToastOutletComponent, ContextMenuComponent,
        SidebarNavItemComponent, ElevationRequiredComponent, InstallationBannerComponent, ElevationEndingBarComponent,
    ],
    styles: [`
        /* The shell takes the height the document leaves it; only its panes scroll (styles.scss, body). */
        :host { display: contents; }
        .coolms-admin-shell {
            display: flex;
            flex-direction: column;
            flex: 1 1 auto;
            min-height: 0;
            overflow: hidden;
        }
        .coolms-topbar {
            height: 56px;
            flex-shrink: 0;
            background: var(--cms-sidebar-bg);
            /*
             *  The bar painted its background dark and never said what
             * colour text is, so it inherited --cms-text -- near-black -- from
             * body. 21 children overrode it to white and 19 inherited the
             * near-black; the site selector uses color: inherit and came out
             * at ~1.1:1. The bar is always dark in both themes, so its ink is
             * the sidebar's, not the page's.
             */
            color: var(--cms-sidebar-text);
            border-bottom: 1px solid rgba(255,255,255,.08);
            z-index: 100;
        }
        .coolms-body {
            display: flex;
            flex: 1;
            min-height: 0;
            overflow: hidden;
        }
        /* Collapse the body area so the terminal panel can fill everything. */
        .coolms-body.terminal-maximized {
            flex: 0;
            min-height: 0;
            overflow: hidden;
        }
        .coolms-sidebar {
            width: 240px;
            flex-shrink: 0;
            background: var(--cms-sidebar-bg);
            overflow-y: auto;
            overflow-x: hidden;
            display: flex;
            flex-direction: column;
            box-shadow: 2px 0 8px rgba(0,0,0,.25);
            transition: width 180ms ease;
        }
        /* Hide the scrollbar on the sidebar (both the outer container
           and the inner __nav, whichever ends up being the scroll
           ancestor at runtime) while keeping wheel / touch scroll
           working. Looks cluttered against the dark sidebar background
           and the user can still scroll naturally. */
        .coolms-sidebar,
        .coolms-sidebar__nav {
            scrollbar-width: none;       /* Firefox */
            -ms-overflow-style: none;    /* IE / legacy Edge */
        }
        .coolms-sidebar::-webkit-scrollbar,
        .coolms-sidebar__nav::-webkit-scrollbar {
            display: none;               /* Chrome / Safari / modern Edge */
        }
        /* Collapsed: icon-only rail. Width fits a 16px icon + 20px
           horizontal padding on each side comfortably. Labels and
           section captions hide; the active-item left bar stays visible
           via the existing :is(.cms-nav-item.active) box-shadow rule. */
        /*
         * On a phone the sidebar opens over the page, which keeps the width beside the rail. Under the top bar's 100,
         * so what the top bar opens is not left behind them.
         */
        @media (max-width: 768px) {
            .coolms-body { position: relative; }
        }
        .coolms-sidebar--over {
            position: absolute;
            top: 0;
            bottom: 0;
            left: 0;
            z-index: 99;
        }
        .coolms-sidebar--over ~ .coolms-main { margin-left: 56px; }
        .coolms-sidebar__backdrop {
            position: absolute;
            inset: 0;
            z-index: 98;
            background: rgba(0, 0, 0, .4);
        }
        .coolms-sidebar--collapsed {
            width: 56px;
        }
        .coolms-sidebar--collapsed .cms-nav-item__label,
        .coolms-sidebar--collapsed .cms-nav-separator-label {
            display: none;
        }
        /* Centre the icon when there's no label next to it. */
        .coolms-sidebar--collapsed .cms-nav-item {
            justify-content: center;
            padding-left: 0;
            padding-right: 0;
        }
        /* Separator becomes a slim divider line when collapsed; no
           label text to anchor it. */
        .coolms-sidebar--collapsed .cms-nav-separator {
            padding: 8px 12px;
        }
        .coolms-sidebar--collapsed .cms-nav-separator::after {
            content: '';
            display: block;
            height: 1px;
            background: rgba(255,255,255,.08);
            width: 100%;
        }
        /* Collapse-toggle button inside each section header. The
           caption text stays styled by the existing
           .cms-nav-separator-label rule in styles.scss; this rule
           handles the wrapping button + the chevron alignment. */
        .cms-nav-separator__toggle {
            display: flex;
            align-items: center;
            justify-content: space-between;
            width: 100%;
            padding: 0;
            border: 0;
            background: transparent;
            cursor: pointer;
            color: inherit;
            text-align: left;
        }
        .cms-nav-separator__toggle:hover .cms-nav-separator-label,
        .cms-nav-separator__toggle:hover .cms-nav-separator__chevron {
            color: var(--cms-sidebar-text);
        }
        .cms-nav-separator__chevron {
            font-size: .65rem;
            color: var(--cms-sidebar-text-muted);
            transition: color 120ms ease;
        }
        /* Hide the chevron entirely when the sidebar is in icon-only
           mode -- the caption is hidden by the existing rule, so the
           chevron alone would look orphaned. */
        .coolms-sidebar--collapsed .cms-nav-separator__chevron {
            display: none;
        }
        /* And the button stops being interactive when there's nothing
           visible to interact with. */
        .coolms-sidebar--collapsed .cms-nav-separator__toggle {
            pointer-events: none;
        }

        /* The toggle button pins to the bottom of the sidebar via
           margin-top: auto on its container. Sits flush with the
           bottom edge and aligns its chevron to the right-hand side so
           when collapsed it visually points "the way to expand". */
        .coolms-sidebar__nav {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            overflow-x: hidden;
            /* Bootstrap's .nav class defaults to "flex-wrap: wrap",
               so when the sidebar's vertical space shrinks (e.g. the
               bottom terminal opens), items that don't fit wrap into
               a second column instead of overflowing into a scroll.
               Force single-column so overflow-y handles it. */
            flex-wrap: nowrap;
        }
        .coolms-sidebar__toggle {
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: flex-end;
            padding: 8px 16px;
            border: 0;
            background: transparent;
            color: var(--cms-sidebar-text-muted);
            border-top: 1px solid rgba(255,255,255,.06);
            cursor: pointer;
            font-size: 1rem;
            transition: color 120ms ease, background 120ms ease;
        }
        .coolms-sidebar__toggle:hover {
            color: var(--cms-text-inverse);
            background: var(--cms-sidebar-hover);
        }
        .coolms-sidebar--collapsed .coolms-sidebar__toggle {
            justify-content: center;
            padding-left: 0;
            padding-right: 0;
        }
        .coolms-main__elevation-ended {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            padding: 0.5rem 1rem;
            background: var(--cms-warning-light);
            color: var(--cms-warning-text);
            border-bottom: 1px solid var(--cms-warning-subtle-border);
        }
        .coolms-main__elevation-ended span { flex: 1; }
        /* The outlet renders nothing itself; as a flex item it would add a second gap before the page. */
        .coolms-main > router-outlet { display: none; }
        .coolms-main__reload-notice {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            padding: 0.375rem 1rem;
            color: var(--cms-text-muted);
            border-bottom: 1px solid var(--cms-border);
        }
        .coolms-main__reload-notice span { flex: 1; }
        .coolms-main {
            flex: 1;
            min-height: 0;
            display: flex;
            flex-direction: column;
            /* The space between a notice above the page and the page itself, in the layout rather than on the
               notice, so every notice above every page header gets it. */
            gap: var(--cms-space-3);
            /* AUTO, not hidden. Pages that manage their own inner
               scroller — the explorers, the editors — bound themselves to this
               box and never overflow it, so they see no change: auto only
               produces a scrollbar when there is something to scroll. A page
               that is simply LONG had nowhere to go: the UI Kit measured
               4,168px of content inside an 804px box, clipped with no way to
               reach the rest.
               The horizontal axis stays hidden so a stray wide child still
               cannot shove the whole shell sideways. */
            overflow-y: auto;
            overflow-x: hidden;
            padding: var(--cms-content-padding, 20px);
            background: var(--cms-bg);
        }
        .coolms-drawer {
            width: 0;
            flex-shrink: 0;
            overflow: hidden;
            transition: width 200ms ease;
            background: var(--cms-surface);
            border-left: 1px solid var(--cms-border);
        }
        .coolms-drawer.open {
            width: 320px;
        }

        .coolms-bottom-drawer {
            flex-shrink: 0;
            background: var(--cms-surface);
            border-top: 1px solid var(--cms-border);
            display: flex;
            flex-direction: column;
            overflow: hidden;
            transition: height 200ms ease;
        }

        .bd-resize-handle {
            height: 5px;
            flex-shrink: 0;
            cursor: ns-resize;
            background: transparent;
        }
        .bd-resize-handle:hover { background: var(--cms-info); opacity: .5; }

        .bd-header {
            display: flex;
            align-items: center;
            padding: 4px 12px;
            border-bottom: 1px solid var(--cms-border-light);
            background: var(--cms-bg);
            flex-shrink: 0;
            gap: 8px;
        }

        .bd-title {
            flex: 1;
            font-size: .78rem;
            font-weight: 600;
            color: var(--cms-text-muted);
            text-transform: uppercase;
            letter-spacing: .04em;
        }

        .bd-close {
            width: 22px; height: 22px;
            border: none; background: transparent;
            color: var(--cms-text-muted); cursor: pointer;
            border-radius: var(--cms-radius-sm, 4px);
            display: flex; align-items: center; justify-content: center;
            font-size: .75rem; padding: 0;
            transition: background .1s, color .1s;
        }
        .bd-close:hover { background: var(--cms-border-light); color: var(--cms-text); }

        .bd-body {
            flex: 1;
            min-height: 0;
            overflow: hidden;
        }
    `],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `
        <div class="coolms-admin-shell">

            <header class="coolms-topbar">
                <app-admin-topbar (panelToggle)="requestPanel($event)" />
            </header>

            <!-- The last minute of an elevation, with Extend: one bar for every page and window. -->
            <cms-elevation-ending-bar />
            <app-installation-banner />

            <!-- Body: sidebar + main — collapses when terminal is maximized -->
            <div class="coolms-body" [class.terminal-maximized]="panelMaximized().size > 0">

                <!-- Sidebar -->
                @if (phone() && phoneNavOpen()) {
                    <div class="coolms-sidebar__backdrop" (click)="phoneNavOpen.set(false)"></div>
                }
                <nav class="coolms-sidebar"
                     [class.coolms-sidebar--collapsed]="railed()"
                     [class.coolms-sidebar--over]="phone() && phoneNavOpen()">
                    <ul class="coolms-sidebar__nav nav flex-column gap-1 px-2 py-3">
                        @for (section of sections(); track section.id) {
                            @if (section.caption) {
                                <li class="cms-nav-separator">
                                    <button type="button"
                                            class="cms-nav-separator__toggle"
                                            [attr.title]="railed() ? section.caption : null"
                                            (click)="sidebarState.toggleSection(section.id)">
                                        <span class="cms-nav-separator-label">{{ section.caption }}</span>
                                        <i class="bi cms-nav-separator__chevron"
                                           [ngClass]="sidebarState.isSectionCollapsed(section.id) ? 'bi-chevron-right' : 'bi-chevron-down'"></i>
                                    </button>
                                </li>
                            }
                            @if (showSectionItems(section.id)) {
                                @for (node of section.items; track node.id) {
                                    <cms-sidebar-nav-item
                                        [node]="node"
                                        [depth]="0"
                                        [collapsed]="railed()"
                                        [activeOverride]="activeNavOverride()"
                                        (specialClick)="handleSpecialNav($event)" />
                                }
                            }
                        }
                    </ul>
                    <!-- Collapse toggle pinned to the bottom of the
                         sidebar via margin-top: auto in the rule above.
                         The chevron rotates to indicate the action that
                         the next click will perform. -->
                    <button type="button"
                            class="coolms-sidebar__toggle"
                            [title]="railed() ? 'Expand sidebar' : 'Collapse sidebar'"
                            (click)="toggleSidebar()">
                        <i class="bi"
                           [ngClass]="railed() ? 'bi-chevron-double-right' : 'bi-chevron-double-left'"></i>
                    </button>
                </nav>

                <!-- Main content -->
                <main class="coolms-main">
                    <!-- A page whose menu item is locked for this session: the Elevate state in its place when it
                         was entered locked (a reload ends an elevation, so a reload, a bookmark or the back button
                         lands here), a notice above it when its elevation ended while it was open. -->
                    <!-- ONE outlet for the page and the notice: the notice coming or going never remounts the page. -->
                    @if (pageAccess() === 'gate') {
                        <cms-elevation-required data-test="page-elevation-required"
                            [title]="pageLock()!.title + ': needs an elevated session'"
                            [hint]="lockHint(pageLock()!)" />
                    } @else {
                        <!-- Only while the page's content stays visible: a page closed in place offers its own Elevate. -->
                        @if (pageAccess() === 'banner' && !pageClosure.closed()) {
                            <div class="coolms-main__elevation-ended" role="status" data-test="page-elevation-ended">
                                <i class="bi bi-shield-lock" aria-hidden="true"></i>
                                <span>Your elevated session has ended. Elevate again to continue.</span>
                                <button type="button" class="cms-btn cms-btn-primary cms-btn-sm" data-test="elevate"
                                        (click)="elevateForPage()">Elevate</button>
                            </div>
                        }
                        @if (pageReload.grantNotice()) {
                            <div class="coolms-main__reload-notice" role="status" data-test="reload-after-grant">
                                <span>Reload to see everything you can now access.</span>
                                <button type="button" class="cms-btn cms-btn-secondary cms-btn-sm" data-test="reload-page"
                                        (click)="pageReload.reloadFromNotice()">Reload</button>
                            </div>
                        }
                        @for (generation of [pageReload.generation()]; track generation) {
                            <router-outlet (activate)="pageReload.shown($event)" />
                        }
                    }
                </main>

                <!-- Right drawer -->
                <aside class="coolms-drawer" [class.open]="drawerService.isOpen()">
                    @if (drawerService.component()) {
                        <div class="d-flex flex-column h-100">
                            <div class="d-flex align-items-center justify-content-between p-3 border-bottom">
                                <span class="fw-semibold small text-muted">{{ drawerService.title() || 'Panel' }}</span>
                                <button class="btn-close btn-sm"
                                        (click)="drawerService.close()"></button>
                            </div>
                            <div class="flex-grow-1 overflow-y-auto p-3">
                                <ng-container *ngComponentOutlet="drawerService.component();
                                    inputs: drawerService.inputs()" />
                            </div>
                        </div>
                    }
                </aside>
            </div>

            <!-- The modules' dock panels, from their console entries (console@1):
                 a panel self-manages its height via host bindings and talks
                 back through ConsolePanelHost, provided per panel below. -->
            @for (panel of console.panels(); track panel.id) {
                @if (panelOpen().has(panel.id)) {
                    <ng-container *ngComponentOutlet="panel.component; injector: panelInjector(panel.id)" />
                }
            }

            <!-- Bottom drawer — resizable editor panel -->
            @if (bottomDrawer.isOpen() && bottomDrawer.component()) {
                <div class="coolms-bottom-drawer" [style.height.px]="bottomDrawer.height()">
                    <div class="bd-resize-handle" (mousedown)="onBdResizeStart($event)"></div>
                    <div class="bd-header">
                        <span class="bd-title">Editor</span>
                        <button class="bd-close" (click)="bottomDrawer.close()" title="Close">
                            <i class="bi bi-x-lg"></i>
                        </button>
                    </div>
                    <div class="bd-body">
                        <ng-container *ngComponentOutlet="bottomDrawer.component();
                            inputs: bottomDrawer.inputs()" />
                    </div>
                </div>
            }

        </div>

        <!-- Global toast notifications — rendered outside the body flex so they always float above -->
        <app-toast-outlet />

        <!-- Global context menu — rendered last so it always floats above toast and drawers -->
        <coolms-context-menu />


        <!-- The modules' overlays, from their console entries (console@1):
             mounted once, above every route, only for the modules the
             manifest says are installed. The tag above is a module not yet
             moved; it leaves as it moves. -->
        @for (overlay of console.overlays(); track overlay.id) {
            <ng-container *ngComponentOutlet="overlay.component" />
        }
    `,
})
export class AdminLayoutComponent implements OnInit {
    /** The modules' console contributions, filtered by what the manifest says is installed. */
    protected readonly console = inject(ConsoleActivation);
    /** The panel keys belong to the page: none toggles a panel beneath an open dialog. In text fields too, as before. */
    private readonly unbindKeys = bindKeys(event => this.onKeydown(event), { inControls: true });
    readonly naviGraph     = inject(NaviGraphService);
    readonly drawerService = inject(DrawerService);
    readonly bottomDrawer  = inject(BottomDrawerService);
    readonly sidebarState  = inject(SidebarStateService);
    /** A phone's width has room for a rail only. Asked of the browser, since it moves when a phone turns. */
    private readonly phoneWidth = window.matchMedia('(max-width: 768px)');
    readonly phone = signal(this.phoneWidth.matches);
    /** The sidebar opened over the page on a phone. Not the person's saved choice, which is for wider screens. */
    readonly phoneNavOpen = signal(false);
    /** Whether the sidebar is drawn as icons only. */
    readonly railed = computed(() => (this.phone() ? !this.phoneNavOpen() : this.sidebarState.collapsed()));
    private readonly store      = inject(Store);
    private readonly router     = inject(Router);
    private readonly prefs      = inject(UserPreferencesService);
    private readonly theme      = inject(ThemeService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly ctxMenuSvc = inject(ContextMenuService);
    private readonly elevation  = inject(ElevationService);
    protected readonly pageReload = inject(PageReload);
    protected readonly pageClosure = inject(ShellPageClosure);

    /** Which console panels are open, and which of them asked for the whole body. */
    readonly panelOpen      = signal<ReadonlySet<string>>(new Set());
    readonly panelMaximized = signal<ReadonlySet<string>>(new Set());
    private readonly panelInjectors = new Map<string, Injector>();
    private readonly injector = inject(Injector);

    private bdResizing = false;
    private bdStartY   = 0;
    private bdStartH   = 0;
    /**
     * When a child route declares `data.activeNav = '/some/path'`, that path
     * is stored here so the sidebar can highlight the correct item even when
     * the current URL doesn't match directly.
     */
    activeNavOverride = signal<string | null>(null);

    /** Whether the page in the main area is locked for this session, and how it is shown if so. */
    private readonly pageLockState = new PageLock(() => this.naviGraph.adminNav(), () => this.activeNavOverride());

    /** The menu item that locks the page in the main area for this session, or null. */
    readonly pageLock = this.pageLockState.lock;
    /** Why the page is locked, as its menu item declares, then how elevating works. */
    protected readonly lockHint = lockedPageHint;

    /** What the main area shows: the page, the Elevate state in its place, or the page under an Elevate notice. */
    readonly pageAccess = this.pageLockState.access;

    /**
     * Sidebar nodes grouped by meta.section.
     *
     * Each non-separator node declares which section it belongs to via
     * meta.section (the path of its separator node). The sidebar renders
     * separator headers and their items grouped together, regardless of
     * sortOrder. Empty sections (no visible items) are hidden automatically.
     *
     * Nodes without a section are appended at the end in sortOrder.
     */
    readonly filteredAdminNav = computed(() => {
        const all = this.naviGraph.adminNav().filter(n => n.isVisible);

        // Index separators by path
        const separators = new Map<string, NaviGraphNode>();
        for (const node of all) {
            if ((node.meta?.['type'] as string) === 'separator') {
                separators.set(node.path, node);
            }
        }

        // Group non-separator nodes by their meta.section
        const grouped = new Map<string, NaviGraphNode[]>();
        const unsectioned: NaviGraphNode[] = [];
        for (const node of all) {
            if ((node.meta?.['type'] as string) === 'separator') continue;
            const section = node.meta?.['section'] as string | undefined;
            if (section && separators.has(section)) {
                if (!grouped.has(section)) grouped.set(section, []);
                grouped.get(section)!.push(node);
            } else {
                unsectioned.push(node);
            }
        }

        // Build output: separators (sorted by sortOrder) + their items (sorted by sortOrder); skip empty sections
        const result: NaviGraphNode[] = [];
        const sortedSeps = [...separators.values()].sort((a, b) => a.sortOrder - b.sortOrder);
        for (const sep of sortedSeps) {
            const items = (grouped.get(sep.path) ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
            if (items.length === 0) continue;
            result.push(sep);
            result.push(...items);
        }
        result.push(...unsectioned.sort((a, b) => a.sortOrder - b.sortOrder));
        return result;
    });

    /**
     * Partition the flat sidebar nav into sections for collapse/expand
     * rendering. Walks the result of filteredAdminNav() and buckets
     * non-separator items under the most recent separator. Items that
     * appear before any separator land in a synthetic ungrouped bucket
     * (always visible -- no header to click).
     *
     * Section id is the separator's path (e.g. `/struc`, `/iden`),
     * which is stable across NaviGraph re-seeds. The persisted
     * collapsed state in SidebarStateService keys off this id.
     */
    readonly sections = computed(() => {
        const flat = this.filteredAdminNav();
        const out: { id: string; caption: string; items: NaviGraphNode[] }[] = [];
        let current: { id: string; caption: string; items: NaviGraphNode[] } | null = null;
        let ungrouped: { id: string; caption: string; items: NaviGraphNode[] } | null = null;

        for (const node of flat) {
            if (this.nodeType(node) === 'separator') {
                current = { id: node.path, caption: node.title || '', items: [] };
                out.push(current);
            } else if (current) {
                current.items.push(node);
            } else {
                if (!ungrouped) {
                    ungrouped = { id: '__ungrouped__', caption: '', items: [] };
                    out.unshift(ungrouped);
                }
                ungrouped.items.push(node);
            }
        }

        return out.filter(s => s.items.length > 0);
    });

    /**
     * When the sidebar is icon-collapsed (rail mode), section headers
     * hide and the items always render. When expanded, items hide
     * inside collapsed sections. Centralised here so the template stays
     * readable.
     */
    @HostListener('document:keydown.escape')
    onEscape(): void {
        this.phoneNavOpen.set(false);
    }

    toggleSidebar(): void {
        if (this.phone()) {
            this.phoneNavOpen.update(open => !open);
            return;
        }
        this.sidebarState.toggle();
    }

    showSectionItems(sectionId: string): boolean {
        if (this.railed()) return true;
        return !this.sidebarState.isSectionCollapsed(sectionId);
    }

    /**
     * Suppress the native browser context menu everywhere in the admin shell.
     * DataGridComponent opens our custom ContextMenuComponent on right-click instead.
     * Other right-clickable areas (e.g. VFS) call event.stopPropagation() to opt out.
     */
    @HostListener('document:contextmenu', ['$event'])
    onContextMenu(event: MouseEvent): void {
        // Only prevent default if our custom menu isn't handling it.
        // When menu is open, the event was already handled by the
        // component that opened the menu.
        if (!this.ctxMenuSvc.menu()) {
            event.preventDefault();
        }
    }

    /** Bound through the keyboard scope (a field above); true when it opened or closed a panel. */
    onKeydown(event: KeyboardEvent): boolean {
        if (!(event.ctrlKey || event.metaKey)) return false;
        // A panel's declared key (the terminal's is `), with Ctrl or Cmd -- by the same rule as its toggle: nothing
        // where the menu has no item that opens it for this account, elevation first where that item is locked.
        const panel = this.console.panels().find(p => p.toggle.key === event.key);
        return panel !== undefined && this.requestPanel(panel.id);
    }

    @HostListener('document:mousemove', ['$event'])
    onMouseMove(event: MouseEvent): void {
        if (!this.bdResizing) return;
        const delta = this.bdStartY - event.clientY;
        this.bottomDrawer.setHeight(this.bdStartH + delta);
    }

    @HostListener('document:mouseup')
    onMouseUp(): void { this.bdResizing = false; }

    onBdResizeStart(event: MouseEvent): void {
        this.bdResizing = true;
        this.bdStartY   = event.clientY;
        this.bdStartH   = this.bottomDrawer.height();
        event.preventDefault();
    }

    /**
     * A panel asked for from the top bar or by its keyboard shortcut, by the navigation rule: only where the menu has
     * the item that opens it, and after elevation where that item is locked (see {@link togglePanelByRule}).
     */
    requestPanel(id: string): boolean {
        return togglePanelByRule(
            panelAccessIn(this.naviGraph.adminNav(), id),
            this.panelOpen().has(id),
            this.elevation,
            () => this.togglePanel(id),
        );
    }

    togglePanel(id: string): void {
        if (this.panelOpen().has(id)) {
            this.closePanel(id);
            return;
        }
        this.panelOpen.update(s => new Set([...s, id]));
    }

    closePanel(id: string): void {
        this.panelOpen.update(s => { const n = new Set(s); n.delete(id); return n; });
        this.setPanelMaximized(id, false); // reset maximize on close
    }

    setPanelMaximized(id: string, on: boolean): void {
        this.panelMaximized.update(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
    }

    /**
     * The injector a panel is mounted with: the layout's, plus the
     * ConsolePanelHost this panel talks back through. One per panel id,
     * made once, so re-renders keep the instance.
     */
    panelInjector(id: string): Injector {
        let injector = this.panelInjectors.get(id);
        if (!injector) {
            const host: ConsolePanelHost = {
                close:    () => this.closePanel(id),
                maximize: (on: boolean) => this.setPanelMaximized(id, on),
            };
            injector = Injector.create({ providers: [{ provide: ConsolePanelHost, useValue: host }], parent: this.injector });
            this.panelInjectors.set(id, injector);
        }
        return injector;
    }

    ngOnInit(): void {
        const onWidth = (e: MediaQueryListEvent): void => {
            this.phone.set(e.matches);
            this.phoneNavOpen.set(false);
        };
        this.phoneWidth.addEventListener('change', onWidth);
        this.destroyRef.onDestroy(() => this.phoneWidth.removeEventListener('change', onWidth));

        // The stored `preferences.theme` has existed since the profile
        // Preferences tab shipped (light / dark / system default) and nothing
        // ever applied it. Loading it here -- the authenticated shell -- is what
        // turns dark mode on. Failure is non-fatal by design: the
        // service keeps the cached-or-OS value rather than forcing light.
        this.theme.ensureLoaded().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();

        const manifest = this.store.selectSnapshot(AppConfigState.manifest);
        const url = manifest?.navi?.adminNavGraph;
        if (url) {
            // The menu, loaded once and re-asked on every change of elevation -- one stream, so an older answer
            // never lands after a newer one. The server answers it per elevation state: a section is locked before
            // a grant and open after it, and locked again when the elevation ends.
            navFollowsElevation(this.naviGraph, this.elevation, url)
                .pipe(
                    tap(() => this.pageLockState.menuAnswered()),
                    takeUntilDestroyed(this.destroyRef),
                )
                .subscribe();
        }

        // Resolve activeNav override for the already-active route on fresh load.
        this.updateRouteData();
        this.expandActiveSection();

        // Track route data across subsequent navigations
        // and persist the last visited route for session restoration.
        this.router.events.pipe(
            filter(e => e instanceof NavigationEnd),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe((e) => {
            this.phoneNavOpen.set(false);
            this.updateRouteData();
            this.expandActiveSection();
            const url = (e).urlAfterRedirects;
            if (!url.startsWith('/login')) {
                this.prefs.setPageState('nav', { lastRoute: url });
            }
        });
    }

    /**
     * If the active route lives inside a manually-collapsed section,
     * force that section to expand so the user can see how they got
     * there. The user can collapse it again afterwards; the collapse
     * state only re-asserts when navigating away. Called on initial
     * mount and on every NavigationEnd.
     */
    private expandActiveSection(): void {
        const url    = this.router.url.split('?')[0].split('#')[0];
        const target = this.activeNavOverride() ?? url;
        for (const section of this.sections()) {
            for (const item of section.items) {
                const itemPath = this.routerLinkFor(item);
                if (itemPath === target || target.startsWith(itemPath + '/')) {
                    this.sidebarState.ensureExpanded(section.id);
                    return;
                }
            }
        }
    }

    private updateRouteData(): void {
        // Use routerState.snapshot (always current, populated before components are created)
        // rather than this.route.firstChild which may be null during ngOnInit.
        let child = this.router.routerState.snapshot.root.firstChild;
        while (child?.firstChild) child = child.firstChild;
        this.activeNavOverride.set((child?.data['activeNav'] as string | null) ?? null);
        this.pageLockState.pageEntered(this.router.url.split('?')[0].split('#')[0]);
    }

    /** The notice's Elevate: the menu is asked again on the grant, its lock goes, and so does the notice. */
    elevateForPage(): void {
        afterElevation(this.elevation, () => undefined);
    }

    /** Classify a nav node for template rendering. */
    nodeType(node: NaviGraphNode): 'separator' | 'link' {
        return (node.meta?.['type'] as string) === 'separator' ? 'separator' : 'link';
    }

    /** Return Bootstrap Icons slug from node meta, or empty string. */
    nodeIcon(node: NaviGraphNode): string {
        return String(node.meta?.['icon'] ?? '');
    }

    /** Regular route nav items -- use RouterLink for proper zone/CD integration. */
    routerLinkFor(node: NaviGraphNode): string {
        return routeOfNavItem(node);
    }

    /**
     * Only logout, external (_blank) and action targets need the click-handler path.
     * Everything else uses [routerLink] above.
     */
    isSpecialTarget(node: NaviGraphNode): boolean {
        const t = node.meta['target'];
        return t === 'action.logout' || t === '_blank' || t === 'action.terminal' || (typeof t === 'string' && t.startsWith('action.panel:'));
    }

    onSpecialNavClick(event: MouseEvent, node: NaviGraphNode): void {
        event.preventDefault();
        this.handleSpecialNav(node);
    }

    /**
     * Route a non-link nav target (logout / external / terminal). Emitted
     * by {@link SidebarNavItemComponent} via its `specialClick` output, since
     * the recursive item component renders the row but the shell owns these
     * side effects (terminal toggle lives here).
     */
    handleSpecialNav(node: NaviGraphNode): void {
        const target = node.meta['target'];
        // `action.terminal` is the navigation graph's name for the terminal
        // panel; `action.panel:<id>` is the general form for any module's panel.
        if (target === 'action.terminal') {
            this.togglePanel('terminal');
            return;
        }
        if (typeof target === 'string' && target.startsWith('action.panel:')) {
            this.togglePanel(target.slice('action.panel:'.length));
            return;
        }
        this.naviGraph.handleClick(node);
    }

    isActive(node: NaviGraphNode): boolean {
        // Router.url includes query params + fragment ("?host=..." /
        // "#section"); strip both so an active-state match is decided
        // by the path alone. Without this, /vfs?host=... never matches
        // the /vfs nav node and the active highlight sticks on whatever
        // was active before the query params got attached.
        const path = this.router.url.split('?')[0].split('#')[0];
        const nodePath = '/' + (node.meta['route'] ?? node.path).toString().replace(/^\//, '');

        // A child route may declare data.activeNav to nominate which sidebar
        // item should be highlighted (e.g. dynamic-records -> /system/entities).
        const override = this.activeNavOverride();
        if (override) {
            const overridePath = '/' + override.replace(/^\//, '');
            if (nodePath === overridePath) return true;
        }

        return path === nodePath || path.startsWith(nodePath + '/');
    }
}
