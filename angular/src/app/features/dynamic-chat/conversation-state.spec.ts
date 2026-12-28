import { STATE_WORDS, stateOf } from './conversation-state';

describe('the state of a visitor conversation', () => {
    const operator = { userId: 'u-1' };

    it('is the word of the server', () => {
        expect(stateOf({ agentStatus: 'new', agents: [] })).toBe('new');
        expect(stateOf({ agentStatus: 'waiting', agents: [operator] })).toBe('waiting');
        expect(stateOf({ agentStatus: 'waiting', agents: [] }), 'given back, and the visitor wrote last').toBe('waiting');
        expect(stateOf({ agentStatus: 'answered', agents: [operator] })).toBe('answered');
        expect(stateOf({ agentStatus: 'closed', agents: [operator] })).toBe('closed');
    });

    it('is not New once somebody has taken it, whatever the word', () => {
        expect(stateOf({ agentStatus: 'new', agents: [operator] })).toBe('waiting');
    });

    it('is nothing where the server says none, or one this console does not know', () => {
        expect(stateOf({})).toBeNull();
        expect(stateOf({ agentStatus: 'renewed' })).toBeNull();
    });

    it('has a word for each', () => {
        expect(Object.values(STATE_WORDS).map((w) => w.label)).toEqual(['New', 'Waiting', 'Answered', 'Closed']);
    });
});
