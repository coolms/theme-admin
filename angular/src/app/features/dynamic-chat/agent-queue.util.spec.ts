import { QueueEntry, afterOpening, countNewConversations, isNewInQueue, lastActivityOf, markTakenByMe, sortQueue, tabAfterTaking } from './agent-queue.util';

/**
 * The agent queue's count and order -- the first specs the DynamicChat
 * feature has had.
 */
describe('agent queue', () => {
    const entry = (agentStatus: string | undefined, updatedAt: string | null = null): QueueEntry =>
        ({ agentStatus, updatedAt });

 describe('countNewConversations', () => {
 it('counts the conversations waiting for an agent', () => {
            expect(countNewConversations([entry('new'), entry('answered'), entry('new')])).toBe(2);
        });

 it('counts an ABSENT status as not new', () => {
 // `agentStatus` is optional on the wire. A row the server did not
 // resolve must not inflate the badge and send an agent looking for
 // work that is not there.
            expect(countNewConversations([entry(undefined), entry('new')])).toBe(1);
        });

 it('is zero for an empty queue rather than anything else', () => {
            expect(countNewConversations([])).toBe(0);
        });

 it('does not count a status that merely contains "new"', () => {
            expect(countNewConversations([entry('renewed'), entry('new-ish')])).toBe(0);
        });
    });

 describe('isNewInQueue', () => {
 it('is an exact match on the status', () => {
            expect(isNewInQueue(entry('new'))).toBe(true);
            expect(isNewInQueue(entry('answered'))).toBe(false);
            expect(isNewInQueue(entry(undefined))).toBe(false);
        });
    });

 describe('sortQueue', () => {
 it('puts conversations waiting for an agent first', () => {
            const sorted = sortQueue([
                { id: 'answered', agentStatus: 'answered', updatedAt: '2026-08-13T10:00:00Z' },
                { id: 'waiting', agentStatus: 'new', updatedAt: '2026-08-01T10:00:00Z' },
            ]);

 // Waiting wins even though it is much older -- the queue is work to
 // pick up, not a activity feed.
            expect(sorted.map(e => e.id)).toEqual(['waiting', 'answered']);
        });

 it('orders most-recently-active first within the same status', () => {
            const sorted = sortQueue([
                { id: 'older', agentStatus: 'new', updatedAt: '2026-08-01T10:00:00Z' },
                { id: 'newer', agentStatus: 'new', updatedAt: '2026-08-13T10:00:00Z' },
                { id: 'middle', agentStatus: 'new', updatedAt: '2026-08-07T10:00:00Z' },
            ]);

            expect(sorted.map(e => e.id)).toEqual(['newer', 'middle', 'older']);
        });

 it('sorts an unknown activity time LAST rather than first', () => {
            const sorted = sortQueue([
                { id: 'unknown', agentStatus: 'new', updatedAt: null },
                { id: 'known', agentStatus: 'new', updatedAt: '2026-08-01T10:00:00Z' },
            ]);

            expect(sorted.map(e => e.id)).toEqual(['known', 'unknown']);
        });

 it('does NOT mutate the array it was given', () => {
 // These lists come straight out of a signal other views read, and
 // `Array.prototype.sort` sorts in place.
            const original = [
                { id: 'answered', agentStatus: 'answered', updatedAt: '2026-08-13T10:00:00Z' },
                { id: 'waiting', agentStatus: 'new', updatedAt: '2026-08-01T10:00:00Z' },
            ];

            sortQueue(original);

            expect(original.map(e => e.id)).toEqual(['answered', 'waiting']);
        });

 it('handles an empty queue', () => {
            expect(sortQueue([])).toEqual([]);
        });

 it('keeps waiting-before-answered across a mixed queue', () => {
            const sorted = sortQueue([
                { id: 'a1', agentStatus: 'answered', updatedAt: '2026-08-13T12:00:00Z' },
                { id: 'n1', agentStatus: 'new', updatedAt: '2026-08-13T09:00:00Z' },
                { id: 'a2', agentStatus: 'answered', updatedAt: '2026-08-13T13:00:00Z' },
                { id: 'n2', agentStatus: 'new', updatedAt: '2026-08-13T11:00:00Z' },
            ]);

            expect(sorted.map(e => e.id)).toEqual(['n2', 'n1', 'a2', 'a1']);
        });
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
        expect(next.taken).toBeTrue();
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
        expect(kept.entries[1].agents).withContext('an answer naming no agents keeps the row\'s').toEqual([]);
    });

    it('opening one the server does not say is theirs leaves the tab and the list as they were', () => {
        const list: Array<{ id: string; assignedToMe?: boolean }> = [{ id: 'a' }, { id: 'b', assignedToMe: false }];
        for (const answer of [{ assignedToMe: false }, {}]) {
            const next = afterOpening(list, 'all', 'b', answer);
            expect(next.taken).toBeFalse();
            expect(next.tab).toBe('all');
            expect(next.entries).toBe(list);
        }
        expect(afterOpening(list, 'unassigned', 'b', { assignedToMe: false }).tab).toBe('unassigned');
    });
});
