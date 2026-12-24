import { TestBed } from '@angular/core/testing';
import { calendarColours } from '@coolms/calendar-client';
import { of, throwError } from 'rxjs';

import { CalendarColoursService } from './calendar-colours.service';
import { CalendarsApiService } from './calendars-api.service';

/** The colours come from every calendar the account may read, since a calendar's place among them decides its colour. */
describe('the calendars\' colours', () => {
    const CALENDARS = Array.from({ length: 203 }, (_, at) => ({ id: `cal-${String(at).padStart(3, '0')}` }));

    const read = (listCalendars: unknown): ReadonlyMap<string, string> | undefined => {
        TestBed.configureTestingModule({ providers: [{ provide: CalendarsApiService, useValue: { listCalendars } }] });
        let colours: ReadonlyMap<string, string> | undefined;
        TestBed.inject(CalendarColoursService).all().subscribe(all => (colours = all));
        return colours;
    };

    it('are taken among all of them, whatever their order in the list', () => {
        // The newest first, as a list can come: its end holds the oldest, which take the first places.
        const listed = [...CALENDARS].reverse();
        const colours = read(() => of(listed))!;

        expect(colours.size).toBe(203);
        expect([...colours].sort()).toEqual([...calendarColours(CALENDARS)].sort());
        // The first page alone would give the same calendar another colour.
        expect(calendarColours(listed.slice(0, 200)).get('cal-003')).not.toBe(colours.get('cal-003'));
    });

    it('a list that cannot be read gives none, and fails nothing', () => {
        expect(read(() => throwError(() => new Error('refused')))?.size).toBe(0);
    });
});
