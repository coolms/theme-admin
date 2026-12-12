import type { SeriesChangeLeaves } from '@coolms/calendar-client';

/**
 * The question put to the person: what the move would remove, named -- the edited events by title and date (an
 * untitled one as such), and how many skipped dates would skip nothing any more.
 */
export function leftBehindMessage(left: SeriesChangeLeaves, formatDate: (iso: string) => string = iso => iso.slice(0, 10)): string {
    const parts: string[] = [];
    if (left.exceptions.length > 0) {
        const named = left.exceptions.slice(0, 5)
            .map(e => `${e.title.trim() !== '' ? `"${e.title}"` : 'an untitled event'} on ${formatDate(e.start)}`);
        const more = left.exceptions.length > 5 ? `, and ${left.exceptions.length - 5} more` : '';
        parts.push(`${left.exceptions.length === 1 ? 'An event' : `${left.exceptions.length} events`} changed one by one `
            + `would fit no event of the moved series: ${named.join(', ')}${more}.`);
    }
    if (left.skipDates.length > 0) {
        parts.push(`${left.skipDates.length === 1 ? 'A skipped date' : `${left.skipDates.length} skipped dates`} `
            + 'would skip nothing any more.');
    }
    parts.push('Moving removes them. Nothing changes until you choose.');
    return parts.join(' ');
}
