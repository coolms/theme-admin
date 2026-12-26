import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { entryDates, localDayKey, shiftDayKey } from '@coolms/calendar-client';
import { ErrorHandlerService } from '@coolms/core-angular';
import { Subject, catchError, map, of, switchMap } from 'rxjs';

import { CalendarsApiService } from './calendars-api.service';
import { type CalendarItemDto } from './calendars.types';

/** A run of days, both ends in it (YYYY-MM-DD). */
export interface DayRange {
    readonly from: string;
    readonly to: string;
}

/** A month as the small calendar names it: its month counted from 0. */
export interface ShownMonth {
    readonly year: number;
    readonly month: number;
}

/** The days of a month, first to last. */
export function daysOfMonth({ year, month }: ShownMonth): DayRange {
    return { from: localDayKey(new Date(year, month, 1)), to: localDayKey(new Date(year, month + 1, 0)) };
}

/** Every day the small calendar can draw for a month: its six weeks, whichever day the person's week starts on. */
export function daysAroundMonth({ year, month }: ShownMonth): DayRange {
    return { from: localDayKey(new Date(year, month, -5)), to: localDayKey(new Date(year, month, 42)) };
}

/**
 * The days something falls on, for the dots of the small calendar: an all-day item on each day it covers, read in its
 * calendar's own zone; a timed one on the day it starts in `zone`, the zone the calendar is shown in. The list beside
 * the small calendar places its items by the same rule, so a day with a dot has a line.
 */
export function daysWithItems(items: readonly CalendarItemDto[], zone: string, calendarZone: string): ReadonlySet<string> {
    return new Set(items.flatMap(item => entryDates(item, zone, calendarZone)));
}

/**
 * The items of one calendar over a run of days, for a component that provides it. Of several asked for one after the
 * other only the last is answered, so a month turned quickly never shows an earlier one's items.
 */
@Injectable()
export class CalendarItemsReader {
    private readonly api = inject(CalendarsApiService);
    private readonly errors = inject(ErrorHandlerService);
    private readonly asked = new Subject<{ readonly slug: string; readonly days: DayRange }>();
    private last: { readonly slug: string; readonly days: DayRange } | null = null;

    /** The items last read; they stay while others are read and when a read fails. */
    readonly items = signal<readonly CalendarItemDto[]>([]);
    readonly loading = signal(true);
    /** Why the last read failed, in words for a person; null when it did not. */
    readonly error = signal<string | null>(null);

    constructor() {
        this.asked.pipe(
            switchMap(({ slug, days }) => this.api.listCalendarItems({
                calendarSlug: slug,
                // Asked in UTC days, wider at both ends: a day begins up to 14 hours before UTC's and ends up to 12
                // after it. What lies outside the days asked for is dropped where the items are placed on days.
                from: `${shiftDayKey(days.from, -1)}T00:00:00.000Z`,
                to: `${shiftDayKey(days.to, 2)}T00:00:00.000Z`,
            }).pipe(
                map(items => ({ items, error: null })),
                catchError((err: unknown) => of({ items: null, error: this.errors.humanize(err) })),
            )),
            takeUntilDestroyed(),
        ).subscribe(({ items, error }) => {
            if (items !== null) this.items.set(items);
            this.error.set(error);
            this.loading.set(false);
        });
    }

    /** Reads the calendar's items over these days. */
    read(slug: string, days: DayRange): void {
        this.last = { slug, days };
        this.loading.set(true);
        this.asked.next(this.last);
    }

    /** Reads the same days again, after a change; what is shown stays until the answer. */
    again(): void {
        if (this.last !== null) this.asked.next(this.last);
    }
}
