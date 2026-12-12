import type { ChatConversationDto } from './messages.types';

/** Why a conversation can be read and not continued. */
export type ClosedBecause = 'deleted' | 'out-of-use' | 'archived' | 'closed';

/** The kinds in which a message needs someone else with an account to receive it. */
const BETWEEN_ACCOUNTS: ReadonlySet<string> = new Set(['direct', 'group', 'internal']);

/**
 * Why a conversation can be read and not continued, read from what the server declares for it, as the server refuses
 * a message: an archived or closed conversation takes none; in a direct, group or internal one, no one else with an
 * account in use (deleted, disabled, not yet confirmed) leaves nobody to receive it. A bot, an AI or a visitor among
 * the others receives with no account; the platform's own voice is no receiver. Null when a message can be sent.
 */
export function closedBecause(
    c: Pick<ChatConversationDto, 'kind' | 'status' | 'participants' | 'viewerParticipantId'>,
): ClosedBecause | null {
    if (c.status === 'archived' || c.status === 'closed') return c.status;
    if (!BETWEEN_ACCOUNTS.has(c.kind)) return null;
    const others = (c.participants ?? []).filter(p => p.participantId !== c.viewerParticipantId && p.kind !== 'system');
    if (others.length === 0 || others.some(p => p.kind !== 'human')) return null;
    if (others.some(p => p.userId !== null && p.inUse !== false)) return null;
    return others.every(p => p.userId === null || p.accountState === 'deleted') ? 'deleted' : 'out-of-use';
}

/** The line shown in place of the message input, in the words the web workspace uses for a person. */
export function closedWords(why: ClosedBecause, kind: string): string {
    const one = kind === 'direct';
    switch (why) {
        case 'deleted':
            return one
                ? "This person's account no longer exists. The conversation can be read, not continued."
                : 'No one else here has an account any more. The conversation can be read, not continued.';
        case 'out-of-use':
            return one
                ? 'This account is not in use. The conversation can be read, not continued.'
                : 'No one else here has an account in use. The conversation can be read, not continued.';
        case 'archived':
            return 'This conversation is archived. It can be read, not continued.';
        case 'closed':
            return 'This conversation is closed. It can be read, not continued.';
    }
}
