import { shiftDayKey } from '@coolms/calendar-client';

/**
 * An all-day event's end is stored as the day after its last day, as in iCalendar; a person reads and chooses the last day
 * itself. These two turn one into the other, and nothing else in the editor does.
 */

/** The first and the last day a person reads, from the stored start and end; with no end, or one not after it, the first day alone. */
export function daysShown(start: string, end: string | null): { start: string; end: string } {
    const first = start.slice(0, 10);
    const last = end === null ? first : shiftDayKey(end.slice(0, 10), -1);
    return { start: first, end: last < first ? first : last };
}

/** The start and end to store, from the first and the last day a person chose. */
export function daysStored(first: string, last: string): { start: string; end: string } {
    return { start: first.slice(0, 10), end: shiftDayKey(last.slice(0, 10), 1) };
}
