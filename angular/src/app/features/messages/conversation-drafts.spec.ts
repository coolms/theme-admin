import { ConversationDrafts, EMPTY_DRAFT, hasWrittenText } from './conversation-drafts';
import type { ChatAttachmentDto } from './messages.types';

/** Each conversation keeps its own unsent draft. */
describe('ConversationDrafts', () => {
    const file = (id: string): ChatAttachmentDto => ({ vfsNodeId: id, filename: id + '.pdf', kind: 'file' }) as unknown as ChatAttachmentDto;

    it('gives each conversation its own draft, and an empty one where none was kept', () => {
        const drafts = new ConversationDrafts();
        drafts.keep('a', { html: '<p>for Ann</p>', pending: [], mentions: new Map() });
        expect(drafts.of('a').html).toBe('<p>for Ann</p>');
        expect(drafts.of('b')).toBe(EMPTY_DRAFT);
        expect(drafts.of(null)).toBe(EMPTY_DRAFT);
    });

    it('forgets a draft with no text and no attachment', () => {
        const drafts = new ConversationDrafts();
        drafts.keep('a', { html: '<p>x</p>', pending: [], mentions: new Map() });
        drafts.keep('a', { html: '<p>&nbsp;</p>', pending: [], mentions: new Map() });
        expect(drafts.of('a')).toBe(EMPTY_DRAFT);
        drafts.keep('a', { html: '<p></p>', pending: [file('f1')], mentions: new Map() });
        expect(drafts.of('a').pending.map(p => p.vfsNodeId)).toEqual(['f1']);
    });

    it('forgets a sent draft only while it is still the one sent', () => {
        const drafts = new ConversationDrafts();
        drafts.keep('a', { html: '<p>sent</p>', pending: [], mentions: new Map() });
        drafts.forgetIfStill('a', '<p>sent</p>');
        expect(drafts.of('a')).toBe(EMPTY_DRAFT);
        drafts.keep('a', { html: '<p>written after</p>', pending: [], mentions: new Map() });
        drafts.forgetIfStill('a', '<p>sent</p>');
        expect(drafts.of('a').html).toBe('<p>written after</p>');
    });

    it('adds a late upload to the draft of the conversation it was picked in', () => {
        const drafts = new ConversationDrafts();
        drafts.attach('a', file('f1'));
        expect(drafts.of('a').pending.map(p => p.vfsNodeId)).toEqual(['f1']);
        expect(drafts.of('b')).toBe(EMPTY_DRAFT);
    });

    it('tells written text from an empty editor', () => {
        expect(hasWrittenText('<p></p>')).toBe(false);
        expect(hasWrittenText('<p>&nbsp; </p>')).toBe(false);
        expect(hasWrittenText('<p>Hi</p>')).toBe(true);
    });
});
