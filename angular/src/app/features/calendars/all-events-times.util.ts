import { instantOfWall, shiftRecurrence, wallMs } from '@coolms/calendar-client';

/** When something happens, as it is stored: instants, or all day dates with the end the day after the last. */
export interface StoredTimes {
    readonly start: string;
    readonly end: string | null;
    readonly allDay: boolean;
}

export type AllEventsTimes = (StoredTimes & { readonly recurrence: string | null }) | { readonly refused: string };

const DAY_MS = 86_400_000;

/** Where a stored moment stands on the clock of `zone`, in milliseconds; a date, at its midnight. */
function onClock(value: string, allDay: boolean, zone: string): number {
    return allDay ? Date.parse(value.slice(0, 10)) : wallMs(new Date(value), zone);
}

/**
 * A series' own times when one of its events was opened at `from`, saved at `to`, and "All events" was chosen: the series
 * moves by what that event was moved, and takes its length. Untouched times leave the series' as they are. The rule's own
 * dates move with the start (`shiftRecurrence`); where no rule can give the same events moved, it is refused. So is a
 * change between all-day and timed together with another day, or of a rule that names moments or dates of its own (its end,
 * the events skipped or added), which would no longer name the same events.
 */
export function allEventsTimes(series: StoredTimes & { readonly recurrence: string | null }, from: StoredTimes, to: StoredTimes, zone: string): AllEventsTimes {
    if (from.start === to.start && from.end === to.end && from.allDay === to.allDay) {
        return { start: series.start, end: series.end, allDay: series.allDay, recurrence: series.recurrence };
    }
    const gap = onClock(from.start, series.allDay, zone) - onClock(series.start, series.allDay, zone);
    // The end has its own: an event over a change of the clocks is an hour longer or shorter than the first.
    const endGap = from.end === null || series.end === null ? gap : onClock(from.end, series.allDay, zone) - onClock(series.end, series.allDay, zone);
    const moved = (value: string, gap: number): string => {
        const at = onClock(value, to.allDay, zone) - gap;
        // A date to the nearest day: the end's own gap may hold the hour of a change of the clocks.
        return to.allDay ? new Date(Math.round(at / DAY_MS) * DAY_MS).toISOString().slice(0, 10) : instantOfWall(at, zone).toISOString();
    };
    const times = { start: moved(to.start, gap), end: to.end === null ? null : moved(to.end, endGap), allDay: to.allDay };
    const before = onClock(series.start, series.allDay, zone);
    const delta = onClock(times.start, to.allDay, zone) - before;
    if (series.recurrence !== null && to.allDay !== series.allDay) {
        if (Math.floor((before + delta) / DAY_MS) !== Math.floor(before / DAY_MS)) return { refused: 'Change the day, and all-day or timed, one after the other.' };
        if (/UNTIL=|^(EXDATE|RDATE)/m.test(series.recurrence)) return { refused: 'A series with an end date or skipped events cannot change between all-day and timed.' };
    } else if (series.recurrence !== null && delta !== 0) {
        const rule = shiftRecurrence(series.recurrence, series.start, delta, series.allDay ? 'UTC' : zone);
        return 'refused' in rule ? rule : { ...times, recurrence: rule.recurrence };
    }
    return { ...times, recurrence: series.recurrence };
}
