import { allEventsTimes } from './all-events-times.util';

describe("a series' times when one of its events is saved for all events", () => {
    const days = { start: '2026-12-01', end: '2026-12-02', allDay: true, recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' };
    const third = { start: '2026-12-15', end: '2026-12-16', allDay: true };
    const timed = { start: '2026-10-20T07:00:00Z', end: '2026-10-20T08:00:00Z', allDay: false, recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' };
    // After the clocks went back in Berlin: the same 09:00 there, an hour later in UTC.
    const after = { start: '2026-11-03T08:00:00Z', end: '2026-11-03T09:00:00Z', allDay: false };
    const ms = (value: string | null): number => Date.parse(value!);

    it('untouched, the series keeps its own', () => {
        expect(allEventsTimes(days, third, { ...third }, 'Europe/Berlin')).toEqual(days);
        expect(allEventsTimes(timed, after, { ...after }, 'Europe/Berlin')).toEqual(timed);
    });

    it('moved by a day and made longer, the series moves and is longer by as much', () => {
        expect(allEventsTimes(days, third, { start: '2026-12-16', end: '2026-12-18', allDay: true }, 'Europe/Berlin'))
            .toMatchObject({ start: '2026-12-02', end: '2026-12-04', allDay: true });
    });

    it("a time changed is the series' time on its own clock, across a change of the clocks", () => {
        const to = { start: '2026-11-03T09:00:00Z', end: '2026-11-03T10:30:00Z', allDay: false };
        const times = allEventsTimes(timed, after, to, 'Europe/Berlin');
        expect('refused' in times).toBe(false);
        if ('refused' in times) return;
        expect([ms(times.start), ms(times.end)]).toEqual([ms('2026-10-20T08:00:00Z'), ms('2026-10-20T09:30:00Z')]);
    });

    it('made all day, on its own day, it is the first day of the series; with another day too, it is refused', () => {
        expect(allEventsTimes(timed, after, { start: '2026-11-03', end: '2026-11-04', allDay: true }, 'Europe/Berlin'))
            .toMatchObject({ start: '2026-10-20', end: '2026-10-21', allDay: true, recurrence: timed.recurrence });
        expect(allEventsTimes(timed, after, { start: '2026-11-04', end: '2026-11-05', allDay: true }, 'Europe/Berlin')).toHaveProperty('refused');
    });
});
