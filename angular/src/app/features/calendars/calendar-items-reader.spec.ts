import { TestBed } from '@angular/core/testing';
import { localDayKey } from '@coolms/calendar-client';
import { ErrorHandlerService } from '@coolms/core-angular';
import { Subject } from 'rxjs';

import { CalendarItemsReader, daysAroundMonth, daysOfMonth, daysWithItems } from './calendar-items-reader';
import { CalendarsApiService } from './calendars-api.service';
import { type CalendarItemDto } from './calendars.types';

const item = (over: Partial<CalendarItemDto>): CalendarItemDto => ({
    id: 'e1', calendarId: 'cal-1', type: 'event', title: 'Standup', description: null, location: null,
    start: '2026-11-09T08:00:00.000Z', end: null, allDay: false, recurrence: null, color: null,
    visibility: 'default', status: 'confirmed', organizerId: null, originalItemId: null,
    ...over,
});

describe('the days of a month', () => {
    it('are its first to its last', () => {
        expect(daysOfMonth({ year: 2026, month: 10 })).toEqual({ from: '2026-11-01', to: '2026-11-30' });
        expect(daysOfMonth({ year: 2028, month: 1 })).toEqual({ from: '2028-02-01', to: '2028-02-29' });
        expect(daysOfMonth({ year: 2026, month: 11 })).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    });

    it('with those the small calendar draws around them hold its six weeks, whichever day a week starts on', () => {
        for (let month = 0; month < 36; month++) {
            const first = new Date(2026, month, 1);
            const { from, to } = daysAroundMonth({ year: first.getFullYear(), month: first.getMonth() });
            for (const offset of [first.getDay(), (first.getDay() + 6) % 7]) {
                const at = (day: number): string => localDayKey(new Date(first.getFullYear(), first.getMonth(), 1 - offset + day));
                expect(at(0) >= from, `${at(0)} from ${from}`).toBe(true);
                expect(at(41) <= to, `${at(41)} to ${to}`).toBe(true);
            }
        }
    });
});

describe('the days something falls on', () => {
    it('are each day of an all-day item, and the day a timed one starts for the person', () => {
        const days = daysWithItems([
            item({ start: '2026-11-09', end: '2026-11-12', allDay: true }),
            item({ id: 'e2', start: '2026-11-20T20:00:00.000Z' }),
        ], 'Asia/Tokyo', 'Europe/Minsk');
        expect([...days].sort()).toEqual(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-21']);
    });

    it('are none without items', () => {
        expect(daysWithItems([], 'UTC', 'UTC').size).toBe(0);
    });
});

describe('CalendarItemsReader', () => {
    let asked: { opts: { calendarSlug?: string; from?: string; to?: string }; answer: Subject<CalendarItemDto[]> }[];
    let reader: CalendarItemsReader;

    beforeEach(() => {
        asked = [];
        TestBed.configureTestingModule({
            providers: [
                CalendarItemsReader,
                { provide: CalendarsApiService, useValue: {
                    listCalendarItems: (opts: { calendarSlug?: string; from?: string; to?: string }) => {
                        const answer = new Subject<CalendarItemDto[]>();
                        asked.push({ opts, answer });
                        return answer;
                    },
                } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'It could not be read.' } },
            ],
        });
        reader = TestBed.inject(CalendarItemsReader);
    });

    const say = (which: number, items: CalendarItemDto[]): void => {
        asked[which].answer.next(items);
        asked[which].answer.complete();
    };

    it('asks for the days in every zone: from the furthest east to the furthest west', () => {
        reader.read('personal-1', { from: '2026-11-01', to: '2026-11-30' });
        const { calendarSlug, from, to } = asked[0].opts;
        expect(calendarSlug).toBe('personal-1');
        // 1 November begins in Kiritimati (UTC+14) at 10:00 on 31 October; 30 November ends in UTC-12 at 12:00 on 1 December.
        expect(Date.parse(from!)).toBeLessThanOrEqual(Date.parse('2026-10-31T10:00:00Z'));
        expect(Date.parse(to!)).toBeGreaterThanOrEqual(Date.parse('2026-12-01T12:00:00Z'));
    });

    it('shows the days asked for last, whichever answer comes last', () => {
        reader.read('personal-1', { from: '2026-10-01', to: '2026-10-31' });
        reader.read('personal-1', { from: '2026-11-01', to: '2026-11-30' });
        say(1, [item({ id: 'november' })]);
        say(0, [item({ id: 'october' })]);
        expect(reader.items().map(i => i.id)).toEqual(['november']);
        expect(reader.loading()).toBe(false);
    });

    it('keeps what it has when a read fails, says why, and reads on', () => {
        reader.read('personal-1', { from: '2026-11-01', to: '2026-11-30' });
        say(0, [item({})]);
        reader.again();
        expect(reader.loading(), 'what is shown stays while the same days are read again').toBe(false);
        asked[1].answer.error(new Error('down'));
        expect(reader.items().length).toBe(1);
        expect(reader.error()).toBe('It could not be read.');

        reader.again();
        expect(asked[2].opts).toEqual(asked[0].opts);
        say(2, []);
        expect(reader.items()).toEqual([]);
        expect(reader.error()).toBeNull();
    });

    it('reads nothing again before it was asked for any days', () => {
        reader.again();
        expect(asked.length).toBe(0);
    });
});
