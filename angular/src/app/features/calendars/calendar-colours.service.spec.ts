import { TestBed } from '@angular/core/testing';
import { calendarColours } from '@coolms/calendar-client';
import { of, throwError } from 'rxjs';

import { CalendarColoursService } from './calendar-colours.service';
import { CalendarsApiService } from './calendars-api.service';

/** The colours come from every calendar the account may read, since a calendar's place among them decides its colour. */
describe('the calendars\' colours', () => {
    const CALENDARS = Array.from({ length: 203 }, (_, at) => ({ id: `cal-${String(at).padStart(3, '0')}` }));

    const read = (listCalendarsPage: unknown): ReadonlyMap<string, string> | undefined => {
        TestBed.configureTestingModule({ providers: [{ provide: CalendarsApiService, useValue: { listCalendarsPage } }] });
        let colours: ReadonlyMap<string, string> | undefined;
        TestBed.inject(CalendarColoursService).all().subscribe(all => (colours = all));
        return colours;
    };

    it('are taken among all of them, whichever page each is on', () => {
        // The newest first, as a list can come: the last page holds the oldest, which take the first places.
        const listed = [...CALENDARS].reverse();
        const pages = vi.fn(({ page, pageSize }: { page: number; pageSize: number }) =>
            of({ items: listed.slice((page - 1) * pageSize, page * pageSize), totalItems: listed.length, page, pageSize }));
        const colours = read(pages)!;

        expect(pages).toHaveBeenCalledTimes(2);
        expect(colours.size).toBe(203);
        expect([...colours].sort()).toEqual([...calendarColours(CALENDARS)].sort());
        // The first page alone would give the same calendar another colour.
        expect(calendarColours(listed.slice(0, 200)).get('cal-003')).not.toBe(colours.get('cal-003'));
    });

    it('a list that cannot be read gives none, and fails nothing', () => {
        expect(read(() => throwError(() => new Error('refused')))?.size).toBe(0);
    });
});
