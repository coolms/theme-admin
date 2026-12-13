import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    OnInit,
    computed,
    inject,
    signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Dialog } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { filter, map, switchMap } from 'rxjs';
import { SiteDto, SiteMemberDto, SiteSectionDto } from './sections.types';
import { SectionsApiService } from './sections-api.service';
import { ErrorHandlerService, ConfigService, isElevationRefusal, LayoutConfig } from '@coolms/core-angular';
import {
    CmsDetailFooterComponent,
    CmsPageHeaderComponent,
    ConfirmDialogService,
    ElevationRequiredComponent,
    LayoutActionsService,
    LoadingComponent,
    PageTitleService,
    StateComponent,
    ToastService,
    ToolbarAction,
    KeepTallestDirective, TabStripComponent, type TabStripItem,
} from '@coolms/ui-angular';
import { SectionFormComponent } from './section-form.component';
import { SectionHostsCardComponent } from './section-hosts-card.component';
import { SiteRobotsCardComponent } from './site-robots-card.component';
import { SiteScriptSourcesCardComponent } from './site-script-sources-card.component';
import { LoadSections } from './section.actions';
import { DetailCardComponent } from '../../shared/detail-card.component';
import { modeString } from '../vfs/mode-string';

/**
 * Layer 3d.1 -- Site Detail admin page.
 *
 * Routed at `/admin/sections/:slug`. Read-mostly composition view that
 * surfaces the four pieces a SiteSection ties together (Settings,
 * NaviTrees, Content Root, Members) on a single page. Mutation actions
 * (`Edit Settings`, `Delete Site`) are gated on
 * `currentUserMembership.isAdministrator` for FE clarity; the backend
 * is the actual gate.
 *
 * Data:
 *   - `GET /api/v1/web/sites/{slug}` -> SiteDto (with embedded
 *     `currentUserMembership`)
 *   - `GET /api/v1/web/sites/{slug}/members` -> top-of-page members
 *     preview (and full list inside the "View all" modal)
 *
 * Membership *changes* (add/remove editor, transfer ownership) live
 * on the dedicated Members management page at
 * `/admin/sections/:slug/members` (Layer 3d.3). The Members card here
 * is a read-only preview that deep-links to that page.
 */
@Component({
    selector: 'app-site-detail-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        StateComponent,
        RouterLink, LoadingComponent, CmsPageHeaderComponent, CmsDetailFooterComponent,
        SectionHostsCardComponent, SiteRobotsCardComponent, SiteScriptSourcesCardComponent, ElevationRequiredComponent,
        DetailCardComponent, TabStripComponent, KeepTallestDirective],
    template: `
        @if (loading()) {
            <app-loading label="Loading section…" />
        } @else if (error()) {
            <cms-state kind="error" [title]="error()!" [error]="errorFailure()" />
        } @else if (site()) {
            @let s = site()!;

                <!--
                  Standard page chrome. Actions are declared in the backend
                  layout config (web:section-detail): navigation in the
                  cms-page-header bar, primary/destructive in the fixed footer.
Status / role chips project into the header-meta
                  slot on the title baseline.
                -->
                <cms-page-header
                    [title]="s.label || s.slug || 'Section'"
                    [icon]="layout()?.icon || 'collection'"
                    [actions]="headerActions()"
                    (actionClick)="onAction($event)">
                    <div header-meta class="detail-chips">
                        <!-- A chip marked data-said-elsewhere is said in the page too: it gives way before the title is cut. -->
                        <span class="chip chip--slug" [attr.data-said-elsewhere]="slugSaidElsewhere() ? '' : null">{{ s.slug }}</span>
                        @if (s.isActive) {
                            <span class="chip chip--active">active</span>
                        } @else {
                            <span class="chip chip--inactive">inactive</span>
                        }
                        @if (s.host) {
                            <span class="chip chip--host" title="Host matcher" data-said-elsewhere>
                                <i class="bi bi-globe"></i> {{ s.host }}
                            </span>
                        }
                        @for (role of membershipRoles(); track role) {
                            <span class="chip chip--role">{{ role }}</span>
                        }
                    </div>
                </cms-page-header>

                <!-- Cards grid (scroll region) -->
                <div class="detail-page">
                <div class="detail-cards" [class.detail-cards--tabbed]="!redirectSection()">
                @if (redirectSection(); as rs) {
                    <app-detail-card title="Redirect" icon="signpost-split" data-test="section-redirect">
                        <dl class="kv">
                            <dt>Goes to</dt>
                            <dd><span class="mono">{{ rs.redirectTarget }}</span></dd>
                            <dt>Kind</dt>
                            <dd>{{ rs.redirectStatus === 302 ? 'Temporary (302)' : 'Permanent (301)' }}</dd>
                            <dt>The rest of the address</dt>
                            <dd>{{ rs.redirectKeepPath ? 'Kept' : 'Dropped' }}</dd>
                            <dt>Host</dt>
                            <dd>{{ s.host ?? noneText }}</dd>
                        </dl>
                    </app-detail-card>
                    @if (s.sectionId) {
                        <app-section-hosts-card [sectionId]="s.sectionId" [revision]="sectionRevision()" />
                    }
                } @else {
                    <app-tab-strip class="sd-tabs" [tabs]="sectionTabs" [activeId]="tab()" (selected)="openTab($event)" />
                    <div class="sd-panels" cmsKeepTallest>
                    <div class="sd-panel" role="tabpanel" data-tab="settings" [class.sd-panel--on]="tab() === 'settings'"
                         [attr.inert]="tab() === 'settings' ? null : ''">

                    <!-- Settings -->
                    <app-detail-card title="Settings" icon="sliders">
                            <dl class="kv">
                                <dt>Host</dt>
                                <dd>{{ s.host ?? noneText }}</dd>
                                <dt>Path prefix</dt>
                                <dd>{{ s.pathPrefix ?? noneText }}</dd>
                                <dt>Priority</dt>
                                <dd>{{ s.priority ?? noneText }}</dd>
                                <dt>Theme</dt>
                                <dd>{{ s.themeSlug ?? noneText }}</dd>
                                <dt>Default locale</dt>
                                <dd>{{ s.defaultLocale ?? noneText }}</dd>
                                <dt>FE stack</dt>
                                <dd data-test="section-fe-stack">{{ s.feStackLabel ?? s.feStack ?? noneText }}</dd>
                            </dl>
                            <!--
                                Layer 3d.2 deep-link into the Routing Inspector
                                with this site's host pre-filled (or 'localhost'
                                when the section is a catch-all). Path defaults
                                to '/' -- admins can adjust on the Inspector page.
                            -->
                            <a [routerLink]="['/routing-inspector']"
                               [queryParams]="{ host: routingInspectorHost(), path: '/' }"
                               class="cms-btn cms-btn-link cms-btn-sm">
                                Test routing for this section
                                <i class="bi bi-box-arrow-up-right"></i>
                            </a>
                    </app-detail-card>

                    </div>
                    <div class="sd-panel" role="tabpanel" data-tab="address" [class.sd-panel--on]="tab() === 'address'"
                         [attr.inert]="tab() === 'address' ? null : ''">
                    <!-- Other hosts: each serves the site or redirects to its host -->
                    @if (s.sectionId) {
                        <app-section-hosts-card [sectionId]="s.sectionId" [revision]="sectionRevision()" />
                        @if (s.slug) {
                            <app-site-robots-card [slug]="s.slug" />
                        }
                        <app-site-script-sources-card [sectionId]="s.sectionId" />
                    }

                    </div>
                    <div class="sd-panel" role="tabpanel" data-tab="content" [class.sd-panel--on]="tab() === 'content'"
                         [attr.inert]="tab() === 'content' ? null : ''">
                    <!-- NaviTrees -->
                    <app-detail-card title="Navigation trees" icon="diagram-3" [count]="s.naviTrees.length">
                            @if (s.naviTrees.length === 0) {
                                <p class="empty">
                                    No navigation trees for this section.
                                </p>
                                <a routerLink="/navi" class="cms-btn cms-btn-link cms-btn-sm">
                                    <i class="bi bi-plus-lg"></i> Manage navigation
                                </a>
                            } @else {
                                <ul class="list">
                                    @for (t of s.naviTrees; track t.treeId) {
                                        <li class="list__row">
                                            <div class="list__main">
                                                <span class="mono">{{ t.slug }}</span>
                                                <span class="muted">{{ t.label }}</span>
                                            </div>
                                            <a [routerLink]="['/navi', t.slug, 'nodes']"
                                               class="cms-btn cms-btn-link cms-btn-sm">
                                                Open <i class="bi bi-box-arrow-up-right"></i>
                                            </a>
                                        </li>
                                    }
                                </ul>
                            }
                    </app-detail-card>

                    <!-- Content Root -->
                    <app-detail-card title="Content root" icon="folder">
                            @if (s.contentRoot; as cr) {
                                <dl class="kv">
                                    <dt>Path</dt>
                                    <dd>
                                        <span class="mono">{{ cr.path }}</span>
                                    </dd>
                                    <dt>Owner</dt>
                                    <dd>
                                        <span data-test="content-root-owner" [title]="cr.ownerId ?? noneText">
                                            {{ cr.ownerName ?? (cr.ownerId ? noNameText : noneText) }}
                                        </span>
                                    </dd>
                                    <dt>Editor group</dt>
                                    <dd>
                                        <span data-test="content-root-group" [title]="cr.editorGroupId ?? noneText">
                                            {{ cr.editorGroupName ?? (cr.editorGroupId ? noNameText : noneText) }}
                                        </span>
                                    </dd>
                                    <dt>Mode</dt>
                                    <dd>
                                        <span class="mono" data-test="content-root-mode" [title]="formatMode(cr.modeInt)">{{ modeString(cr.modeInt) }}</span>
                                    </dd>
                                </dl>
                                <a [routerLink]="['/vfs']"
                                   [queryParams]="{ path: cr.path }"
                                   class="cms-btn cms-btn-link cms-btn-sm">
                                    Browse files <i class="bi bi-box-arrow-up-right"></i>
                                </a>
                            } @else {
                                <p class="empty">
                                    Content root not minted yet.
                                </p>
                            }
                    </app-detail-card>

                    </div>
                    <div class="sd-panel" role="tabpanel" data-tab="members" [class.sd-panel--on]="tab() === 'members'"
                         [attr.inert]="tab() === 'members' ? null : ''">
                    <!-- Members -->
                    <app-detail-card title="Members" icon="people" [count]="members().length">
                            @if (membersLoading()) {
                                <p class="empty">Loading members...</p>
                            } @else if (membersElevation()) {
                                <!-- A site's members are people's data, read in an elevated session only. -->
                                <cms-elevation-required data-test="site-members-elevation-required"
                                    title="The members need an elevated session" (elevated)="reloadMembers()" />
                            } @else if (membersError()) {
                                <p class="empty empty--error">
                                    {{ membersError() }}
                                </p>
                            } @else if (members().length === 0) {
                                <p class="empty">
                                    No members resolved for this section.
                                </p>
                            } @else {
                                <ul class="list">
                                    @for (m of membersPreview(); track m.userId) {
                                        <li class="list__row">
                                            <div class="list__main">
                                                <span>{{ m.username }}</span>
                                                @if (m.email && m.email !== m.username) {
                                                    <span class="muted">{{ m.email }}</span>
                                                }
                                            </div>
                                            <div class="badge-row">
                                                @if (m.isOwner) {
                                                    <span class="badge badge--owner">owner</span>
                                                }
                                                @if (m.isEditor) {
                                                    <span class="badge badge--editor">editor</span>
                                                }
                                            </div>
                                        </li>
                                    }
                                </ul>
                            }
                            @if (s.slug) {
                                <a [routerLink]="['/sections', s.slug, 'members']"
                                   class="cms-btn cms-btn-link cms-btn-sm">
                                    @if (canAdminister()) {
                                        <i class="bi bi-people-fill"></i>
                                        Manage members
                                    } @else {
                                        View all members ({{ members().length }})
                                    }
                                    <i class="bi bi-box-arrow-up-right"></i>
                                </a>
                            }
                    </app-detail-card>
                    </div>
                    </div>
                }

                </div>
            </div>

            <!--
              Fixed action footer (shared cms-detail-footer). Edit Settings +
              Delete Site live here (declared in the web:section-detail
              layout config, gated by 'requires'), keeping the header to
              navigation + identity only.
            -->
            <cms-detail-footer
                [actions]="footerActions()"
                (actionClick)="onAction($event)" />
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }

        .detail-page { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 0 32px; }

        /* Status / role chips projected into the cms-page-header header-meta slot. */
        .detail-chips {
            display: flex;
            gap: 6px;
            flex-wrap: wrap;
            align-items: center;
        }

        .chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 8px;
            border-radius: var(--cms-radius-lg, 10px);
            font-size: .75rem;
            font-weight: 500;
            background: var(--cms-surface-muted);
            color: var(--cms-text-body);
        }
        .chip--slug { background: var(--cms-surface-muted); font-family: var(--cms-font-mono, monospace); }
        .chip--active { background: var(--cms-success-subtle); color: var(--cms-success-text); }
        .chip--inactive { background: var(--cms-danger-subtle); color: var(--cms-danger-text); }
        .chip--host { background: var(--cms-info-subtle); color: var(--cms-info-text); }
        .chip--role {
            background: var(--cms-border-light);
            color: var(--cms-text-secondary);
            text-transform: capitalize;
        }

        .detail-cards {
            display: grid;
            gap: 16px;
            grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
        }
        /* A section that serves its pages: its cards in tabs, each panel a grid of cards, all in one cell so the page keeps
           one height; the panels not shown are hidden and inert. */
        .detail-cards--tabbed { display: block; }
        .sd-tabs { display: block; margin-bottom: 16px; }
        .sd-panels { display: grid; }
        .sd-panel {
            grid-area: 1 / 1;
            display: grid;
            gap: 16px;
            grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
            align-content: start;
            visibility: hidden;
        }
        .sd-panel--on { visibility: visible; }


        .kv {
            margin: 0;
            display: grid;
            grid-template-columns: minmax(120px, max-content) 1fr;
            gap: 6px 16px;
        }
        .kv dt {
            color: var(--cms-text-muted, #4b5563);
            font-size: .8rem;
            align-self: center;
        }
        .kv dd { margin: 0; color: var(--cms-text, #111827); word-break: break-word; }

        .mono { font-family: var(--cms-font-mono, monospace); }
        .mono--muted { color: var(--cms-text-muted, #4b5563); }
        .muted { color: var(--cms-text-muted, #4b5563); font-size: .8rem; }

        .list { list-style: none; margin: 0; padding: 0; }
        .list__row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 8px 0;
            border-bottom: 1px solid var(--cms-border, #e5e7eb);
        }
        .list__row:last-child { border-bottom: 0; }
        .list__main { display: flex; flex-direction: column; min-width: 0; }

        .badge-row { display: flex; gap: 6px; flex-shrink: 0; }
        .badge {
            display: inline-flex;
            align-items: center;
            padding: 2px 8px;
            border-radius: var(--cms-radius-lg, 10px);
            font-size: .7rem;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: .03em;
        }
        .badge--owner  { background: var(--cms-warning-subtle); color: var(--cms-warning-text); }
        .badge--editor { background: var(--cms-info-subtle); color: var(--cms-info-text); }

        .empty { color: var(--cms-text-muted, #4b5563); margin: 0 0 8px 0; }
        .empty--error { color: var(--cms-danger, #b91c1c); }

    `],
})
export class SiteDetailPageComponent implements OnInit {
    private static readonly DEFAULT_SLUG  = 'default';
    /** Maximum members shown in the on-page preview; rest hidden behind "View all". */
    readonly previewLimit = 5;
    readonly noneText     = '—';

    private readonly layoutActions = inject(LayoutActionsService);

    private readonly route       = inject(ActivatedRoute);
    private readonly router      = inject(Router);

    /** The tabs of a section that serves its pages, split as the Edit Section dialog splits its fields. */
    protected readonly sectionTabs: TabStripItem[] = [
        { id: 'settings', label: 'Settings', icon: 'sliders' },
        { id: 'address', label: 'Address', icon: 'globe' },
        { id: 'content', label: 'Content', icon: 'folder' },
        { id: 'members', label: 'Members', icon: 'people' },
    ];
    private readonly queryTab = toSignal(this.route.queryParamMap.pipe(map(q => q.get('tab'))), { initialValue: null });
    /** The tab shown: the one in the address, or Settings. */
    protected readonly tab = computed(() => {
        const asked = this.queryTab();
        return this.sectionTabs.some(t => t.id === asked) ? (asked as string) : 'settings';
    });

    /** Shows a tab and puts it in the address, so the page can be linked at it. */
    protected openTab(id: string): void {
        void this.router.navigate([], { relativeTo: this.route, queryParams: { tab: id }, queryParamsHandling: 'merge', replaceUrl: true });
    }
    private readonly sectionsApi = inject(SectionsApiService);
    private readonly store       = inject(Store);
    private readonly dialog      = inject(Dialog);
    private readonly confirmSvc  = inject(ConfirmDialogService);
    private readonly toast       = inject(ToastService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly titleSvc    = inject(PageTitleService);
    private readonly config      = inject(ConfigService);
    private readonly destroyRef  = inject(DestroyRef);

    /** Backend-defined page chrome (`web:section-detail` layout config). */
    readonly layout         = signal<LayoutConfig | null>(null);

    readonly site           = signal<SiteDto | null>(null);
    /** Raised after the section's form saved, so the other-hosts card reads the section again. */
    readonly sectionRevision = signal(0);

    /** The section read beside the site record, which carries no redirect: set when the section is a redirect one. */
    protected readonly redirectSection = signal<SiteSectionDto | null>(null);

    /** A mode as File System shows it. */
    protected readonly modeString = modeString;

    /** A person or group with an id but no name. */
    protected readonly noNameText = 'No name';
    readonly loading        = signal(true);
    readonly error          = signal<string | null>(null);
    /** The failure the message describes; the banner shows a refusal for want of elevation as the Elevate state. */
    readonly errorFailure = signal<unknown>(null);

    readonly members        = signal<SiteMemberDto[]>([]);
    readonly membersLoading = signal(false);
    readonly membersError   = signal<string | null>(null);
    /** The members were refused for want of elevation: the card shows the Elevate state. */
    readonly membersElevation = signal(false);

    /** Up to `previewLimit` members shown inline on the Members card. */
    readonly membersPreview = computed(() => this.members().slice(0, this.previewLimit));

    /** Roles from the embedded membership (for header role chips). */
    /** The slug is said in the title (no label) or in the content root's path. */
    readonly slugSaidElsewhere = computed(() => {
        const s = this.site();
        if (!s?.slug) return false;
        return !s.label || (s.contentRoot?.path ?? '').split('/').includes(s.slug);
    });

    readonly membershipRoles = computed(() => {
        const m = this.site()?.currentUserMembership;
        return m ? [...m.roles] : [];
    });

    /**
     * Host pre-filled in the "Test routing for this site" deep-link
     * (Layer 3d.2). When the SiteSection has no `matchHost` (catch-all
     * default), fall back to `localhost` so the Inspector at least
     * resolves the default section instead of starting with an empty
     * host field.
     */
    readonly routingInspectorHost = computed(() => this.site()?.host ?? 'localhost');

    /** Gates the "Edit Settings" + nav-tree manage actions. */
    readonly canAdminister = computed(() => {
        const m = this.site()?.currentUserMembership;
        return m?.isAdministrator === true;
    });

    /**
     * Gates the "Delete Site" action. Requires admin AND a non-default
     * slug -- the catch-all `default` SiteSection cannot be deleted
     * (mirrors `DeleteSiteSectionProcessor::DEFAULT_SLUG` guard).
     */
    readonly canDelete = computed(() => {
        const s = this.site();
        return this.canAdminister()
            && s?.slug !== null && s?.slug !== undefined
            && s.slug !== SiteDetailPageComponent.DEFAULT_SLUG;
    });

    /**
     * Navigation actions for the cms-page-header bar -- declared in the
     * `web:section-detail` layout config, not hardcoded here.
     */
    readonly headerActions = computed<ToolbarAction[]>(() =>
        this.layoutActions.resolve(this.layout()?.headerActions),
    );

    /**
     * Primary / destructive actions for the fixed footer -- declared in the
     * same layout config + gated per-item by `requires` against the loaded
     * site's membership (runtime state, not static config).
     */
    readonly footerActions = computed<ToolbarAction[]>(() =>
        this.layoutActions.resolve(this.layout()?.footerActions, {}, requires => this.actionAllowed(requires)),
    );

    ngOnInit(): void {
        // Page chrome (actions) is backend-defined; fetch once (cached).
        this.config.layout('web:section-detail').pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: cfg => this.layout.set(cfg),
            error: () => { /* chrome degrades to no actions; page still renders */ },
        });

        this.route.paramMap.pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(params => {
            const slug = params.get('slug');
            if (!slug) {
                this.error.set('No section slug in URL');
                this.loading.set(false);
                return;
            }
            this.loadSite(slug);
            this.loadMembers(slug);
        });
    }

    /**
     * Dispatches a header/footer action id (declared in the layout config)
     * to its handler. Unknown ids are ignored so config can be extended
     * ahead of the FE wiring without breaking.
     */
    onAction(actionId: string): void {
        switch (actionId) {
            case 'back':          void this.router.navigate(['/sections']); break;
            case 'edit-settings': this.openEditSettings();                  break;
            case 'delete-site':   this.confirmDelete();                     break;
        }
    }

    /**
     * Evaluates a config action's `requires` capability against runtime
     * membership. Stays here rather than becoming a `showWhen`: it asks what
     * THIS USER may do, not what state the site is in.
     */
    private actionAllowed(requires: string): boolean {
        switch (requires) {
            case 'administer': return this.canAdminister();
            case 'delete':     return this.canDelete();
            default:           return true;
        }
    }

    private loadSite(slug: string): void {
        this.loading.set(true);
        this.error.set(null);
        this.errorFailure.set(null);
        this.sectionsApi.getSite(slug).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: site => {
                this.site.set(site);
                this.loading.set(false);
                this.readRedirect(site.sectionId ?? null);
                this.titleSvc.set(site.label ?? `Section ${slug}`);
            },
            error: (err: unknown) => {
                this.loading.set(false);
                this.error.set(this.errors.humanize(err));
                this.errorFailure.set(err);
            },
        });
    }

    /** Whether the section is a redirect section: the section, not the site record, says so. */
    private readRedirect(sectionId: string | null): void {
        this.redirectSection.set(null);
        if (!sectionId) return;
        this.sectionsApi.getSection(sectionId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: section => this.redirectSection.set(section.redirectTarget ? section : null),
            error: () => this.redirectSection.set(null),
        });
    }

    /** The members again, after the session was elevated from their card. */
    reloadMembers(): void {
        const slug = this.site()?.slug;
        if (slug) {
            this.loadMembers(slug);
        }
    }

    private loadMembers(slug: string): void {
        this.membersLoading.set(true);
        this.membersError.set(null);
        this.membersElevation.set(false);
        this.sectionsApi.listSiteMembers(slug).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: members => {
                this.members.set(members);
                this.membersLoading.set(false);
            },
            error: (err: unknown) => {
                this.membersLoading.set(false);
                if (isElevationRefusal(err)) {
                    this.membersElevation.set(true);
                } else {
                    this.membersError.set(this.errors.humanize(err));
                }
            },
        });
    }

    /**
     * Opens the existing SectionFormComponent dialog (the same modal used on the Sections list), so settings editing
     * has one implementation. It opens with the whole section, read for it: the site record carries no redirect and no
     * other hosts, and a redirect section opened without them would show as a site and be saved as one.
     */
    openEditSettings(): void {
        const s = this.site();
        if (!s || !s.sectionId || !s.slug) return;

        this.sectionsApi.getSection(s.sectionId).pipe(
            switchMap(sectionDto => this.dialog.open(SectionFormComponent, {
                data: sectionDto,
                backdropClass: 'cdk-overlay-dark-backdrop',
            }).closed),
            filter(Boolean),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: () => {
                // Reload both the site detail and the cached NgXS sections
                // list so any other open tabs / lists pick the change up.
                this.store.dispatch(new LoadSections());
                this.loadSite(s.slug!);
                this.sectionRevision.update(n => n + 1);
            },
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
    }

    /**
     * Confirm + delete via the Web composition endpoint. Backend
     * blocks deletion when NaviTree FKs still reference the section
     * (surfaced via ErrorHandlerService.humanize). Navigates back to
     * the Sections list on success.
     */
    confirmDelete(): void {
        const s = this.site();
        if (!s || !s.slug) return;

        this.confirmSvc.confirmDelete(s.label ?? s.slug).pipe(
            filter(Boolean),
            switchMap(() => this.sectionsApi.deleteSite(s.slug!)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: () => {
                this.toast.success(`Section "${s.label ?? s.slug}" deleted`);
                this.store.dispatch(new LoadSections());
                this.router.navigate(['/sections']);
            },
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
    }

    /** Shortens a UUID to `abc12345...` for display; full UUID surfaces in the tooltip. */
    shortenId(id: string | null): string {
        if (!id) return this.noneText;
        return id.length > 8 ? id.slice(0, 8) + '…' : id;
    }

    /** Renders a Unix-style mode (e.g. 1533 -> `0o2775`, the on-disk seed mode). */
    formatMode(modeInt: number): string {
        // 4-digit octal, zero-padded, no surprises for non-positive values.
        const oct = (modeInt & 0o7777).toString(8).padStart(4, '0');
        return `0o${oct}`;
    }
}
