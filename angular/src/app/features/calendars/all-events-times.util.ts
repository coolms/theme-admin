import { instantOfWall, shiftRecurrence, wallMs } from '@coolms/calendar-client';

/** When something happens, as it is stored: instants, or all day dates with the end the day after the last. */
export interface StoredTimes {
    readonly start: string;
    readonly end: string | null;
    readonly allDay: boolean;
}

export type AllEventsTimes = (StoredTimes & { readonly recurrence: string | null }) | { readonly refused: string };

/** Where a stored moment stands on the clock of `zone`, in milliseconds; a date, at its midnight. */
function onClock(value: string, allDay: boolean, zone: string): number {
    return allDay ? Date.parse(value.slice(0, 10)) : wallMs(new Date(value), zone);
}

/**
 * A series' own times when one of its events was opened at `from`, saved at `to`, and "All events" was chosen: the series
 * moves by what that event was moved, and takes its length. Untouched times leave the series' as they are. The rule's own
 * dates move with the start (`shiftRecurrence`); where no rule can give the same events moved, it is refused.
 */
export function allEventsTimes(series: StoredTimes & { readonly recurrence: string | null }, from: StoredTimes, to: StoredTimes, zone: string): AllEventsTimes {
    if (from.start === to.start && from.end === to.end && from.allDay === to.allDay) {
        return { start: series.start, end: series.end, allDay: series.allDay, recurrence: series.recurrence };
    }
    const gap = onClock(from.start, series.allDay, zone) - onClock(series.start, series.allDay, zone);
    const moved = (value: string): string => {
        const at = onClock(value, to.allDay, zone) - gap;
        return to.allDay ? new Date(at).toISOString().slice(0, 10) : instantOfWall(at, zone).toISOString();
    };
    const times = { start: moved(to.start), end: to.end === null ? null : moved(to.end), allDay: to.allDay };
    const delta = onClock(times.start, to.allDay, zone) - onClock(series.start, series.allDay, zone);
    if (series.recurrence === null || delta === 0) return { ...times, recurrence: series.recurrence };
    if (to.allDay !== series.allDay) {
        return moved(to.start).slice(0, 10) === new Date(onClock(series.start, series.allDay, zone)).toISOString().slice(0, 10)
            ? { ...times, recurrence: series.recurrence }
            : { refused: 'Change the day, and all-day or timed, one after the other.' };
    }
    const rule = shiftRecurrence(series.recurrence, series.start, delta, series.allDay ? 'UTC' : zone);
    return 'refused' in rule ? rule : { ...times, recurrence: rule.recurrence };
}
