import { holidayEvent, itemEvent } from '@coolms/calendar-client';
import { Calendar, EventInput } from 'fullcalendar';
import dayGridPlugin from 'fullcalendar/daygrid';
import classicTheme from 'fullcalendar/themes/classic';

/**
 * The classes on the events the calendar card draws: an event's type, and whether it repeats, is tentative or
 * cancelled; a holiday's background. The calendar stylesheet hangs on them (the repeat mark, the line-through, the
 * italic, the holiday text). The card makes its events with @coolms/calendar-client; here they are drawn by the
 * FullCalendar the admin runs, and the classes are read off the drawn page -- the field FullCalendar takes them from was
 * renamed in 7, and a field it does not know is kept as an extended prop, never drawn and never an error.
 */
describe('CalendarEventsCardComponent -- the classes of the events it draws', () => {
    let host: HTMLElement;
    let fc: Calendar | null;

    beforeEach(() => {
        host = document.createElement('div');
        document.body.appendChild(host);
        fc = null;
    });

    afterEach(() => {
        fc?.destroy();
        host.remove();
    });

    /** `events` drawn in November 2026's month by the admin's FullCalendar; the drawn elements carrying `cls`. */
    async function drawn(events: EventInput[], cls: string): Promise<Element[]> {
        fc = new Calendar(host, {
            plugins: [dayGridPlugin, classicTheme],
            initialView: 'dayGridMonth',
            initialDate: '2026-11-01',
            timeZone: 'UTC',
            events,
        });
        fc.render();
        for (let i = 0; i < 50 && host.querySelectorAll('.' + cls).length === 0; i++) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
        return Array.from(host.querySelectorAll('.' + cls));
    }

    const ITEM = {
        id: 'item-1', title: 'Weekly review', start: '2026-11-09T09:00:00Z', end: '2026-11-09T10:00:00Z', allDay: false,
        color: null, type: 'event', status: 'tentative', recurrence: 'RRULE:FREQ=WEEKLY', seriesId: 'item-1',
    };

    it('an event carries its type, and that it repeats and is tentative', async () => {
        const event = itemEvent(ITEM);

        const marked = await drawn([event], 'fc-ev-recurring');

        expect(marked.length).toBe(1);
        expect(marked[0].classList).toContain('fc-ev-type-event');
        expect(marked[0].classList).toContain('fc-ev-tentative');
        expect(marked[0].textContent).toContain('Weekly review');
    });

    it('a cancelled event carries that it is cancelled', async () => {
        const event = itemEvent({ ...ITEM, status: 'cancelled', recurrence: null });

        const marked = await drawn([event], 'fc-ev-cancelled');

        expect(marked.length).toBe(1);
        expect(marked[0].classList).not.toContain('fc-ev-recurring');
    });

    it('a holiday background carries the holiday classes', async () => {
        const holiday = holidayEvent({ ruleId: 'r1', ruleLabel: 'Founders day', date: '2026-11-11', isWorking: false });

        const marked = await drawn([holiday], 'fc-ev-holiday-bg');

        expect(marked.length).toBe(1);
        expect(marked[0].classList).toContain('fc-ev-holiday-off');
    });

    it('the control: the same event with its classes under v6\'s `classNames` is drawn without them', async () => {
        const event = itemEvent(ITEM) as unknown as Record<string, unknown>;
        const v6 = { ...event, className: undefined, classNames: String(event['className']).split(' ') };

        // The event IS drawn (by its title), and carries none of the card's classes.
        await drawn([v6 as EventInput], 'fc-ev-recurring');
        const titled = Array.from(host.querySelectorAll('*')).filter(e => e.children.length === 0
            && (e.textContent ?? '').includes('Weekly review'));

        expect(titled.length).toBeGreaterThan(0);
        expect(host.querySelectorAll('.fc-ev-recurring, .fc-ev-type-event').length).toBe(0);
    });
});
