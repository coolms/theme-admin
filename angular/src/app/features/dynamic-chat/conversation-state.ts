/** Where a visitor's conversation stands. */
export type ConversationState = 'new' | 'waiting' | 'answered' | 'closed';

/** The fields of a conversation its state is read from. */
export interface Stated {
    /** The server's word for the state; absent when it did not say. */
    readonly agentStatus?: string;
    /** The operators who have taken the conversation. */
    readonly agents?: readonly unknown[];
}

/** What a person reads for each state, and the sentence that says what it means. */
export const STATE_WORDS: Readonly<Record<ConversationState, { readonly label: string; readonly title: string }>> = {
    new:      { label: 'New',      title: 'No one has taken this conversation yet' },
    waiting:  { label: 'Waiting',  title: 'The visitor wrote last' },
    answered: { label: 'Answered', title: 'An operator wrote last' },
    closed:   { label: 'Closed',   title: 'This conversation has ended' },
};

/**
 * The state of a conversation, or null when the server did not say one this console knows. A conversation somebody has
 * taken is not new, whatever word stands beside it: taking it is what ends "new", also between the taking and the next
 * answer of the server.
 */
export function stateOf(entry: Stated): ConversationState | null {
    const word = entry.agentStatus;
    if (word === 'new') {
        return entry.agents?.length ? 'waiting' : 'new';
    }
    return word === 'waiting' || word === 'answered' || word === 'closed' ? word : null;
}
