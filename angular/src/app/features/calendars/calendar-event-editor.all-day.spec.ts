import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Dialog, DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, ToastService } from '@coolms/ui-angular';
import { CalendarEventEditorComponent, type CalendarEventEditorData } from './calendar-event-editor.component';
import { CalendarsApiService } from './calendars-api.service';
import { IdentityApiService } from '../identity/identity-api.service';

/**
 * All day, the editor shows and takes the last day itself, and sends the day after it: opened and saved, an event keeps its
 * days in every way it can be saved.
 */
describe('an all-day event in the editor', () => {
    const ITEM = { id: 'i1', version: 3, title: 'Trip', start: '2026-11-09', end: '2026-11-12', allDay: true, status: 'confirmed' };
    const written = { update: vi.fn(), create: vi.fn(), split: vi.fn(), exception: vi.fn() };

    const open = (data: Partial<CalendarEventEditorData> & { item?: unknown }, scope?: string): ComponentFixture<CalendarEventEditorComponent> => {
        for (const spy of Object.values(written)) spy.mockReset().mockReturnValue(of({}));
        TestBed.configureTestingModule({
            imports: [CalendarEventEditorComponent],
            providers: [
                { provide: DIALOG_DATA, useValue: { mode: 'edit', calendarId: 'c1', calendarTz: 'Europe/Berlin', canEdit: true, ...data } },
                { provide: DialogRef, useValue: { close: vi.fn() } },
                { provide: Dialog, useValue: { open: () => ({ closed: of(scope) }) } },
                { provide: CalendarsApiService, useValue: {
                    updateCalendarItem: written.update, createCalendarItem: written.create,
                    splitCalendarItem: written.split, createCalendarItemException: written.exception,
                } },
                { provide: IdentityApiService, useValue: { getMe: () => of({}) } },
                { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'refused' } },
                { provide: ConfirmDialogService, useValue: { open: vi.fn() } },
            ],
        });
        TestBed.overrideComponent(CalendarEventEditorComponent, { set: { imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA] } });
        const fixture = TestBed.createComponent(CalendarEventEditorComponent);
        fixture.detectChanges();
        return fixture;
    };

    it('shows its last day, not the day after', () => {
        expect(open({ item: ITEM as never }).componentInstance.rangeValue()).toEqual({ start: '2026-11-09', end: '2026-11-11', allDay: true });
    });

    it('saved untouched, it is sent with the days it had', () => {
        open({ item: ITEM as never }).componentInstance.onSave();
        expect(written.update.mock.calls[0][1]).toMatchObject({ start: '2026-11-09', end: '2026-11-12', allDay: true });
    });

    it('an event with no colour keeps none; one chosen is sent', () => {
        const editor = open({ item: ITEM as never }).componentInstance;
        editor.onSave();
        expect(written.update.mock.calls[0][1]).toMatchObject({ color: null });
        editor.color = '#4a90e8';
        editor.onSave();
        expect(written.update.mock.calls[1][1]).toMatchObject({ color: '#4a90e8' });
    });

    it('a new event has no colour of its own until one is chosen, and says whose it takes', () => {
        const fixture = open({ mode: 'create', defaultStart: '2026-11-09', defaultAllDay: true });
        const editor = fixture.componentInstance;
        expect((fixture.nativeElement as HTMLElement).querySelector('[data-test=event-no-color]')!.textContent).toBe("Its calendar's color");
        editor.title_ = 'Trip';
        editor.onSave();
        editor.color = '#2563eb';
        editor.onSave();
        expect(written.create.mock.calls.map((c) => c[0].color)).toEqual([null, '#2563eb']);
    });

    it('a colour of its own is given up for its calendar\'s, and only by one who may change the event', () => {
        const button = (fixture: ComponentFixture<CalendarEventEditorComponent>) =>
            (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-test=event-clear-color]');
        const fixture = open({ item: { ...ITEM, color: '#4a90e8' } as never });
        button(fixture)!.click();
        fixture.detectChanges();

        expect(button(fixture)).toBeNull();
        expect((fixture.nativeElement as HTMLElement).querySelector('[data-test=event-no-color]')).not.toBeNull();
        expect(document.activeElement, 'the button is gone, so the field keeps the focus').toBe((fixture.nativeElement as HTMLElement).querySelector('input[type=color]'));
        fixture.componentInstance.onSave();
        expect(written.update.mock.calls[0][1]).toMatchObject({ color: null });

        TestBed.resetTestingModule();
        expect(button(open({ canEdit: false, item: { ...ITEM, color: '#4a90e8' } as never }))).toBeNull();
    });

    it('one day chosen is sent ending the day after', () => {
        const editor = open({ item: ITEM as never }).componentInstance;
        editor.onRangeChange({ start: '2026-11-20', end: '2026-11-20', allDay: true });
        editor.onSave();
        expect(written.update.mock.calls[0][1]).toMatchObject({ start: '2026-11-20', end: '2026-11-21', allDay: true });
    });

    it('a new one over days dragged in the grid shows those days and is sent with the same end', () => {
        const editor = open({ mode: 'create', defaultStart: '2026-11-09', defaultEnd: '2026-11-12', defaultAllDay: true }).componentInstance;
        expect(editor.rangeValue()).toEqual({ start: '2026-11-09', end: '2026-11-11', allDay: true });
        editor.title_ = 'Trip';
        editor.onSave();
        expect(written.create.mock.calls[0][0]).toMatchObject({ start: '2026-11-09', end: '2026-11-12', allDay: true });
    });

    it.each([['this', 'exception'], ['following', 'split']] as const)('one event of a series, "%s": the end is the day after too', async (scope, call) => {
        open({ item: { ...ITEM, recurrence: 'RRULE:FREQ=WEEKLY' } as never, occurrenceInstant: '2026-11-09T00:00:00Z' }, scope).componentInstance.onSave();
        await vi.waitFor(() => expect(written[call]).toHaveBeenCalled());
        expect(written[call].mock.calls[0][1]).toMatchObject({ newStart: '2026-11-09', newEnd: '2026-11-12' });
    });

    describe.each([['this', 'exception'], ['following', 'split']] as const)('of a series, saved for "%s"', (scope, call) => {
        const SERIES = { item: { ...ITEM, type: 'event', location: 'Room 1', color: '#4a90e8', visibility: 'default', recurrence: 'RRULE:FREQ=WEEKLY' } as never,
            occurrenceInstant: '2026-11-09T00:00:00Z' };

        it('its place, colour, visibility and all day are sent with it', async () => {
            const editor = open(SERIES, scope).componentInstance;
            editor.location = ' Room 2 ';
            editor.description = ' ';
            editor.color = null;
            editor.visibility = 'private';
            editor.onRangeChange({ start: '2026-11-09T10:00:00Z', end: '2026-11-09T11:00:00Z', allDay: false });
            editor.onSave();
            await vi.waitFor(() => expect(written[call]).toHaveBeenCalled());
            expect(written[call].mock.calls[0][1]).toMatchObject({ location: 'Room 2', description: '', color: null, visibility: 'private', allDay: false, newStart: '2026-11-09T10:00:00Z' });
        });

        it.each([
            ['repeat', (e: CalendarEventEditorComponent) => e.recurrenceSpec.set('RRULE:FREQ=DAILY')],
            ['type', (e: CalendarEventEditorComponent) => { e.type = 'task'; }],
            ['days off', (e: CalendarEventEditorComponent) => { e.nwdPolicy = 'skip'; }],
        ])('a changed %s is the whole series\' and is refused in words, never dropped', async (_what, change) => {
            const editor = open(SERIES, scope).componentInstance;
            change(editor);
            editor.onSave();
            await vi.waitFor(() => expect(editor.error()).toContain('Save them for all events'));
            expect(written[call]).not.toHaveBeenCalled();
        });
    });

    describe('one event of a series', () => {
        const THIRD = { item: { ...ITEM, start: '2026-12-01', end: '2026-12-02', recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' } as never,
            occurrenceInstant: '2026-12-15T00:00:00Z', occurrenceTimes: { start: '2026-12-15', end: '2026-12-16', allDay: true } };

        it('opens at its own day, and saved alone stays there', async () => {
            const editor = open(THIRD, 'this').componentInstance;
            expect(editor.rangeValue()).toEqual({ start: '2026-12-15', end: '2026-12-15', allDay: true });
            editor.onSave();
            await vi.waitFor(() => expect(written.exception).toHaveBeenCalled());
            expect(written.exception.mock.calls[0][1]).toMatchObject({ newStart: '2026-12-15', newEnd: '2026-12-16' });
        });

        it('saved for all events untouched, the series keeps its first day and its rule', async () => {
            open(THIRD, 'all').componentInstance.onSave();
            await vi.waitFor(() => expect(written.update).toHaveBeenCalled());
            expect(written.update.mock.calls[0][1]).toMatchObject({ start: '2026-12-01', end: '2026-12-02', recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' });
        });
    });

    it('a series moved and its repeat changed in one save, for all events, is refused and nothing is sent', async () => {
        const editor = open({ item: { ...ITEM, start: '2026-12-01', end: '2026-12-02', recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' } as never,
            occurrenceInstant: '2026-12-15T00:00:00Z', occurrenceTimes: { start: '2026-12-15', end: '2026-12-16', allDay: true } }, 'all').componentInstance;
        editor.onRangeChange({ start: '2026-12-16', end: '2026-12-16', allDay: true });
        editor.recurrenceSpec.set('RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=6');
        editor.onSave();
        await vi.waitFor(() => expect(editor.error()).toContain('one after the other'));
        expect(written.update).not.toHaveBeenCalled();
    });

    it('a timed series made longer with its repeat changed is sent, however the server writes its start', async () => {
        const editor = open({ item: { ...ITEM, allDay: false, start: '2026-10-20T07:00:00+00:00', end: '2026-10-20T08:00:00+00:00', recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' } as never,
            occurrenceInstant: '2026-10-27T08:00:00Z', occurrenceTimes: { start: '2026-10-27T08:00:00.000Z', end: '2026-10-27T09:00:00.000Z', allDay: false } }, 'all').componentInstance;
        editor.onRangeChange({ start: '2026-10-27T08:00:00.000Z', end: '2026-10-27T10:00:00.000Z', allDay: false });
        editor.recurrenceSpec.set('RRULE:FREQ=WEEKLY;COUNT=6');
        editor.onSave();
        await vi.waitFor(() => expect(written.update).toHaveBeenCalled());
        expect(written.update.mock.calls[0][1]).toMatchObject({ start: '2026-10-20T07:00:00.000Z', end: '2026-10-20T09:00:00.000Z', recurrence: 'RRULE:FREQ=WEEKLY;COUNT=6' });
    });

    it('a timed event is sent with the moments chosen', () => {
        const editor = open({ item: { ...ITEM, start: '2026-11-09T10:00:00Z', end: '2026-11-09T11:00:00Z', allDay: false } as never }).componentInstance;
        editor.onSave();
        expect(written.update.mock.calls[0][1]).toMatchObject({ start: '2026-11-09T10:00:00Z', end: '2026-11-09T11:00:00Z', allDay: false });
    });
});
