import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { type CalendarView } from '@coolms/calendar-client';
import { BACKGROUND_REQUEST } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { vi } from 'vitest';

import { CalendarViewChoiceService } from './calendar-view-choice.service';

/** The view a person chose for their calendars is kept on the server, one for a wide window and one for a narrow one. */
describe('CalendarViewChoiceService', () => {
    const URL = '/api/v1/auth/me/settings/calendar';
    let http: HttpTestingController;
    let choice: CalendarViewChoiceService;
    let narrow: boolean;

    beforeEach(() => {
        narrow = false;
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 599.98px)' && narrow }));
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        choice = TestBed.inject(CalendarViewChoiceService);
    });

    afterEach(() => {
        http.verify();
        vi.unstubAllGlobals();
    });

    const read = (section: Record<string, unknown>): CalendarView | null | undefined => {
        let answer: CalendarView | null | undefined;
        choice.read().subscribe(view => (answer = view));
        http.expectOne({ method: 'GET', url: URL }).flush(section, { headers: { ETag: '"v1"' } });
        return answer;
    };

    it('reads the view of the width the window has', () => {
        const section = { viewWide: 'week', viewNarrow: 'day', defaultCalendarSlug: null };
        expect(read(section)).toBe('timeGridWeek');
        narrow = true;
        expect(read(section)).toBe('timeGridDay');
    });

    it('answers no choice where none was made, and for a view this calendar does not draw', () => {
        expect(read({ viewWide: null })).toBeNull();
        expect(read({})).toBeNull();
        expect(read({ viewWide: 'agenda' })).toBeNull();
        expect(read({ viewWide: 'constructor' })).toBeNull();
        expect(read({ viewWide: 'month' }), 'a view it draws is answered').toBe('dayGridMonth');
    });

    it('answers no choice where the settings cannot be read, and opens no dialog for it', () => {
        let answer: CalendarView | null | undefined;
        choice.read().subscribe(view => (answer = view));
        const asked = http.expectOne(URL);
        expect(asked.request.context.get(BACKGROUND_REQUEST)).toBe(true);
        asked.flush({}, { status: 500, statusText: 'Server Error' });
        expect(answer).toBeNull();
    });

    it('keeps the view of this width alone, over the version just read', () => {
        choice.remember('timeGridWeek');
        http.expectOne({ method: 'GET', url: URL }).flush({}, { headers: { ETag: '"v7"' } });
        const saved = http.expectOne({ method: 'PATCH', url: URL });
        expect(saved.request.body).toEqual({ viewWide: 'week' });
        expect(saved.request.headers.get('If-Match')).toBe('"v7"');
        expect(saved.request.context.get(BACKGROUND_REQUEST)).toBe(true);
        saved.flush({});

        narrow = true;
        choice.remember('dayGridMonth');
        http.expectOne({ method: 'GET', url: URL }).flush({}, { headers: { ETag: '"v8"' } });
        const small = http.expectOne({ method: 'PATCH', url: URL });
        expect(small.request.body).toEqual({ viewNarrow: 'month' });
        small.flush({});
    });

    it('reads again and saves once more when the settings were saved in between, then gives up', () => {
        choice.remember('timeGridDay');
        for (const version of ['"v1"', '"v2"']) {
            http.expectOne({ method: 'GET', url: URL }).flush({}, { headers: { ETag: version } });
            const saved = http.expectOne({ method: 'PATCH', url: URL });
            expect(saved.request.headers.get('If-Match')).toBe(version);
            saved.flush({}, { status: 412, statusText: 'Precondition Failed' });
        }
    });

    it('keeps the next choice after one that could not be saved', () => {
        choice.remember('timeGridDay');
        http.expectOne({ method: 'GET', url: URL }).flush({}, { status: 500, statusText: 'Server Error' });

        choice.remember('timeGridWeek');
        http.expectOne({ method: 'GET', url: URL }).flush({}, { headers: { ETag: '"v1"' } });
        const saved = http.expectOne({ method: 'PATCH', url: URL });
        expect(saved.request.body).toEqual({ viewWide: 'week' });
        saved.flush({});
    });
});
