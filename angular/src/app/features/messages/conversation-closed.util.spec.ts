import { closedBecause, closedWords } from './conversation-closed.util';
import type { ChatConversationDto, ConversationParticipantDto } from './messages.types';

/** When a conversation can be read and not continued: what the server declares, read as the server refuses a message. */
describe('closedBecause', () => {
    const me: ConversationParticipantDto = { participantId: 'p-me', userId: 'u-me', displayName: 'Me', kind: 'human', role: 'member', inUse: true, accountState: 'active' };
    const person = (over: Partial<ConversationParticipantDto> = {}): ConversationParticipantDto =>
        ({ participantId: 'p-1', userId: 'u-1', displayName: 'Ann', kind: 'human', role: 'member', inUse: true, accountState: 'active', ...over });
    const conversation = (over: Partial<ChatConversationDto> = {}): Pick<ChatConversationDto, 'kind' | 'status' | 'participants' | 'viewerParticipantId'> =>
        ({ kind: 'direct', status: 'active', viewerParticipantId: 'p-me', participants: [me, person()], ...over });

    it('lets a message go where someone else can receive it', () => {
        expect(closedBecause(conversation())).toBeNull();
    });

    it('closes a direct conversation with a deleted person, by the declared account state or a missing user', () => {
        expect(closedBecause(conversation({ participants: [me, person({ userId: null, inUse: false, accountState: 'deleted' })] }))).toBe('deleted');
        expect(closedBecause(conversation({ participants: [me, person({ userId: null, inUse: false, accountState: null })] }))).toBe('deleted');
    });

    it('closes one whose other person has an account not in use: disabled or not yet confirmed', () => {
        expect(closedBecause(conversation({ participants: [me, person({ inUse: false, accountState: 'deactivated' })] }))).toBe('out-of-use');
        expect(closedBecause(conversation({ participants: [me, person({ inUse: false, accountState: 'active' })] }))).toBe('out-of-use');
    });

    it('keeps a group open while anyone else in it can receive, and closes it when no one can', () => {
        const gone = person({ participantId: 'p-2', userId: null, inUse: false, accountState: 'deleted' });
        expect(closedBecause(conversation({ kind: 'group', participants: [me, gone, person()] }))).toBeNull();
        expect(closedBecause(conversation({ kind: 'group', participants: [me, gone] }))).toBe('deleted');
        expect(closedBecause(conversation({ kind: 'internal', participants: [me, gone, person({ inUse: false })] }))).toBe('out-of-use');
    });

    it('keeps it open when a bot, an AI or a visitor is among the others, and ignores the platform’s own voice', () => {
        const gone = person({ userId: null, inUse: false, accountState: 'deleted' });
        expect(closedBecause(conversation({ kind: 'group', participants: [me, gone, person({ participantId: 'b', userId: null, kind: 'bot' })] }))).toBeNull();
        expect(closedBecause(conversation({ participants: [me, gone, person({ participantId: 's', userId: null, kind: 'system' })] }))).toBe('deleted');
    });

    it('closes an archived or a closed conversation whoever is in it', () => {
        expect(closedBecause(conversation({ status: 'archived' }))).toBe('archived');
        expect(closedBecause(conversation({ status: 'closed', kind: 'dynamic_chat' }))).toBe('closed');
    });

    it('does not ask a visitor’s chat, a person’s own notes, or a conversation with nobody else yet', () => {
        const gone = person({ userId: null, inUse: false, accountState: 'deleted' });
        expect(closedBecause(conversation({ kind: 'dynamic_chat', participants: [me, gone] }))).toBeNull();
        expect(closedBecause(conversation({ kind: 'self_notes', participants: [me] }))).toBeNull();
        expect(closedBecause(conversation({ participants: [me] }))).toBeNull();
    });

    it('says it in the web workspace’s words for a person', () => {
        expect(closedWords('deleted', 'direct')).toBe("This person's account no longer exists. The conversation can be read, not continued.");
        expect(closedWords('out-of-use', 'direct')).toBe('This account is not in use. The conversation can be read, not continued.');
        expect(closedWords('archived', 'group')).toBe('This conversation is archived. It can be read, not continued.');
    });
});
