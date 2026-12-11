import { personLabel } from '../identity/person-label';
import type { CalendarDto } from './calendars.types';

/**
 * A calendar's owner as a person's name, by the person-label rule: "No name" when there is none, or none the viewer
 * may read; never a login, an address or an id. The calendar's own `ownerLabel`, else the one the calendar list serves
 * for it (no lookup of the person, which needs rights the viewer may not hold).
 */
export function calendarOwnerName(
    cal: Pick<CalendarDto, 'id' | 'ownerLabel'> | null,
    list: readonly Pick<CalendarDto, 'id' | 'ownerLabel'>[],
): string {
    const listed = cal ? list.find(c => c.id === cal.id)?.ownerLabel : null;
    return personLabel(cal?.ownerLabel ?? listed ?? null);
}

/** The calendar another inherits from, by its name; "—" while the list has not answered or names none. */
export function calendarParentName(
    parentId: string | null | undefined,
    list: readonly Pick<CalendarDto, 'id' | 'label'>[],
): string {
    const parent = parentId ? list.find(c => c.id === parentId) : undefined;
    return parent?.label || '—';
}
