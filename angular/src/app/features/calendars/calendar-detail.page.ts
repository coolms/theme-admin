import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    OnInit,
    ViewChild,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { EMPTY, distinctUntilChanged, filter, forkJoin, map, switchMap } from 'rxjs';
import { CalendarDto, mayReadHolidays } from './calendars.types';
import { CalendarsApiService } from './calendars-api.service';
import { CalendarItemsReader, daysAroundMonth, daysWithItems, type ShownMonth } from './calendar-items-reader';
import { CalendarLiveEventsService } from './calendar-live-events.service';
import { CalendarViewChoiceService } from './calendar-view-choice.service';
import { calendarOwnerName, calendarParentName } from './calendar-names';
import { AuthState, ErrorHandlerService, ConfigService, LayoutConfig } from '@coolms/core-angular';
import {
    CmsDetailFooterComponent,
    CmsPageHeaderComponent,
    ConfirmDialogService,
    LayoutActionsService,
    PageTitleService,
    ToastService,
    ToolbarAction,
    UserCalendarPreferencesService,
} from '@coolms/ui-angular';
import { CalendarEventsCardComponent } from './calendar-events-card.component';
import { CalendarSettingsSidePanelComponent } from './calendar-settings-side-panel.component';
import { calendarZone, type CalendarView, dateIn, localDateOf, localDayKey, viewTitle } from '@coolms/calendar-client';
import { MiniCalendarComponent } from './mini-calendar.component';

/**
 * -- Calendar Detail admin page, redesigned (/admin/calendars/:slug).
 *
 * Layout (top-down):
 *  - cms-page-header: icon - title - slug chip (projected into the
 *    `header-meta` slot -- see [follow-up]) - gear ⚙ - delete
 *  - Two-column body:
 *      LEFT  (240px): mini month calendar + (future) calendar list
 *      RIGHT (flex):  FC toolbar row + main grid (full height)
 *  - Settings, working hours, holiday rules, shares are accessed via
 *    the global right drawer (slide-over) -- gear button opens it.
 *
 * This replaces the four-card grid (events / settings / hours /
 * holiday rules / preview), which crammed too much onto a single page
 * and made the events grid feel like an afterthought.
 *
 * Honored constraints:
 *  - **No backend API changes** -- color and holidayCalendarId fields
 *    deferred to a follow-up backend ship; the settings tab only
 *    exposes what the current `Calendar` resource supports.
 *  - **No DateTime preferences here** -- also deferred (user profile).
 *  - **Single-calendar view** -- multi-cal overlay still queued.
 */
@Component({
    selector: 'app-calendar-detail-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        CalendarEventsCardComponent,
        CalendarSettingsSidePanelComponent,
        CmsPageHeaderComponent,
        CmsDetailFooterComponent,
        MiniCalendarComponent,
    ],
    providers: [CalendarItemsReader],
    template: `
        @if (loading()) {
            <div class="detail-status">Loading calendar…</div>
        } @else if (error()) {
            <div class="detail-status detail-status--error">
                <p>{{ error() }}</p>
            </div>
        } @else if (calendar()) {
            @let cal = calendar()!;
            <div class="page">

                <!-- Standard admin page header. The slug chip projects
                     into the new header-meta slot so it sits next to the
                     title (replaces the standalone sub-head row that used
                     to live below the header). Back-to-Calendars is
                     already in the topbar breadcrumb so we drop it here.
                     Timezone is already surfaced in the "About this
                     calendar" sidebar block so it's dropped here too. -->
                <cms-page-header
                    [title]="cal.label || cal.slug || 'Calendar'"
                    icon="calendar3">
                </cms-page-header>

                <!-- Two-column body. The .page__body container is
                     position:relative so the in-page settings panel
                     overlay scopes to this area. -->
                <div class="page__body">

                    <!-- LEFT: sidebar -->
                    <aside class="sidebar">
                        <app-mini-calendar
                                [selectedDate]="activeDate()"
                                [marked]="marked()"
                                (dateSelect)="onMiniDateSelect($event)"
                                (monthChange)="onMiniMonthChange($event)" />

                        <section class="side-card">
                            <h3 class="side-card__title">
                                <i class="bi bi-info-circle"></i>
                                About this calendar
                            </h3>
                            <dl class="meta">
                                <dt>Timezone</dt>
                                <dd>
                                    {{ cal.tz ?? 'UTC' }}
                                    <div class="meta__hint" data-test="tz-hint">New events start in this time zone, and repeating and all-day events keep to it; everyone sees times in their own zone.</div>
                                </dd>
                                @if (cal.parentId) {
                                    <dt>Inherits</dt>
                                    <dd>{{ parentName(cal.parentId) }}</dd>
                                }
                                <dt>Owner</dt>
                                <dd data-test="owner">{{ cal.ownerId ? ownerName() : '—' }}</dd>
                            </dl>
                            <button type="button" class="side-card__btn"
                                    (click)="openSettings('shares')">
                                <i class="bi bi-share"></i> Manage shares
                            </button>
                            @if (readsHolidays(cal)) {
                                <button type="button" class="side-card__btn"
                                        (click)="openSettings('rules')">
                                    <i class="bi bi-calendar-event"></i> Holiday rules
                                </button>
                            }
                        </section>
                    </aside>

                    <!-- RIGHT: toolbar + grid -->
                    <main class="main">
                        <!-- Task — view-switcher moved to the right
                             alongside "New event". When it sat between
                             the title and the actions, every prev/next
                             tick jittered the switcher left and right
                             because long month names like "September"
                             changed the title's width. The right
                             cluster is stable so the switcher is now
                             rock-still. -->
                        <div class="toolbar">
                            <div class="toolbar__nav">
                                <button type="button" class="cms-btn cms-btn-ghost"
                                        (click)="navPrev()" title="Previous">
                                    <i class="bi bi-chevron-left"></i>
                                </button>
                                <button type="button" class="cms-btn cms-btn-ghost"
                                        (click)="navToday()" title="Jump to today">
                                    Today
                                </button>
                                <button type="button" class="cms-btn cms-btn-ghost"
                                        (click)="navNext()" title="Next">
                                    <i class="bi bi-chevron-right"></i>
                                </button>
                                <h2 class="toolbar__title">{{ activeMonthLabel() }}</h2>
                            </div>
                            <div class="toolbar__actions">
                                <div class="toolbar__views">
                                    @for (v of viewOptions; track v.value) {
                                        <button type="button" class="cms-btn cms-btn-ghost"
                                                [class.cms-btn-active]="currentView() === v.value"
                                                [attr.aria-pressed]="currentView() === v.value"
                                                (click)="setView(v.value)">
                                            {{ v.label }}
                                        </button>
                                    }
                                </div>
                                <button type="button" class="cms-btn cms-btn-primary cms-btn-sm"
                                        [disabled]="!canEdit()"
                                        (click)="openNewEvent()">
                                    <i class="bi bi-plus-lg"></i> New event
                                </button>
                            </div>
                        </div>

                        <app-calendar-events-card
                                #eventsCard
                                [calendar]="cal"
                                [canEdit]="canEdit()"
                                [initialView]="currentView()"
                                (viewRangeChanged)="onViewRangeChanged($event)"
                                (eventsChanged)="onEventsChanged()" />
                    </main>

                    <!-- In-page slide-over settings panel. Positioned
                         absolutely inside the page body so the backdrop
                         only dims the calendar grid, not the page header
                         or topbar. -->
                    <app-calendar-settings-side-panel
                        [open]="isSettingsPanelOpen()"
                        [calendar]="cal"
                        [allCalendars]="allCalendars()"
                        [canEdit]="canEdit()"
                        [canManageShares]="canManageShares()"
                        [initialTab]="settingsTab()"
                        [onCalendarChanged]="onCalendarChangedFromPanel"
                        [onRulesChanged]="onRulesChangedFromPanel"
                        (close)="closeSettings()" />
                </div>

                <!--
                  Fixed action footer (shared cms-detail-footer). The header
                  keeps title + slug; Settings + Delete move here so they read
                  as page actions rather than crowding the header.
                -->
                <cms-detail-footer
                    [actions]="footerActions()"
                    (actionClick)="onFooterAction($event)" />

                <!-- — hidden input backing the footer's "Import .ics"
                     action; the footer button calls icsInput.click(). -->
                <input #icsInput type="file" accept=".ics,text/calendar" hidden
                       (change)="onIcsFileChosen($event)" />
            </div>
        }
    `,
    styles: [`
        :host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
        .detail-status {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 12px;
            padding: 48px 24px;
            color: var(--cms-text-muted, #4b5563);
        }
        .detail-status--error { color: var(--cms-danger, #b91c1c); }

        .page {
            display: flex;
            flex-direction: column;
            flex: 1;
            min-height: 0;
            background: var(--cms-bg, #f8f9fa);
        }

        /* .chip styles stay — the slug chip now projects into the
           cms-page-header's header-meta slot (next to the title) so we
           still need its visual treatment. .sub-head, .sep, and
           .chip--tz were dropped along with the sub-head row:
           back-to-Calendars lives in the topbar breadcrumb, timezone
           lives in the About-this-calendar sidebar block. No page-local
           back link, in the error state either: the breadcrumb leads
           back (one shared page header). */
        .chip {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 8px;
            border-radius: var(--cms-radius-lg, 10px);
            font-size: .7rem;
            font-weight: 500;
            background: var(--cms-surface-muted);
            color: var(--cms-text-body);
            line-height: 1;
        }
        .chip--slug { background: var(--cms-surface-muted); font-family: var(--cms-font-mono, monospace); }

        .page__body {
            display: flex;
            flex: 1;
            min-height: 0;
            gap: 16px;
            /* Vertical inset only, and SYMMETRIC. The bottom used to be
               bare on the assumption that the shell's own bottom padding
               would carry it; measured, it does not — the grid's last row
               landed 1px above the action footer while the top had 12px.
               L/R is purely the shell's --cms-content-padding (20px). */
            padding: 12px 0;
            position: relative; /* scope the in-page settings overlay here */
        }
        .sidebar {
            width: 240px;
            flex-shrink: 0;
            display: flex;
            flex-direction: column;
            gap: 12px;
            overflow-y: auto;
        }
        .main {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            background: var(--cms-surface, #fff);
            border: 1px solid var(--cms-border, #e5e7eb);
            border-radius: var(--cms-radius-md, 8px);
            overflow: hidden;
        }

        .toolbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 8px 12px;
            border-bottom: 1px solid var(--cms-border, #e5e7eb);
            background: var(--cms-surface-muted);
            flex-wrap: wrap;
        }
        .toolbar__nav { display: flex; align-items: center; gap: 4px; }
        .toolbar__title { margin: 0 0 0 8px; font-size: .95rem; font-weight: 600; color: var(--cms-text); }
        .toolbar__views { display: flex; gap: 2px; background: var(--cms-surface); border-radius: var(--cms-radius, 6px); padding: 2px; border: 1px solid var(--cms-border, #e5e7eb); }
        .toolbar__actions { display: flex; gap: 6px; align-items: center; }

        .side-card {
            background: var(--cms-surface, #fff);
            border: 1px solid var(--cms-border, #e5e7eb);
            border-radius: var(--cms-radius-md, 8px);
            padding: 10px 12px;
            font-size: .8rem;
        }
        .side-card__title {
            margin: 0 0 8px;
            font-size: .75rem;
            font-weight: 600;
            color: var(--cms-text-muted, #4b5563);
            text-transform: uppercase;
            letter-spacing: .03em;
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .meta {
            display: grid;
            grid-template-columns: max-content 1fr;
            gap: 4px 8px;
            margin: 0 0 8px;
            font-size: .8rem;
        }
        .meta dt { color: var(--cms-text-muted, #4b5563); }
        .meta dd { margin: 0; color: var(--cms-text); }
        .meta__hint { margin-top: 2px; font-size: .75rem; color: var(--cms-text-muted); }
        .side-card__btn {
            display: flex;
            align-items: center;
            gap: 6px;
            width: 100%;
            padding: 6px 8px;
            margin-top: 4px;
            background: transparent;
            border: 1px solid var(--cms-border, #e5e7eb);
            border-radius: var(--cms-radius-sm, 4px);
            font-size: .75rem;
            color: var(--cms-text);
            cursor: pointer;
            text-align: left;
        }
        .side-card__btn:hover { background: var(--cms-surface-muted); }


        @media (max-width: 800px) {
            /* The body scrolls and the calendar has a height of its own: beside the panel above it no room was left.
               The settings lie over the page then, which stands still while its body scrolls. */
            .page { position: relative; }
            .page__body { flex-direction: column; padding: 8px; overflow-y: auto; position: static; }
            .main { flex: none; height: max(420px, 70vh); }
            .toolbar__actions { flex-wrap: wrap; }
            .sidebar { width: 100%; flex-direction: row; flex-wrap: wrap; }
            .sidebar > * { flex: 1; min-width: 220px; }
        }
    `],
})
export class CalendarDetailPageComponent implements OnInit {
    private readonly layoutActions = inject(LayoutActionsService);
    private readonly route       = inject(ActivatedRoute);
    private readonly router      = inject(Router);
    private readonly calendarsApi = inject(CalendarsApiService);
    private readonly toast       = inject(ToastService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly titleSvc    = inject(PageTitleService);
    private readonly confirmSvc  = inject(ConfirmDialogService);
    private readonly destroyRef  = inject(DestroyRef);
    private readonly store       = inject(Store);
    private readonly config      = inject(ConfigService);
    private readonly userPrefs = inject(UserCalendarPreferencesService);
    private readonly liveEvents = inject(CalendarLiveEventsService);
    private readonly viewChoice = inject(CalendarViewChoiceService);
    /** The events of the month the small calendar shows, for its dots. */
    private readonly items      = inject(CalendarItemsReader);

    /** Backend-defined page chrome (`calendar:detail` layout config). */
    readonly layout    = signal<LayoutConfig | null>(null);

    /** Current user UUID -- used for owner/edit gating. */
    readonly currentUserId = computed<string | null>(() => {
        const u = this.store.selectSnapshot(AuthState.currentUser);
        return u?.id ?? null;
    });

    readonly isAdmin = computed<boolean>(() => {
        const u = this.store.selectSnapshot(AuthState.currentUser);
        return (u?.roles ?? []).includes('ROLE_ADMIN');
    });

    readonly isOwner = computed<boolean>(() => {
        const cal = this.calendar();
        return cal !== null && cal.ownerId !== null && cal.ownerId === this.currentUserId();
    });

    readonly canEdit = computed<boolean>(() => this.isOwner() || this.isAdmin());
    readonly canManageShares = computed<boolean>(() => this.isOwner() || this.isAdmin());

    /** True when this calendar is a user's seeded
     *  default personal calendar. The delete button is disabled with
     *  an explanatory tooltip in that case (backend also enforces). */
    readonly isDefaultPersonal = computed<boolean>(() =>
        this.calendar()?.isDefaultPersonal === true);

    /** Composed disabled state for the delete action. */
    readonly canDelete = computed<boolean>(() =>
        this.canEdit() && !this.isDefaultPersonal());

    readonly calendar = signal<CalendarDto | null>(null);
    readonly loading  = signal(true);
    readonly error    = signal<string | null>(null);
    readonly allCalendars = signal<CalendarDto[]>([]);

    /**
     * The owner as a person's name (the person-label rule: "No name" when there is none, or none the viewer may read;
     * never a login, an address or an id). The calendar's own `ownerLabel`, else the one the calendar list serves for
     * it; no lookup of the person, which needs rights the viewer may not hold.
     */
    readonly ownerName = computed<string>(() => {
        return calendarOwnerName(this.calendar(), this.allCalendars());
    });

    /** The calendar this one inherits from, by its name; "—" while the list has not answered. */
    parentName(parentId: string | null | undefined): string {
        return calendarParentName(parentId, this.allCalendars());
    }

    /**
     * First day of FullCalendar's displayed period (== `view.currentStart`).
     *
     * Used to drive the toolbar title + mini-cal "selected day" sync.
     * **NOT** `view.activeStart` -- that's the first cell of the rendered
     * grid (often a previous-month tail date), which made every label
     * read one month behind the displayed grid. See task .
     */
    readonly activeDate     = signal<Date | null>(null);
    readonly activeMonthLabel = signal<string>('');
    readonly currentView    = signal<CalendarView>('dayGridMonth');

    /** The month the small calendar shows; null until the grid has drawn its first period. */
    private readonly miniMonth = signal<ShownMonth | null>(null, {
        equal: (a, b) => a?.year === b?.year && a?.month === b?.month,
    });
    /** The days of that month something falls on, a dot each. A read that fails leaves the dots as they were. */
    readonly marked = computed<ReadonlySet<string>>(() => {
        const cal = this.calendar();
        if (cal === null) return new Set();
        return daysWithItems(this.items.items(), calendarZone({ tz: this.userPrefs.tz() }, { tz: cal.tz }), cal.tz ?? 'UTC');
    });

    readonly viewOptions: ReadonlyArray<{ value: CalendarView; label: string }> = [
        { value: 'dayGridMonth', label: 'Month' },
        { value: 'timeGridWeek', label: 'Week'  },
        { value: 'timeGridDay',  label: 'Day'   },
    ];

    @ViewChild('eventsCard')
    private eventsCard?: CalendarEventsCardComponent;

    /** -- hidden file input backing the "Import .ics" footer action. */
    @ViewChild('icsInput')
    private icsInput?: ElementRef<HTMLInputElement>;

    @ViewChild(MiniCalendarComponent)
    private miniCal?: MiniCalendarComponent;

    private currentSlug: string | null = null;

    /** In-page settings panel state () -- not a global drawer. */
    readonly isSettingsPanelOpen = signal<boolean>(false);
    readonly settingsTab = signal<'settings' | 'hours' | 'rules' | 'shares'>('settings');

    /**
     * Fixed-footer actions -- declared in the `calendar:detail` layout config
     *, not hardcoded. The static descriptors (Settings / Delete)
     * come from config; the `delete` action's disabled flag + tooltip are
     * applied here from runtime state (default-personal calendars can't be
     * removed) -- the config-declares / FE-evaluates split, per web:section-detail.
     */
    readonly footerActions = computed<ToolbarAction[]>(() =>
        this.layoutActions.resolve(this.layout()?.footerActions, this.actionContext()).map(action => {
            // The disabled state is declared (`_canDelete`); only the REASON
            // stays here, because delete is refused for two different reasons
            // and the tooltip names one of them.
            if (action.id === 'delete' && this.isDefaultPersonal()) {
                action.title = "Default personal calendar can't be removed.";
            }
            return action;
        }),
    );

    /** What the layout's conditions are evaluated against. */
    private readonly actionContext = computed((): Record<string, unknown> => ({
        _canDelete: this.canDelete(),
    }));

    constructor() {
        effect(() => {
            const slug = this.calendar()?.slug;
            const month = this.miniMonth();
            if (slug && month !== null) untracked(() => this.items.read(slug, daysAroundMonth(month)));
        });
        // An event made, moved or deleted anywhere, in this calendar: the dots follow, as the grid does.
        toObservable(this.calendar).pipe(
            map(cal => cal?.id ?? null),
            distinctUntilChanged(),
            switchMap(id => id === null ? EMPTY : this.liveEvents.watchItems(id)),
            takeUntilDestroyed(),
        ).subscribe({ next: () => this.items.again(), error: () => { /* no live channel: the page's own changes still count */ } });
    }

    ngOnInit(): void {
        // Page chrome (footer actions) is backend-defined; fetch once (cached).
        this.config.layout('calendar:detail').pipe(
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
                this.error.set('No calendar slug in URL');
                this.loading.set(false);
                return;
            }
            this.currentSlug = slug;
            this.loadCalendar(slug);
            this.loadAll();
        });
    }

    private loadCalendar(slug: string): void {
        this.loading.set(true);
        this.error.set(null);
        forkJoin({ cal: this.calendarsApi.getCalendar(slug), view: this.viewChoice.read() }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: ({ cal, view }) => {
                // Before the calendar: the grid is built with the view it finds.
                if (view !== null) this.currentView.set(view);
                this.calendar.set(cal);
                this.loading.set(false);
                this.titleSvc.set(cal.label ?? `Calendar ${slug}`);
            },
            error: (err: unknown) => {
                this.loading.set(false);
                this.error.set(this.errors.humanize(err));
            },
        });
    }

    private loadAll(): void {
        this.calendarsApi.listCalendars().pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: rows => this.allCalendars.set(rows),
        });
    }

    /** The rules are led to only where their tab is. */
    protected readonly readsHolidays = mayReadHolidays;

    /** Open the in-page settings side panel on a specific tab. */
    openSettings(tab: 'settings' | 'hours' | 'rules' | 'shares' = 'settings'): void {
        if (!this.calendar()) return;
        this.settingsTab.set(tab);
        this.isSettingsPanelOpen.set(true);
    }

    closeSettings(): void {
        this.isSettingsPanelOpen.set(false);
    }

    /** cms-detail-footer action dispatcher. */
    onFooterAction(actionId: string): void {
        switch (actionId) {
            case 'settings': this.openSettings('settings'); break;
            case 'export':   this.onExportIcs();            break;
            case 'import':   this.icsInput?.nativeElement.click(); break;
            case 'delete':   this.onDeleteCalendar();       break;
        }
    }

    /**
     * -- download this calendar as `.ics`. Fetched through
     * HttpClient (Bearer-authenticated) into a Blob, then handed to the
     * browser as a `{slug}.ics` download via a transient object URL.
     */
    onExportIcs(): void {
        const cal = this.calendar();
        if (!cal?.slug) return;
        this.calendarsApi.exportCalendarIcs(cal.slug).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: blob => {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${cal.slug}.ics`;
                a.click();
                URL.revokeObjectURL(url);
            },
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
    }

    /**
     * -- read the chosen `.ics` file and POST it to the import
     * endpoint, then surface the summary + refresh the events grid. The
     * input is reset so re-selecting the same file fires `change` again.
     */
    onIcsFileChosen(event: Event): void {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';
        const cal = this.calendar();
        if (!file || !cal?.slug) return;

        const slug = cal.slug;
        file.text().then(ics => {
            this.calendarsApi.importCalendarIcs(slug, ics).pipe(
                takeUntilDestroyed(this.destroyRef),
            ).subscribe({
                next: result => {
                    const skipped = result.skipped > 0 ? `, ${result.skipped} skipped` : '';
                    this.toast.success(`Imported ${result.imported} event(s)${skipped}`);
                    this.eventsCard?.refresh();
                },
                error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
            });
        }).catch(() => this.toast.error('Could not read the selected file.'));
    }

    /** Wired into the in-page settings side panel -- bridges back so
     *  the events grid + local calendar state refresh on mutation. */
    readonly onCalendarChangedFromPanel = (updated: CalendarDto): void => {
        this.calendar.set(updated);
        this.eventsCard?.refresh();
    };
    readonly onRulesChangedFromPanel = (): void => {
        this.eventsCard?.refresh();
    };

    onDeleteCalendar(): void {
        const cal = this.calendar();
        if (!cal || !cal.slug) return;
        if (this.isDefaultPersonal()) {
            this.toast.error("Default personal calendar can't be removed.");
            return;
        }
        this.confirmSvc.confirmDelete(cal.label ?? cal.slug).pipe(
            filter(Boolean),
            switchMap(() => this.calendarsApi.deleteCalendar(cal.slug!)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: () => {
                this.toast.success(`Calendar "${cal.label ?? cal.slug}" deleted`);
                this.router.navigate(['/calendars']);
            },
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
    }

    // -- Toolbar nav ----------------------------------------------------------
    navPrev():  void { this.eventsCard?.prev(); }
    navNext():  void { this.eventsCard?.next(); }
    navToday(): void { this.eventsCard?.today(); }
    /** The person chose a view: it is the one their calendars open in from now on, at this width. */
    setView(v: CalendarView): void {
        this.viewChoice.remember(v);
        this.currentView.set(v);
        this.eventsCard?.changeView(v);
    }
    openNewEvent(): void { this.eventsCard?.openNewEventModal(); }

    // -- Mini-cal interactions ------------------------------------------------
    onMiniDateSelect(d: Date): void {
        // The mini-calendar names a CALENDAR DAY with a browser-local Date.
        // Handed over as a Date, FullCalendar reads it as an instant and
        // resolves it in the PERSON's zone -- local midnight of the 11th is
        // still the 10th there for any browser east of that zone. As a
        // zone-less ISO day it is read as that day in the grid's own zone.
        this.eventsCard?.gotoDate(localDayKey(d));
    }

    onMiniMonthChange(month: ShownMonth): void {
        // The dots are those of the month turned to. When the user navigates the mini-cal but doesn't click a
        // date, we don't move the main grid. The main grid only moves on
        // an explicit dateSelect (which forwards through onMiniDateSelect).
        this.miniMonth.set(month);
    }

    onViewRangeChanged(range: {
        start:        Date;
        end:          Date;
        currentStart: Date;
        currentEnd:   Date;
        viewType:     CalendarView;
    }): void {
        // Task -- use `currentStart` (first day of the displayed
        // period), NOT `activeStart` (first cell of the rendered grid,
        // which is often the previous month's tail). See the JSDoc on
        // `viewRangeChanged` in calendar-events-card.component.ts.
        // FullCalendar 7 resolves the named timeZone itself, so `currentStart`
        // is a TRUE INSTANT: the moment the period begins in the zone it draws
        // in (the person's, else the calendar's, else the browser's). Read
        // through the browser's `getMonth()` it names the previous month for
        // any browser west of that zone, so it is read as a day in that zone
        // first, and the mini-calendar gets a local Date carrying that day.
        const zone = calendarZone({ tz: this.userPrefs.tz() }, { tz: this.calendar()?.tz });
        const cs = localDateOf(dateIn(zone, range.currentStart));

        // Task -- sync the Month/Week/Day toggle whenever FC's view
        // changes internally (e.g. clicking a weekday header in Week
        // view jumps to Day view via navLinks). Without this, the pill
        // stayed stuck on whatever the user previously chose, even
        // though the grid had moved on.
        this.currentView.set(range.viewType);

        // Task -- title format adapts to the displayed view:
        //  - Month view -> "May 2026"
        //  - Week view  -> "25.05.2026 to 31.05.2026", in the person's date format
        //  - Day view   -> "Saturday 30.05.2026", in it too
        // Without this, every view showed just the month + year, which
        // was useless context in Day view (the user couldn't tell
        // which day they were looking at).
        this.activeMonthLabel.set(viewTitle(
            range.viewType, range.currentStart, range.currentEnd, zone, this.userPrefs.language(), undefined, this.userPrefs.dateFormat(),
        ));

        // Sync the mini-cal's displayed month directly via setMonth() so
        // it always tracks the main grid. For Month view we deliberately
        // pass `null` as `activeDate` (== mini-cal's selectedDate) so the
        // mini-cal's "today" border is the only highlight -- having a
        // "selected" fill on the 1st of the month would be visually
        // misleading. For Week/Day views the focused day is meaningful
        // so we surface it.
        this.miniCal?.setMonth(cs.getFullYear(), cs.getMonth());
        this.miniMonth.set({ year: cs.getFullYear(), month: cs.getMonth() });
        this.activeDate.set(
            range.viewType === 'dayGridMonth' ? null : cs,
        );
    }

    onEventsChanged(): void {
        this.items.again();
    }

    shortenId(id: string | null | undefined): string {
        if (!id) return '—';
        return id.length > 8 ? id.slice(0, 8) + '…' : id;
    }
}
