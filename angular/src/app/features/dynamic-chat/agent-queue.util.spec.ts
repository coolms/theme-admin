import { type QueueEntry, afterOpening, countWaitingForMe, lastActivityOf, markTakenByMe, sortQueue, tabAfterTaking, waitsForMe, withRead } from './agent-queue.util';

const operator = { userId: 'u-1', displayName: 'Sam Taylor' };

/** The number on the button of the top bar. */
describe('what waits for a person', () => {
    it('is a conversation nobody has taken, whoever wrote last in it', () => {
        expect(waitsForMe({ agentStatus: 'new', agents: [] })).toBe(true);
        expect(waitsForMe({ agentStatus: 'waiting', agents: [] })).toBe(true);
        expect(waitsForMe({ agentStatus: 'answered' }), 'given back after an answer').toBe(true);
    });

    it('is their own while the visitor wrote something they have not opened, and no longer once they have', () => {
        const mine: QueueEntry = { agentStatus: 'waiting', agents: [operator], assignedToMe: true };
        expect(waitsForMe({ ...mine, unread: true })).toBe(true);
        expect(waitsForMe({ ...mine, unread: false })).toBe(false);
        expect(waitsForMe(mine), 'a server that does not say').toBe(false);
    });

    it("is not somebody else's, read or not, and not one that has ended", () => {
        expect(waitsForMe({ agentStatus: 'waiting', agents: [operator], assignedToMe: false, unread: true })).toBe(false);
        expect(waitsForMe({ agentStatus: 'closed', agents: [] })).toBe(false);
        expect(waitsForMe({ agentStatus: 'closed', agents: [operator], assignedToMe: true, unread: true })).toBe(false);
    });

    it('is counted over the list', () => {
        expect(countWaitingForMe([])).toBe(0);
        expect(countWaitingForMe([
            { agentStatus: 'new', agents: [] },
            { agentStatus: 'waiting', agents: [operator], assignedToMe: true, unread: true },
            { agentStatus: 'answered', agents: [operator], assignedToMe: true, unread: false },
        ])).toBe(2);
    });
});

describe('what a person has read', () => {
    const row = (id: string, lastSeq: number | null, unread: boolean) => ({ id, lastSeq, unread });

    it('takes the mark off a conversation read to its last message, and leaves it on one with a newer message', () => {
        const rows = [row('a', 4, true), row('b', 5, true), row('c', 2, true), row('d', 1, false)];
        const after = withRead(rows, new Map([['a', 4], ['b', 4]]));
        expect(after.map((e) => e.unread)).toEqual([false, true, true, false]);
        expect(after[3], 'a row with nothing to change is the same row').toBe(rows[3]);
    });
});

describe('the order of the queue', () => {
    it('puts the conversations a visitor waits in first, the last active first within each', () => {
        const sorted = sortQueue([
            { id: 'answered', agentStatus: 'answered', agents: [operator], updatedAt: '2026-08-13T13:00:00Z' },
            { id: 'waiting', agentStatus: 'waiting', agents: [operator], updatedAt: '2026-08-01T10:00:00Z' },
            { id: 'older answer', agentStatus: 'answered', agents: [operator], updatedAt: '2026-08-13T12:00:00Z' },
            { id: 'new', agentStatus: 'new', agents: [], updatedAt: '2026-08-07T10:00:00Z' },
        ]);
        expect(sorted.map((e) => e.id)).toEqual(['new', 'waiting', 'answered', 'older answer']);
    });

    it('sorts an unknown activity time last', () => {
        const sorted = sortQueue([
            { id: 'unknown', agentStatus: 'new', updatedAt: null },
            { id: 'known', agentStatus: 'new', updatedAt: '2026-08-01T10:00:00Z' },
        ]);
        expect(sorted.map((e) => e.id)).toEqual(['known', 'unknown']);
    });

    it('does not change the list it was given: other views read the same one', () => {
        const original = [
            { id: 'answered', agentStatus: 'answered', updatedAt: '2026-08-13T10:00:00Z' },
            { id: 'new', agentStatus: 'new', updatedAt: '2026-08-01T10:00:00Z' },
        ];
        sortQueue(original);
        expect(original.map((e) => e.id)).toEqual(['answered', 'new']);
    });
});

/** A queue row says when the conversation last moved: its last message, as team Chat's list does. */
describe('a queue row\'s time', () => {
    it('is the last message\'s time, not the conversation\'s last change', () => {
        expect(lastActivityOf({ lastMessageAt: '2026-11-30T13:51:00Z', updatedAt: '2026-11-30T12:49:00Z' })).toBe('2026-11-30T13:51:00Z');
    });

    it('falls back to the last change on a server that sends no message time, and is null with neither', () => {
        expect(lastActivityOf({ updatedAt: '2026-11-30T12:49:00Z' })).toBe('2026-11-30T12:49:00Z');
        expect(lastActivityOf({ lastMessageAt: null, updatedAt: '2026-11-30T12:49:00Z' })).toBe('2026-11-30T12:49:00Z');
        expect(lastActivityOf({})).toBeNull();
    });

    it('orders the queue by it, within each status', () => {
        const older: QueueEntry & { id: string } = { id: 'a', agentStatus: 'new', lastMessageAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T13:00:00Z' };
        const newer: QueueEntry & { id: string } = { id: 'b', agentStatus: 'new', lastMessageAt: '2026-11-30T12:00:00Z', updatedAt: '2026-11-30T11:00:00Z' };
        expect(sortQueue([older, newer]).map((e) => e.id)).toEqual(['b', 'a']);
    });
});

/** A conversation that has just become the person's is never missing from the list they look at. */
describe('taking a conversation', () => {
    it('moves the list from Unassigned to Mine, keeps Mine, and leaves All as it is', () => {
        expect(tabAfterTaking('unassigned')).toBe('mine');
        expect(tabAfterTaking('mine')).toBe('mine');
        expect(tabAfterTaking('all')).toBe('all');
        expect(tabAfterTaking('closed'), 'one that was opened again').toBe('mine');
    });

    it("marks only that conversation as the person's, the others as they were", () => {
        const list = [{ id: 'a', assignedToMe: false }, { id: 'b' }, { id: 'c', assignedToMe: true }];
        const after = markTakenByMe(list, 'b');
        expect(after.map((e) => e.assignedToMe)).toEqual([false, true, true]);
        expect(after[0]).toBe(list[0]);
        expect(after[2]).toBe(list[2]);
    });

    it("opening one the server says is the person's: marked and shown in Mine", () => {
        const list: Array<{ id: string; assignedToMe?: boolean }> = [{ id: 'a' }, { id: 'b' }];
        const next = afterOpening(list, 'unassigned', 'b', { assignedToMe: true });
        expect(next.taken).toBe(true);
        expect(next.tab).toBe('mine');
        expect(next.entries.map((e) => e.assignedToMe)).toEqual([undefined, true]);
    });

    it('the agents the answer names are on the row at once: it leaves Unassigned now, not at the next poll', () => {
        const me = { userId: 'u-me', displayName: 'Sam Taylor' };
        const list: Array<{ id: string; assignedToMe?: boolean; agents?: readonly unknown[] }> = [{ id: 'a', agents: [] }, { id: 'b', agents: [] }];
        const next = afterOpening(list, 'unassigned', 'b', { assignedToMe: true, agents: [me] });
        expect(next.entries[1].agents).toEqual([me]);
        expect(next.entries[0]).toBe(list[0]);
        const kept = afterOpening(list, 'unassigned', 'b', { assignedToMe: true });
        expect(kept.entries[1].agents, 'an answer naming no agents keeps the row\'s').toEqual([]);
    });

    it('the state the answer names is on the row at once', () => {
        const list: Array<{ id: string; agentStatus?: string }> = [{ id: 'a', agentStatus: 'new' }, { id: 'b', agentStatus: 'new' }];
        const next = afterOpening(list, 'all', 'b', { assignedToMe: true, agentStatus: 'waiting' });
        expect(next.entries.map((e) => e.agentStatus)).toEqual(['new', 'waiting']);
    });

    it('opening one the server does not say is theirs leaves the tab and the list as they were', () => {
        const list: Array<{ id: string; assignedToMe?: boolean }> = [{ id: 'a' }, { id: 'b', assignedToMe: false }];
        for (const answer of [{ assignedToMe: false }, {}]) {
            const next = afterOpening(list, 'all', 'b', answer);
            expect(next.taken).toBe(false);
            expect(next.tab).toBe('all');
            expect(next.entries).toBe(list);
        }
        expect(afterOpening(list, 'unassigned', 'b', { assignedToMe: false }).tab).toBe('unassigned');
    });
});
