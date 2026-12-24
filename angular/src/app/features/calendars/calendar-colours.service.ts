import { Injectable, inject } from '@angular/core';
import { calendarColours } from '@coolms/calendar-client';
import { Observable, defer, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { CalendarsApiService } from './calendars-api.service';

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
        return defer(() => this.api.listCalendars()).pipe(
            map(calendars => new Map(calendars.flatMap(({ id }) => (id ? [[id, { id }] as const] : [])))),
            map(byId => calendarColours([...byId.values()])),
            catchError(() => of(new Map<string, string>())),
        );
    }
}
