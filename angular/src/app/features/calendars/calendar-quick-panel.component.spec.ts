import { Dialog } from '@angular/cdk/dialog';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorHandlerService } from '@coolms/core-angular';
import { DrawerService, ToastService, UserCalendarPreferencesService } from '@coolms/ui-angular';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';

import { type CalendarDto, type CalendarItemDto } from './calendars.types';
import { CalendarLiveEventsService } from './calendar-live-events.service';
import { CalendarsApiService } from './calendars-api.service';
import { CalendarQuickPanelComponent } from './calendar-quick-panel.component';

/**
 * The quick panel lists an event under a DAY and beside a CLOCK, and both have
 * to be the PERSON's: the profile's timezone for the day and the clock, the
 * profile's 12h/24h choice for the clock. The panel used to bucket by the
 * browser's calendar day and render the clock through the browser's locale.
 *
 * Each case also asserts the browser's own rendering DIFFERS -- without that
 * a case is vacuous on a machine already in the profile's zone, satisfied by
 * the very behaviour it exists to reject.
 */
describe('CalendarQuickPanelComponent', () => {
    /** Deliberately not the container's zone, so a browser-zone render cannot pass. */
    const PROFILE_TZ = 'Asia/Tokyo';

    /** 16:00 UTC on Sunday 10 March 2030 is 01:00 on Monday 11 March in Tokyo. */
    const ISO = '2030-03-10T16:00:00.000Z';

    const item = (over: Partial<CalendarItemDto> = {}): CalendarItemDto => ({
        id: 'e1', calendarId: 'cal-1', type: 'event', title: 'Standup', description: null, location: null,
        start: ISO, end: null, allDay: false, recurrence: null, color: null,
        visibility: 'default', status: 'confirmed', organizerId: null, originalItemId: null,
        ...over,
    });

    /**
     * The calendar's own zone, east of the person's: midnight there is the evening before in Tokyo, so an all-day item
     * read in the person's zone lands a day early.
     */
    const CALENDAR_TZ = 'Pacific/Auckland';

    let fixture: ComponentFixture<CalendarQuickPanelComponent>;
    let rows: CalendarItemDto[];
    let asked: { from: string; to: string }[];
    let changed: Subject<void>;
    let opened: { defaultStart?: string }[];
    let dateFormat = 'yyyy-MM-dd';
    const calendar = { id: 'cal-1', slug: 'personal-1', tz: CALENDAR_TZ } as CalendarDto;

    const texts = (selector: string): string[] =>
        [...(fixture.nativeElement as HTMLElement).querySelectorAll(selector)]
            .map(el => (el.textContent ?? '').trim());

    beforeEach(() => {
        rows = [item()];
        asked = [];
        changed = new Subject();
        opened = [];
        // Noon of Sunday 10 March in Tokyo: the same day for the browser.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2030-03-10T03:00:00.000Z'));
        TestBed.configureTestingModule({
            imports: [CalendarQuickPanelComponent],
            providers: [
                { provide: CalendarsApiService, useValue: {
                    listCalendarItems: (opts: { from: string; to: string }) => {
                        asked.push(opts);
                        return of(rows);
                    },
                    getCalendar: () => of(calendar),
                } },
                { provide: CalendarLiveEventsService, useValue: { watchItems: () => changed } },
                { provide: Dialog, useValue: { open: (_: unknown, config: { data: { defaultStart?: string } }) => {
                    opened.push(config.data);
                    return { closed: of(undefined) };
                } } },
                { provide: ToastService, useValue: { error: () => undefined } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                { provide: DrawerService, useValue: { close: () => undefined } },
                { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
                // The profile this person actually has: 24h, and a timezone
                // that is NOT the browser's. Both halves matter -- the old
                // code took the browser's day AND the browser's locale.
                {
                    provide:  UserCalendarPreferencesService,
                    useValue: {
                        ensureLoaded: () => undefined,
                        tz:           () => PROFILE_TZ,
                        dateFormat:   () => dateFormat,
                        timeFormat:   () => '24h',
                        language:     () => 'en',
                        weekStart:    () => 'monday',
                    },
                },
            ],
        });

        fixture = TestBed.createComponent(CalendarQuickPanelComponent);
        fixture.componentRef.setInput('personalCalendarSlug', 'personal-1');
    });

    afterEach(() => {
        vi.useRealTimers();
        dateFormat = 'yyyy-MM-dd';
    });

    const settle = (): void => {
        fixture.detectChanges();
        fixture.detectChanges();
    };
    const press = (selector: string): void => {
        (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector)!.click();
        settle();
    };
    const dotted = (): string[] => [...(fixture.nativeElement as HTMLElement).querySelectorAll('.cell__dot')]
        .map(dot => dot.closest('[data-date]')!.getAttribute('data-date')!);

    /** What the panel did before: the browser's day for the bucket, the browser's locale for the clock. */
    const browserWould = () => ({
        day:   new Date(ISO).getDate(),
        clock: new Date(ISO).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });

    it('files the event under the PROFILE\'s day and prints the PROFILE\'s clock, not the browser\'s', () => {
        // It opens on Sunday the 10th, the browser's own day for the instant.
        settle();

        expect(browserWould().day, 'this spec is vacuous unless the browser puts the instant on another day')
            
            .not.toBe(11);
        expect(browserWould().clock, 'this spec is vacuous unless the browser renders the clock differently')
            
            .not.toBe('01:00');

        const headings = texts('.day__title');
        expect(headings.length).toBe(1);
        expect(headings[0]).toContain('11');
        expect(headings[0]).not.toContain('10');
        expect(headings[0]).toMatch(/^Tomorrow, /);

        expect(texts('.ev__time')).toEqual(['01:00']);
        expect(texts('.horizon')[0]).toContain('23'); // 10 March + 13 days
    });

    it.each([
        ['yyyy-MM-dd', '03-11', '03-23'], ['dd.MM.yyyy', '11.03', '23.03'], ['MM/dd/yyyy', '03/11', '03/23'], ['d MMM yyyy', '11 Mar', '23 Mar'],
    ])('writes its days in the format the person chose: %s', (chosen, tomorrow, last) => {
        dateFormat = chosen;
        settle();
        expect(texts('.day__title')).toEqual([`Tomorrow, ${tomorrow}`]);
        expect(texts('.horizon')[0]).toMatch(new RegExp(`${last.replaceAll('.', '\\.')}$`));
    });

    it('keeps an event that is already today for the person while still yesterday for the browser', () => {
        // Monday the 11th, the person's day for the instant, clicked. A window that begins at the BROWSER's
        // midnight of the 11th, which the instant precedes, loses the event.
        settle();
        press('[data-date="2030-03-11"]');

        expect(browserWould().day, 'this spec is vacuous unless the browser puts the instant on another day')
            
            .not.toBe(11);

        expect(texts('.day__title').length).toBe(1);
        expect(texts('.ev__title')).toEqual(['Standup']);
        expect(texts('.empty').length).toBe(0);
    });

    it('drops an event that is already past the horizon for the person', () => {
        // The last of 14 days from Sunday the 10th is Saturday the 23rd: 14:00 UTC on it is 23:00 in Tokyo, two
        // hours later it is the 24th there, one day out.
        rows = [item({ title: 'In', start: '2030-03-23T14:00:00.000Z' }), item({ id: 'e2', title: 'Out', start: '2030-03-23T16:00:00.000Z' })];
        settle();

        expect(texts('.ev__title')).toEqual(['In']);
        expect(dotted(), 'the small calendar marks its whole month').toEqual(['2030-03-23', '2030-03-24']);
    });

    it('lists an all-day item on its day in the calendar\u2019s zone, not a day early in the person\u2019s', () => {
        // Midnight of Tuesday 12 March in Auckland (UTC+13) is 11:00 UTC on the 11th, 20:00 on the 11th in Tokyo.
        const midnight = '2030-03-11T11:00:00.000Z';
        rows = [item({ id: 'a1', title: 'Away', start: midnight, end: '2030-03-12T11:00:00.000Z', allDay: true })];
        settle();

        const inPersonZone = new Intl.DateTimeFormat('en-CA', { timeZone: PROFILE_TZ, day: 'numeric' }).format(new Date(midnight));
        expect(inPersonZone, 'this case is vacuous unless the person\u2019s zone puts the midnight on another day').toBe('11');

        const headings = texts('.day__title');
        expect(headings.length).toBe(1);
        expect(headings[0]).toContain('12');
        expect(headings[0]).not.toContain('11');
        expect(texts('.ev__time')).toEqual(['All day']);
    });

    it('lists an all-day item of several days on each of its days, all-day items before timed ones', () => {
        rows = [
            item({ id: 't1', title: 'Standup', start: '2030-03-12T00:00:00.000Z' }),
            item({ id: 'a2', title: 'Conference', start: '2030-03-12', end: '2030-03-14', allDay: true }),
        ];
        settle();

        const headings = texts('.day__title');
        expect(headings.length).toBe(2);
        expect(headings[0]).toContain('12');
        expect(headings[1]).toContain('13');
        expect(texts('.ev__title')).toEqual(['Conference', 'Standup', 'Conference']);
    });

    it('lists the month turned to, whole, and marks its days', () => {
        settle();
        rows = [
            item({ id: 'a3', title: 'Trade fair', start: '2030-02-05', end: '2030-02-08', allDay: true }),
            item({ id: 't3', title: 'Review', start: '2030-02-27T01:00:00.000Z' }),
            // Seen in February's grid, no day of February.
            item({ id: 't4', title: 'Next month', start: '2030-03-02T01:00:00.000Z' }),
        ];
        press('[aria-label="Previous month"]');

        expect(texts('.ev__title')).toEqual(['Trade fair', 'Trade fair', 'Trade fair', 'Review']);
        expect(texts('.day__title')).toEqual(['Tue, 02-05', 'Wed, 02-06', 'Thu, 02-07', 'Wed, 02-27']);
        expect(dotted()).toEqual(['2030-02-05', '2030-02-06', '2030-02-07', '2030-02-27', '2030-03-02']);
        expect(texts('.horizon'), 'the line on the next days belongs to the start alone').toEqual([]);
    });

    it('lists the day clicked and nothing else, without reading the month again', () => {
        rows = [item({ title: 'Monday' }), item({ id: 'e2', title: 'Tuesday', start: '2030-03-12T01:00:00.000Z' })];
        settle();
        expect(texts('.ev__title')).toEqual(['Monday', 'Tuesday']);
        const reads = asked.length;

        press('[data-date="2030-03-12"]');
        expect(texts('.ev__title')).toEqual(['Tuesday']);
        expect(texts('.horizon')).toEqual([]);
        expect((fixture.nativeElement as HTMLElement).querySelector('.cell--selected')!.getAttribute('data-date')).toBe('2030-03-12');
        expect(asked.length).toBe(reads);

        press('[aria-label="Next month"]');
        expect((fixture.nativeElement as HTMLElement).querySelector('.cell--selected'), 'a month turned to has no day chosen').toBeNull();
    });

    it('names the days it shows when nothing falls on them', () => {
        rows = [];
        settle();
        expect(texts('.empty p')).toEqual(['No events in the next 14 days.']);
        press('[data-date="2030-03-10"]');
        expect(texts('.empty p')).toEqual(['No events today.']);
        press('[data-date="2030-03-15"]');
        expect(texts('.empty p')).toEqual(['No events on Friday, 03-15.']);
        press('[aria-label="Next month"]');
        expect(texts('.empty p')).toEqual(['No events in April 2030.']);
    });

    it('starts a new event on the day shown: the one clicked, today, or the first of another month', () => {
        const start = (): string | undefined => {
            fixture.componentInstance.openNewEvent();
            return opened.at(-1)?.defaultStart;
        };
        settle();
        // Midnight in Tokyo is 15:00 UTC the day before.
        expect(start()).toBe('2030-03-09T15:00:00.000Z');
        press('[data-date="2030-03-15"]');
        expect(start()).toBe('2030-03-14T15:00:00.000Z');
        press('[aria-label="Next month"]');
        expect(start()).toBe('2030-03-31T15:00:00.000Z');
        press('[aria-label="Previous month"]');
        expect(start(), 'the month of today starts at today').toBe('2030-03-09T15:00:00.000Z');
    });

    it('shows an event made elsewhere while it is open', () => {
        rows = [];
        settle();
        expect(dotted()).toEqual([]);

        rows = [item()];
        changed.next();
        settle();
        expect(dotted()).toEqual(['2030-03-11']);
        expect(texts('.ev__title')).toEqual(['Standup']);
    });
});
