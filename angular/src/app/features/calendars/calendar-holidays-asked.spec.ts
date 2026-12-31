import { Dialog } from '@angular/cdk/dialog';
import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, ToastService, UserCalendarPreferencesService } from '@coolms/ui-angular';

import { CalendarEventsCardComponent } from './calendar-events-card.component';
import { CalendarLiveEventsService } from './calendar-live-events.service';
import { CalendarSettingsPanelComponent } from './calendar-settings-panel.component';
import { CalendarsApiService } from './calendars-api.service';

/** The holidays of a calendar are for who may read them: whom the calendar's own answer refuses, the console asks nothing for. */
describe('The holidays of a calendar are asked for only where they may be read', () => {
    let asked: string[];

    beforeEach(() => {
        asked = [];
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: CalendarsApiService,
                    useValue: {
                        listHolidayRules: () => { asked.push('rules'); return of([]); },
                        previewCalendarYear: (_slug: string, year: number) => { asked.push(String(year)); return of({ items: [] }); },
                        listCalendarItems: () => of([]),
                        listCalendars: () => of([]),
                    },
                },
                { provide: Dialog, useValue: {} },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                { provide: ToastService, useValue: { error: () => undefined } },
                { provide: CalendarLiveEventsService, useValue: {} },
                {
                    provide: UserCalendarPreferencesService,
                    useValue: { timeFormat: signal('24h'), dateFormat: signal('iso'), firstDay: signal(1), tz: signal('UTC') },
                },
            ],
        });
    });

    const calendar = (answer?: string) => ({
        id: 'c1', slug: 'team', label: 'Team', tz: 'UTC',
        ...(answer === undefined ? {} : { capabilities: { 'calendar.holiday.read': answer } }),
    });

    const panel = (answer?: string, tab = 'settings'): { tabs: string[]; active: string } => {
        TestBed.overrideComponent(CalendarSettingsPanelComponent, { set: { imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA] } });
        const fixture = TestBed.createComponent(CalendarSettingsPanelComponent);
        fixture.componentRef.setInput('calendar', calendar(answer));
        fixture.componentRef.setInput('initialTab', tab);
        fixture.detectChanges();
        const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]')];
        return { tabs: buttons.map(b => b.textContent?.trim() ?? ''), active: fixture.componentInstance.activeTab() };
    };

    const card = (answer?: string): void => {
        // Nothing is drawn: what is asked for is measured, not the grid.
        TestBed.overrideTemplate(CalendarEventsCardComponent, '');
        const fixture = TestBed.createComponent(CalendarEventsCardComponent);
        fixture.componentRef.setInput('calendar', calendar(answer));
        const drawn = fixture.componentInstance as unknown as {
            loadEvents(from: Date, to: Date, success: (events: unknown[]) => void, failure: (error: Error) => void): void;
        };
        drawn.loadEvents(new Date(2026, 11, 28), new Date(2027, 0, 4), () => undefined, () => undefined);
    };

    it('the settings read the rules and have a tab for them', () => {
        expect(panel('allowed').tabs).toEqual(['Settings', 'Hours', 'Holidays', 'Shares']);
        expect(asked).toEqual(['rules']);
    });

    it('the settings neither ask nor show the tab where the answer is denied, also when it was the one to open', () => {
        const shown = panel('denied', 'rules');

        expect(shown.tabs).toEqual(['Settings', 'Hours', 'Shares']);
        expect(shown.active).toBe('settings');
        expect(asked).toEqual([]);
    });

    it('the grid asks for each year it shows', () => {
        card('allowed');

        expect(asked).toEqual(['2026', '2027']);
    });

    it('the grid asks for no year where the answer is denied', () => {
        card('denied');

        expect(asked).toEqual([]);
    });

    it('a server that does not name the answer is asked for the rules, as before', () => {
        panel();

        expect(asked).toEqual(['rules']);
    });

    it('and for the years of the grid', () => {
        card();

        expect(asked).toEqual(['2026', '2027']);
    });
});
