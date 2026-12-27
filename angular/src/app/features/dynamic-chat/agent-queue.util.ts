/**
 * How the visitor queue is counted and ordered, and what a person has read of it: one rule for the page, the panel of the
 * top bar and the number on its button.
 */
import { stateOf, type Stated } from './conversation-state';

/** The subset of a visitor conversation these rules read. */
export interface QueueEntry extends Stated {
    /** ISO-8601 timestamp of the last activity; null when unknown. */
    readonly updatedAt?: string | null;
    readonly lastMessageAt?: string | null;
    /** The person looking is one of its operators. */
    readonly assignedToMe?: boolean;
    /** The visitor wrote something the person looking has not opened. */
    readonly unread?: boolean;
}

/**
 * The conversation waits for this person: nobody has it, or it is theirs and the visitor wrote something they have not
 * opened. One that has ended waits for nobody.
 */
export function waitsForMe(entry: QueueEntry): boolean {
    if (stateOf(entry) === 'closed') {
        return false;
    }
    return !entry.agents?.length || (entry.assignedToMe === true && entry.unread === true);
}

/** How many conversations wait for this person: the number on the button of the top bar. */
export function countWaitingForMe(entries: readonly QueueEntry[]): number {
    return entries.filter(waitsForMe).length;
}

/** The list with the unread mark taken off every conversation read as far as it goes (`readUpTo`: id to message number). */
export function withRead<T extends QueueEntry & { readonly id: string; readonly lastSeq?: number | null }>(
    entries: readonly T[], readUpTo: ReadonlyMap<string, number>,
): readonly T[] {
    return entries.map((e) => (e.unread === true && (readUpTo.get(e.id) ?? -1) >= (e.lastSeq ?? 0) ? { ...e, unread: false } : e));
}

/**
 * Conversations a visitor waits in first (new, waiting), then the others; within each the last active first -- the order
 * an operator works the queue in.
 *
 *  Returns a NEW array: `Array.prototype.sort` mutates, and these lists come
 * straight out of a signal that other views read.
 *
 *  The recency comparison is a STRING compare on `updatedAt`, which is only
 * an ordering because ISO-8601 sorts lexicographically -- and only while every
 * timestamp shares one format, precision and offset. A server that started
 * emitting local-offset timestamps for some rows would silently misorder the
 * queue rather than fail. `null` sorts last, which is the right place for a
 * conversation whose activity is unknown.
 */
export function sortQueue<T extends QueueEntry>(entries: readonly T[]): T[] {
    const rank = (e: QueueEntry): number => (['new', 'waiting'].includes(stateOf(e) ?? '') ? 0 : 1);

    return [...entries].sort((a, b) => {
        const byState = rank(a) - rank(b);

        return byState !== 0 ? byState : (lastActivityOf(b) ?? '').localeCompare(lastActivityOf(a) ?? '');
    });
}

/**
 * When a conversation last moved, as a chat list row says it: its last message's time, as team Chat shows; a server
 * that sends no last message time gives the conversation's last change.
 */
export function lastActivityOf(entry: { readonly lastMessageAt?: string | null; readonly updatedAt?: string | null }): string | null {
    return entry.lastMessageAt ?? entry.updatedAt ?? null;
}

/** The tabs of the list; Closed holds the conversations that have ended, the other three the open ones. */
export type QueueTab = 'unassigned' | 'mine' | 'all' | 'closed';

/**
 * The tab that shows a conversation just taken: All already shows it; from any other the list moves to Mine, so an open
 * conversation is never missing from the list.
 */
export function tabAfterTaking(current: QueueTab): QueueTab {
    return current === 'all' ? 'all' : 'mine';
}

/** The list with one conversation marked as taken by the person, as the next poll will say; the others unchanged. */
export function markTakenByMe<T extends { readonly id: string; readonly assignedToMe?: boolean }>(entries: readonly T[], id: string): T[] {
    return entries.map((e) => (e.id === id && e.assignedToMe !== true ? { ...e, assignedToMe: true } : e));
}

/**
 * The list and tab after opening a conversation: only when the server's answer says it is the person's
 * (`assignedToMe`) is it marked so, with the agents and the state the answer names (so the counts, the label and the row's
 * avatars are right at once, not at the next poll), and the list moved to show it; any other answer leaves both as they
 * were.
 */
export function afterOpening<T extends { readonly id: string; readonly assignedToMe?: boolean; readonly agents?: readonly unknown[]; readonly agentStatus?: string }>(
    entries: readonly T[], tab: QueueTab, id: string,
    answer: { readonly assignedToMe?: boolean; readonly agents?: T['agents']; readonly agentStatus?: string },
): { readonly entries: readonly T[]; readonly tab: QueueTab; readonly taken: boolean } {
    if (answer.assignedToMe !== true) {
        return { entries, tab, taken: false };
    }
    const marked = markTakenByMe(entries, id)
        .map((e) => (e.id !== id ? e : {
            ...e,
            agents: answer.agents ?? e.agents,
            agentStatus: answer.agentStatus ?? e.agentStatus,
        }));

    return { entries: marked, tab: tabAfterTaking(tab), taken: true };
}
