import { Component, NO_ERRORS_SCHEMA, input, output } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { type CalendarView } from '@coolms/calendar-client';
import { ConfigService, ErrorHandlerService } from '@coolms/core-angular';
import {
    ConfirmDialogService,
    LayoutActionsService,
    PageTitleService,
    ToastService,
    UserCalendarPreferencesService,
} from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';

import { CalendarDetailPageComponent } from './calendar-detail.page';
import { CalendarLiveEventsService } from './calendar-live-events.service';
import { CalendarViewChoiceService } from './calendar-view-choice.service';
import { CalendarsApiService } from './calendars-api.service';
import { type CalendarDto, type CalendarItemDto } from './calendars.types';
import { MiniCalendarComponent } from './mini-calendar.component';

/** The big calendar as the page sees it: the view it is built with, and the period it says it shows. */
@Component({ selector: 'app-calendar-events-card', template: '' })
class EventsCardStub {
    readonly calendar = input<CalendarDto>();
    readonly canEdit = input<boolean>();
    readonly initialView = input<CalendarView>();
    readonly viewRangeChanged = output<{ start: Date; end: Date; currentStart: Date; currentEnd: Date; viewType: CalendarView }>();
    readonly eventsChanged = output<void>();
    readonly went: string[] = [];
    changeView(view: string): void { this.went.push(view); }
    gotoDate(day: string): void { this.went.push(day); }
}

/** The panel of settings beside it, closed here: the page hands it two functions, by names only a known input may have. */
@Component({ selector: 'app-calendar-settings-side-panel', template: '' })
class SettingsPanelStub {
    readonly onCalendarChanged = input<unknown>();
    readonly onRulesChanged = input<unknown>();
}

describe('CalendarDetailPageComponent', () => {
    let fixture: ComponentFixture<CalendarDetailPageComponent>;
    let rows: CalendarItemDto[];
    let asked: { from: string; to: string }[];
    let chosen: CalendarView | null;
    let capabilities: Record<string, string> | undefined;
    let kept: CalendarView[];
    let dateFormat: string;

    beforeEach(() => {
        rows = [{
            id: 'e1', calendarId: 'cal-1', type: 'event', title: 'Trade fair', description: null, location: null,
            start: '2026-11-09', end: '2026-11-12', allDay: true, recurrence: null, color: null,
            visibility: 'default', status: 'confirmed', organizerId: null, originalItemId: null,
        }];
        asked = [];
        chosen = null;
        capabilities = undefined;
        kept = [];
        dateFormat = 'yyyy-MM-dd';
        TestBed.configureTestingModule({
            imports: [CalendarDetailPageComponent],
            providers: [
                { provide: CalendarsApiService, useValue: {
                    getCalendar: () => of({ id: 'cal-1', slug: 'personal-1', label: 'Personal', tz: 'Europe/Minsk', ownerId: null, capabilities } as CalendarDto),
                    listCalendars: () => of([]),
                    listCalendarItems: (opts: { from: string; to: string }) => {
                        asked.push(opts);
                        return of(rows);
                    },
                } },
                { provide: CalendarLiveEventsService, useValue: { watchItems: () => NEVER } },
                { provide: CalendarViewChoiceService, useValue: { read: () => of(chosen), remember: (view: CalendarView) => kept.push(view) } },
                { provide: UserCalendarPreferencesService, useValue: {
                    ensureLoaded: () => of(null),
                    tz: () => 'Europe/Minsk', dateFormat: () => dateFormat, timeFormat: () => '24h', weekStart: () => 'monday', language: () => 'en',
                } },
                { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ slug: 'personal-1' })) } },
                { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ConfigService, useValue: { layout: () => of({}) } },
                { provide: LayoutActionsService, useValue: { resolve: () => [] } },
                { provide: PageTitleService, useValue: { set: () => undefined } },
                { provide: ToastService, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
            ],
        }).overrideComponent(CalendarDetailPageComponent, {
            set: { imports: [EventsCardStub, MiniCalendarComponent, SettingsPanelStub], schemas: [NO_ERRORS_SCHEMA] },
        });
    });

    const open = (): void => {
        fixture = TestBed.createComponent(CalendarDetailPageComponent);
        settle();
    };
    const settle = (): void => {
        fixture.detectChanges();
        fixture.detectChanges();
    };
    const page = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const title = (): string => page().querySelector('.toolbar__title')!.textContent!.trim();
    const card = (): EventsCardStub => fixture.debugElement.query(By.directive(EventsCardStub)).componentInstance as EventsCardStub;
    const viewButton = (label: string): HTMLButtonElement =>
        [...page().querySelectorAll<HTMLButtonElement>('.toolbar__views button')].find(b => b.textContent?.trim() === label)!;
    const dotted = (): string[] =>
        [...page().querySelectorAll('[data-date]')].filter(cell => cell.querySelector('.cell__dot') !== null).map(cell => cell.getAttribute('data-date')!);
    /** The grid says which period it shows, as it does on every move: midnights of the person's zone, the end excluded. */
    const gridShows = (viewType: CalendarView, first: string, after: string): void => {
        const [currentStart, currentEnd] = [first, after].map(day => new Date(`${day}T00:00:00+03:00`));
        card().viewRangeChanged.emit({ start: currentStart, end: currentEnd, currentStart, currentEnd, viewType });
        settle();
    };

    it('opens in the view the person chose last', () => {
        chosen = 'timeGridWeek';
        open();
        expect(card().initialView()).toBe('timeGridWeek');
        expect(viewButton('Week').getAttribute('aria-pressed')).toBe('true');
        expect(kept, 'opening is no choice').toEqual([]);
    });

    it('opens in Month when no view was chosen, or one it does not draw', () => {
        open();
        expect(card().initialView()).toBe('dayGridMonth');
        expect(kept).toEqual([]);
    });

    it('keeps the view of a press on the switch, not one the grid turned to by itself', () => {
        open();
        viewButton('Week').click();
        settle();
        expect(card().went).toEqual(['timeGridWeek']);
        expect(kept).toEqual(['timeGridWeek']);

        gridShows('timeGridDay', '2026-11-09', '2026-11-10');
        expect(viewButton('Day').getAttribute('aria-pressed')).toBe('true');
        expect(kept).toEqual(['timeGridWeek']);
    });

    it.each([
        ['yyyy-MM-dd', '2026-11-09 to 2026-11-15', 'Monday 2026-11-09'],
        ['dd.MM.yyyy', '09.11.2026 to 15.11.2026', 'Monday 09.11.2026'],
        ['MMM d, yyyy', 'Nov 9, 2026 to Nov 15, 2026', 'Monday Nov 9, 2026'],
    ])('titles a week and a day in the format the person chose, and a month by its name: %s', (chosenFormat, week, day) => {
        dateFormat = chosenFormat;
        open();
        gridShows('timeGridWeek', '2026-11-09', '2026-11-16');
        expect(title()).toBe(week);
        gridShows('timeGridDay', '2026-11-09', '2026-11-10');
        expect(title()).toBe(day);
        gridShows('dayGridMonth', '2026-11-01', '2026-12-01');
        expect(title()).toBe('November 2026');
    });

    it('marks in the small calendar the days with events, of the month it shows', () => {
        open();
        gridShows('dayGridMonth', '2026-11-01', '2026-12-01');
        expect(dotted()).toEqual(['2026-11-09', '2026-11-10', '2026-11-11']);

        const before = asked.length;
        rows = [{ ...rows[0], start: '2026-12-24', end: '2026-12-25' }];
        page().querySelector<HTMLButtonElement>('[aria-label="Next month"]')!.click();
        settle();
        expect(asked.length).toBe(before + 1);
        expect(asked[before].from <= '2026-11-30' && asked[before].to >= '2027-01-11', JSON.stringify(asked[before])).toBe(true);
        expect(dotted()).toEqual(['2026-12-24']);
        expect(card().went, 'the grid stays where it is').toEqual([]);
    });

    it('marks an event as soon as it is made', () => {
        rows = [];
        open();
        gridShows('dayGridMonth', '2026-11-01', '2026-12-01');
        expect(dotted()).toEqual([]);

        rows = [{
            id: 'e2', calendarId: 'cal-1', type: 'event', title: 'Call', description: null, location: null,
            start: '2026-11-17T09:00:00.000Z', end: null, allDay: false, recurrence: null, color: null,
            visibility: 'default', status: 'confirmed', organizerId: null, originalItemId: null,
        }];
        card().eventsChanged.emit();
        settle();
        expect(dotted()).toEqual(['2026-11-17']);
    });

    it('leads to the holiday rules only where they may be read', () => {
        const words = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';

        open();
        expect(words()).toContain('Holiday rules');

        fixture.destroy();
        capabilities = { 'calendar.holiday.read': 'denied' };
        open();
        expect(words()).toContain('Manage shares');
        expect(words()).not.toContain('Holiday rules');
    });
});
