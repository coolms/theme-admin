import { Injectable, inject } from '@angular/core';
import { calendarColours } from '@coolms/calendar-client';
import { EMPTY, Observable, defer, of } from 'rxjs';
import { catchError, expand, map, reduce } from 'rxjs/operators';

import { CalendarsApiService } from './calendars-api.service';
import { CalendarDto } from './calendars.types';

/** How many calendars a page of the list asks for: the most the server puts on one. */
const PAGE_SIZE = 200;

/**
 * The colour each calendar's events are drawn in where they have none of their own. A calendar takes it by its place
 * among all the calendars the account may read, so every page of the list is read: part of it would give other colours
 * than the Workspace shows.
 */
@Injectable({ providedIn: 'root' })
export class CalendarColoursService {
    private readonly api = inject(CalendarsApiService);

    /** Each calendar's colour by its id, read anew for each subscriber; none where the list cannot be read. */
    all(): Observable<ReadonlyMap<string, string>> {
        const page = (number: number) => this.api.listCalendarsPage({ page: number, pageSize: PAGE_SIZE });

        return defer(() => page(1)).pipe(
            expand(read => (read.items.length < PAGE_SIZE ? EMPTY : page(read.page + 1))),
            reduce((calendars, read) => [...calendars, ...read.items], [] as CalendarDto[]),
            map(calendars => new Map(calendars.flatMap(({ id }) => (id ? [[id, { id }] as const] : [])))),
            map(byId => calendarColours([...byId.values()])),
            catchError(() => of(new Map<string, string>())),
        );
    }
}
