/**
 * How the agent queue is counted and ordered.
 *
 * Both rules were inlined in a component before -- the count in the topbar
 * badge, the order in the quick panel -- so neither had a test and the two could
 * disagree about what "new" means without anything noticing.
 */

/** The subset of an agent conversation these rules read. */
export interface QueueEntry {
    /** `new` (waiting for an agent) | `answered` | ... Absent when not resolved. */
    readonly agentStatus?: string;
    /** ISO-8601 timestamp of the last activity; null when unknown. */
    readonly updatedAt?: string | null;
    readonly lastMessageAt?: string | null;
}

/** A conversation still waiting for an agent -- what the badge counts. */
export function isNewInQueue(entry: QueueEntry): boolean {
    return entry.agentStatus === 'new';
}

/**
 * How many conversations are waiting for an agent.
 *
 * `agentStatus` is OPTIONAL on the wire, and an absent one is NOT new -- a row
 * whose status the server did not resolve must not inflate the badge and send
 * an agent looking for work that isn't there.
 */
export function countNewConversations(entries: readonly QueueEntry[]): number {
    return entries.reduce((n, entry) => n + (isNewInQueue(entry) ? 1 : 0), 0);
}

/**
 * Waiting conversations first, then most-recently-active -- the order an agent
 * works the queue in.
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
    const rank = (e: QueueEntry): number => (isNewInQueue(e) ? 0 : 1);

    return [...entries].sort((a, b) => {
        const byStatus = rank(a) - rank(b);

        return byStatus !== 0 ? byStatus : (lastActivityOf(b) ?? '').localeCompare(lastActivityOf(a) ?? '');
    });
}

/**
 * When a conversation last moved, as a chat list row says it: its last message's time, as team Chat shows; a server
 * that sends no last message time gives the conversation's last change.
 */
export function lastActivityOf(entry: { readonly lastMessageAt?: string | null; readonly updatedAt?: string | null }): string | null {
    return entry.lastMessageAt ?? entry.updatedAt ?? null;
}

/** The queue's triage tabs. */
export type QueueTab = 'unassigned' | 'mine' | 'all';

/**
 * The tab that shows a conversation just taken: All already shows it; from Unassigned (where it no longer belongs) or
 * Mine, the list moves to Mine, so an open conversation is never missing from the list.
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
 * (`assignedToMe`) is it marked so, with the agents the answer names (so the counts and the row's avatars are right at
 * once, not at the next poll), and the list moved to show it; any other answer leaves both as they were.
 */
export function afterOpening<T extends { readonly id: string; readonly assignedToMe?: boolean; readonly agents?: readonly unknown[] }>(
    entries: readonly T[], tab: QueueTab, id: string, answer: { readonly assignedToMe?: boolean; readonly agents?: T['agents'] },
): { readonly entries: readonly T[]; readonly tab: QueueTab; readonly taken: boolean } {
    if (answer.assignedToMe !== true) {
        return { entries, tab, taken: false };
    }
    const marked = markTakenByMe(entries, id)
        .map((e) => (e.id === id && answer.agents !== undefined ? { ...e, agents: answer.agents } : e));

    return { entries: marked, tab: tabAfterTaking(tab), taken: true };
}
