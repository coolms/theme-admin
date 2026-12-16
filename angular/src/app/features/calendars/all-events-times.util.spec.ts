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

    it.each([['Asia/Tokyo', '2026-12-14T23:00:00Z', '2026-12-15T23:00:00Z'], ['America/New_York', '2026-12-16T01:00:00Z', '2026-12-17T01:00:00Z']])(
        "an all-day series made timed in %s: the day is the calendar's, not UTC's", (zone, sameDay, nextDay) => {
            const at = (start: string) => ({ start, end: new Date(ms(start) + 3_600_000).toISOString(), allDay: false });
            const stays = allEventsTimes(days, third, at(sameDay), zone);
            expect(stays).toMatchObject({ allDay: false, recurrence: days.recurrence });
            if (!('refused' in stays)) expect(ms(stays.start)).toBe(ms(sameDay) - 14 * 86_400_000);
            expect(allEventsTimes(days, third, at(nextDay), zone)).toHaveProperty('refused');
        },
    );

    it('an event over a change of the clocks, moved, keeps the length of the series', () => {
        const night = { start: '2026-10-10T20:00:00Z', end: '2026-10-11T04:00:00Z', allDay: false, recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' };
        const from = { start: '2026-10-24T20:00:00Z', end: '2026-10-25T04:00:00Z', allDay: false };
        const to = { start: '2026-10-24T20:30:00Z', end: '2026-10-25T04:30:00Z', allDay: false };
        const times = allEventsTimes(night, from, to, 'Europe/Berlin');
        if ('refused' in times) throw new Error(times.refused);
        expect([ms(times.start), ms(times.end)]).toEqual([ms('2026-10-10T20:30:00Z'), ms('2026-10-11T04:30:00Z')]);
    });

    it('made all day from an event over a change of the clocks, it keeps both its days', () => {
        const night = { start: '2027-03-20T21:00:00Z', end: '2027-03-21T05:00:00Z', allDay: false, recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' };
        const from = { start: '2027-03-27T21:00:00Z', end: '2027-03-28T05:00:00Z', allDay: false };
        expect(allEventsTimes(night, from, { start: '2027-03-27', end: '2027-03-29', allDay: true }, 'Europe/Berlin'))
            .toMatchObject({ start: '2027-03-20', end: '2027-03-22', allDay: true });
    });

    it.each(['RRULE:FREQ=WEEKLY;UNTIL=20261201T080000Z', 'RRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;TZID=Europe/Berlin:20261110T090000'])(
        'made all day, a rule that names moments of its own is refused: %s', (recurrence) => {
            expect(allEventsTimes({ ...timed, recurrence }, after, { start: '2026-11-03', end: '2026-11-04', allDay: true }, 'Europe/Berlin')).toHaveProperty('refused');
        },
    );
});
