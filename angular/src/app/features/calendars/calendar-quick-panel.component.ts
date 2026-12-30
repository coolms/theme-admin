import { Dialog } from '@angular/cdk/dialog';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { EMPTY, catchError, distinctUntilChanged, filter, map, switchMap } from 'rxjs';

import { CalendarDto, CalendarItemDto } from './calendars.types';
import { CalendarColoursService } from './calendar-colours.service';
import {
    CalendarItemsReader,
    type DayRange,
    type ShownMonth,
    daysAroundMonth,
    daysOfMonth,
    daysWithItems,
} from './calendar-items-reader';
import { CalendarLiveEventsService } from './calendar-live-events.service';
import { CalendarsApiService } from './calendars-api.service';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DateTimeFormatService, DrawerService, ToastService, UserCalendarPreferencesService } from '@coolms/ui-angular';
import {
    CalendarEventEditorComponent,
    CalendarEventEditorData,
    CalendarEventEditorResult,
} from './calendar-event-editor.component';
import {
    agendaDays,
    calendarDaysBetween,
    calendarZone,
    instantOfWall,
    localDateOf,
    localDayKey,
    shiftDayKey,
    utcDayOf,
    weekdayName,
    writtenDayMonth,
} from '@coolms/calendar-client';
import { MiniCalendarComponent } from './mini-calendar.component';

interface DayBucket {
    readonly key:    string;     // YYYY-MM-DD
    readonly date:   Date;
    readonly label:  string;     // "Today, 30.05" / "Tomorrow, 31.05" / "Mon, 01.06"
    readonly items:  CalendarItemDto[];
}

/** The list's days, from today, before the person chooses a day or turns the month. */
const LOOKAHEAD_DAYS = 14;

/** What the list shows: the next days until the person touches the small calendar, then what they chose there. */
type Shown = { readonly kind: 'upcoming' } | { readonly kind: 'month' } | { readonly kind: 'day'; readonly day: string };

/**
 * -- Calendar quick panel rendered in the global right-side
 * drawer. Opened from the topbar calendar icon (-era component
 * `CalendarQuickAccessComponent` now opens this instead of navigating).
 *
 * Layout, top-down:
 *  - Header: title, open-full link, close button (drawer-owned)
 *  - Mini-calendar (reuses MiniCalendarComponent -- same widget the
 *    full Calendar Detail sidebar uses), a dot on each day with events
 *  - Events list, grouped by day: the day clicked in the mini-calendar, or
 *    the month turned to; the next 14 days until the person touches it.
 *    The PERSON's days and clock, through DateTimeFormatService (the profile's
 *    timezone and 12h/24h choice), not the browser's
 *  - Footer: "+ New event" CTA
 *
 * Data source: ApiService.listCalendarItems({ calendarSlug, from, to }).
 * Clicking an event opens the same event editor modal the full
 * calendar page uses. There is no main-grid coupling here.
 */
@Component({
    selector: 'app-calendar-quick-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MiniCalendarComponent],
    providers: [CalendarItemsReader],
    template: `
        <div class="qp">
            <header class="qp__head">
                <button type="button" class="link-btn" (click)="openFullLayout()"
                        title="Open full calendar">
                    <i class="bi bi-box-arrow-up-right"></i>
                    <span>Open full</span>
                </button>
            </header>

            <div class="qp__mini">
                <app-mini-calendar
                    [selectedDate]="selectedDate()"
                    [marked]="marked()"
                    (monthChange)="onMiniMonthChange($event)"
                    (dateSelect)="onMiniDateSelect($event)" />
            </div>

            <div class="qp__list">
                @if (loading()) {
                    <p class="status">Loading events…</p>
                } @else if (error()) {
                    <p class="status status--error">{{ error() }}</p>
                } @else if (buckets().length === 0) {
                    <div class="empty">
                        <i class="bi bi-calendar-x"></i>
                        <p>{{ nothing() }}</p>
                    </div>
                } @else {
                    @for (bucket of buckets(); track bucket.key) {
                        <section class="day">
                            <h3 class="day__title">{{ bucket.label }}</h3>
                            <ul class="day__items">
                                @for (item of bucket.items; track item.id) {
                                    <li class="ev"
                                        [class.ev--cancelled]="item.status === 'cancelled'"
                                        [class.ev--tentative]="item.status === 'tentative'"
                                        (click)="openEditor(item)">
                                        <span class="ev__dot"
                                              [style.background]="item.color || calendarColor()"></span>
                                        <span class="ev__title">{{ item.title }}</span>
                                        <span class="ev__time">{{ formatTime(item) }}</span>
                                    </li>
                                }
                            </ul>
                        </section>
                    }
                    @if (shown().kind === 'upcoming') {
                        <p class="horizon">
                            Showing events through {{ horizonLabel() }}
                        </p>
                    }
                }
            </div>

            <footer class="qp__foot">
                <button type="button" class="cms-btn cms-btn-primary"
                        [disabled]="!canEdit()"
                        (click)="openNewEvent()">
                    <i class="bi bi-plus-lg"></i> New event
                </button>
            </footer>
        </div>
    `,
    styles: [`
        :host { display: block; height: 100%; }
        .qp {
            display: flex;
            flex-direction: column;
            height: 100%;
            gap: 10px;
            font-size: .85rem;
        }
        .qp__head {
            display: flex;
            justify-content: flex-end;
            align-items: center;
            padding-bottom: 4px;
            border-bottom: 1px solid var(--cms-border, #e5e7eb);
        }
        .link-btn {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            border: 0;
            background: transparent;
            /*  TEXT, so it takes the ink tier. The raw accent measured 2.03
               on --cms-surface in light theme -- below even the 3:1 that
               applies to glyphs. --cms-accent-text is 7.20 light / 9.59 dark.
               No literal fallback: unlike --cms-accent this token differs
               between themes, so any single literal would disagree with one. */
            color: var(--cms-accent-text);
            font-size: .8rem;
            cursor: pointer;
            padding: 4px 6px;
            border-radius: var(--cms-radius-sm, 4px);
        }
        .link-btn:hover { background: var(--cms-info-light); }

        .qp__mini { flex-shrink: 0; }

        .qp__list {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 12px;
            padding-right: 4px;
        }
        .qp__foot {
            flex-shrink: 0;
            padding-top: 6px;
            border-top: 1px solid var(--cms-border, #e5e7eb);
            display: flex;
            justify-content: stretch;
        }

        .status { color: var(--cms-text-muted, #4b5563); padding: 8px 4px; margin: 0; }
        .status--error { color: var(--cms-danger, #b91c1c); }

        .empty {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            padding: 24px 12px;
            color: var(--cms-text-muted, #4b5563);
            text-align: center;
        }
        .empty i { font-size: 1.6rem; }
        .empty p { margin: 0; font-size: .8rem; }

        .day { display: flex; flex-direction: column; gap: 4px; }
        .day__title {
            margin: 0;
            font-size: .72rem;
            font-weight: 600;
            color: var(--cms-text-muted, #4b5563);
            text-transform: uppercase;
            letter-spacing: .03em;
            padding: 2px 0;
            position: sticky;
            top: 0;
            background: var(--cms-surface, #fff);
            z-index: 1;
        }
        .day__items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }

        .ev {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 5px 6px;
            border-radius: var(--cms-radius-sm, 4px);
            cursor: pointer;
            transition: background .1s;
        }
        .ev:hover { background: var(--cms-surface-muted); }
        .ev--cancelled .ev__title { text-decoration: line-through; opacity: .6; }
        .ev--tentative { opacity: .8; font-style: italic; }
        .ev__dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            flex-shrink: 0;
            background: var(--cms-accent, #F5A623);
        }
        .ev__title {
            flex: 1;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: .8rem;
            color: var(--cms-text);
        }
        .ev__time {
            flex-shrink: 0;
            font-size: .72rem;
            color: var(--cms-text-muted, #4b5563);
            font-variant-numeric: tabular-nums;
        }
        .horizon {
            margin: 8px 0 0;
            text-align: center;
            font-size: .7rem;
            color: var(--cms-text-muted, #4b5563);
            font-style: italic;
        }
    `],
})
export class CalendarQuickPanelComponent {
    /** Slug of the personal calendar to drive the list. */
    personalCalendarSlug = input.required<string>();

    /** Whether the current user can create events in this calendar. Defaults to true
     *  (the personal calendar is always editable by its owner -- the topbar wires
     *  this for the current user). The drawer renders this panel without knowing
     *  about the calendar's owner so we trust the caller. */
    canEdit = input<boolean>(true);
    private readonly calendarsApi = inject(CalendarsApiService);
    private readonly dialog     = inject(Dialog);
    private readonly toast      = inject(ToastService);
    private readonly errors     = inject(ErrorHandlerService);
    private readonly drawer     = inject(DrawerService);
    private readonly router     = inject(Router);
    private readonly dtf        = inject(DateTimeFormatService);
    private readonly userPrefs = inject(UserCalendarPreferencesService);
    private readonly liveEvents = inject(CalendarLiveEventsService);
    /** The events of the month shown, and of the days the list shows. */
    private readonly reader     = inject(CalendarItemsReader);
    private readonly destroyRef = inject(DestroyRef);

    /** The calendar the list shows: its zone places all-day items and seeds a new event. Loaded once per slug. */
    readonly calendar = signal<CalendarDto | null>(null);
    private readonly colours = toSignal(inject(CalendarColoursService).all());
    /** What an event with no colour of its own is marked in: its calendar's, the accent until that is read. */
    readonly calendarColor = computed(() => this.colours()?.get(this.calendar()?.id ?? '') ?? 'var(--cms-accent, #F5A623)');
    private readonly calendarError = signal<string | null>(null);
    readonly loading = computed(() =>
        this.reader.loading() || (this.calendar() === null && this.calendarError() === null));
    readonly error   = computed(() => this.calendarError() ?? this.reader.error());

    readonly shown = signal<Shown>({ kind: 'upcoming' });
    /** The month the mini-calendar shows. It opens on the PERSON's: the one today falls in for the profile's timezone. */
    private readonly month = signal<ShownMonth>(monthOf(this.today()));
    /** The day clicked, as the browser-local Date the mini-calendar speaks (only its Y-M-D is read); null when none is. */
    readonly selectedDate = computed<Date | null>(() => {
        const shown = this.shown();
        return shown.kind === 'day' ? localDateOf(shown.day) : null;
    });

    /** The days the list shows. */
    private readonly listed = computed<DayRange>(() => {
        const shown = this.shown();
        if (shown.kind === 'day') return { from: shown.day, to: shown.day };
        if (shown.kind === 'month') return daysOfMonth(this.month());
        const today = this.today();
        return { from: today, to: shiftDayKey(today, LOOKAHEAD_DAYS - 1) };
    });

    /** The days read: the whole month shown, for its dots, and the list's own where they reach past it. */
    private readonly days = computed<DayRange>(() => {
        const around = daysAroundMonth(this.month());
        const listed = this.listed();
        return {
            from: listed.from < around.from ? listed.from : around.from,
            to:   listed.to > around.to ? listed.to : around.to,
        };
    }, { equal: (a, b) => a.from === b.from && a.to === b.to });

    /** The zone days are read in: the person's, from their profile, whichever zone the browser sits in. */
    private readonly zone = computed(() => calendarZone({ tz: this.userPrefs.tz() }, { tz: this.calendar()?.tz }));

    /** The days something falls on, a dot each in the mini-calendar. */
    readonly marked = computed<ReadonlySet<string>>(() => {
        const calendar = this.calendar();
        return calendar === null ? new Set() : daysWithItems(this.reader.items(), this.zone(), calendar.tz ?? 'UTC');
    });

    /**
     * The agenda of the days shown, as the web calendar lists it: a timed item on the day it starts in the zone the
     * calendar is shown in, so the heading agrees with the clock printed beside it; an all-day item on each day it
     * covers, read in the calendar's own zone, so a person west of it does not see it a day early. All-day items first,
     * then by start.
     */
    readonly buckets = computed<DayBucket[]>(() => {
        const calendar = this.calendar();
        if (calendar === null) return [];
        const own   = calendar.tz ?? 'UTC';
        const today = this.today();
        const { from, to } = this.listed();
        return agendaDays(this.reader.items(), from, calendarDaysBetween(from, to) + 1, this.zone(), () => own).map(day => ({
            key:   day.date,
            date:  localDateOf(day.date),
            label: this.dayLabel(day.date, today),
            items: [...day.items],
        }));
    });

    readonly horizonLabel = computed(() => this.dayMonth(this.listed().to));

    /** What the list says when nothing falls on the days it shows: it names them. */
    readonly nothing = computed(() => {
        const shown = this.shown();
        const named = (key: string, parts: Intl.DateTimeFormatOptions): string =>
            utcDayOf(key).toLocaleDateString(this.userPrefs.language(), { ...parts, timeZone: 'UTC' });
        if (shown.kind === 'upcoming') return `No events in the next ${LOOKAHEAD_DAYS} days.`;
        if (shown.kind === 'month') return `No events in ${named(this.listed().from, { month: 'long', year: 'numeric' })}.`;
        if (shown.day === this.today()) return 'No events today.';
        return `No events on ${named(shown.day, { weekday: 'long' })}, ${this.dayMonth(shown.day)}.`;
    });

    constructor() {
        toObservable(this.personalCalendarSlug).pipe(
            switchMap(slug => {
                this.calendar.set(null);
                this.calendarError.set(null);
                return slug === '' ? EMPTY : this.calendarsApi.getCalendar(slug).pipe(catchError((err: unknown) => {
                    this.calendarError.set(this.errors.humanize(err));
                    return EMPTY;
                }));
            }),
            takeUntilDestroyed(),
        ).subscribe(calendar => this.calendar.set(calendar));

        effect(() => {
            const slug = this.personalCalendarSlug();
            const days = this.days();
            if (slug !== '') untracked(() => this.reader.read(slug, days));
        });

        // An event made, moved or deleted anywhere, in this calendar: the dots and the list follow while the panel is open.
        toObservable(this.calendar).pipe(
            map(calendar => calendar?.id ?? null),
            distinctUntilChanged(),
            switchMap(id => (id === null ? EMPTY : this.liveEvents.watchItems(id))),
            takeUntilDestroyed(),
        ).subscribe({ next: () => this.reader.again(), error: () => { /* no live channel: a change made here still counts */ } });
    }

    /** The PERSON's today: the calendar day now falls on in the profile's timezone. */
    private today(): string {
        return this.dtf.dayKey(new Date().toISOString());
    }

    /** A day clicked: the list shows that day. */
    onMiniDateSelect(d: Date): void {
        this.shown.set({ kind: 'day', day: localDayKey(d) });
    }

    /** The month turned to: the list shows it, whole. */
    onMiniMonthChange(month: ShownMonth): void {
        this.month.set(month);
        this.shown.set({ kind: 'month' });
    }

    openEditor(item: CalendarItemDto): void {
        this.calendarsApi.getCalendarItem(item.originalItemId ?? item.id).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: fullItem => this.openEditorModal({
                mode: 'edit',
                calendarId: fullItem.calendarId,
                calendarTz: this.calendar()?.tz ?? 'UTC',
                item: fullItem,
                canEdit: this.canEdit(),
            }),
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
    }

    openNewEvent(): void {
        // The calendar comes with the list; asked for here only before the list has loaded. Its zone anchors a repeat
        // rule chosen in the editor.
        const open = (calendar: CalendarDto): void => this.openEditorModal({
            mode: 'create',
            calendarId: calendar.id ?? '',
            calendarTz: calendar.tz ?? 'UTC',
            defaultStart: this.newEventStart().toISOString(),
        });
        const known = this.calendar();
        if (known !== null) {
            open(known);
            return;
        }
        this.calendarsApi.getCalendar(this.personalCalendarSlug()).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: open,
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
    }

    /** Where a new event starts: the day clicked, else today, or the first of a month turned to that does not hold it. */
    private newEventStart(): Date {
        const { from, to } = this.listed();
        const today = this.today();
        const day = today < from || today > to ? from : today;
        return instantOfWall(utcDayOf(day).getTime(), this.zone());
    }

    private openEditorModal(data: CalendarEventEditorData): void {
        this.dialog.open<CalendarEventEditorResult>(CalendarEventEditorComponent, {
            data,
            backdropClass: 'cdk-overlay-dark-backdrop',
        }).closed.pipe(
            filter((r): r is CalendarEventEditorResult => Boolean(r)),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(result => {
            if (result.action !== 'cancelled') {
                // Refetch from the API to pick up the new/edited/deleted row.
                this.reader.again();
            }
        });
    }

    /** Open the full calendar layout in the main content area and close the drawer. */
    openFullLayout(): void {
        const slug = this.personalCalendarSlug();
        if (!slug) return;
        this.drawer.close();
        void this.router.navigate(['/calendars', slug]);
    }

    /**
     * The event's clock through the estate's formatter: the profile's
     * timezone and 12h/24h choice, presented the way every other surface
     * presents a time. The panel used to feed those two preferences into
     * `toLocaleTimeString(undefined, ...)`, which still left the rendering to
     * the BROWSER's locale.
     */
    formatTime(item: CalendarItemDto): string {
        return item.allDay ? 'All day' : this.dtf.time(item.start);
    }

    /** A day without its year, in the person's date format: "10.03", "Mar 10". */
    private dayMonth(key: string): string {
        return writtenDayMonth(key, this.userPrefs.dateFormat(), this.userPrefs.language());
    }

    /** "Today, 10.03" / "Tomorrow, 11.03" / "Mon, 12.03" -- days of the person's calendar. */
    private dayLabel(key: string, today: string): string {
        const days = calendarDaysBetween(today, key);
        const md   = this.dayMonth(key);
        if (days === 0) return `Today, ${md}`;
        if (days === 1) return `Tomorrow, ${md}`;
        return `${weekdayName(key, this.userPrefs.language())}, ${md}`;
    }
}

/** The month a day (YYYY-MM-DD) lies in. */
function monthOf(day: string): ShownMonth {
    const date = localDateOf(day);
    return { year: date.getFullYear(), month: date.getMonth() };
}
