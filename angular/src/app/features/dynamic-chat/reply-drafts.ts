import { changeDraft, createDrafts, draftKey, draftOf, keepDraft, type DraftRules, type DraftsState } from '@coolms/ui-client';

import { type ChatAttachmentDto } from './dynamic-chat.types';

/** What an operator wrote to a visitor and has not sent: the text, and the files waiting beside it. */
export interface Reply {
    readonly text: string;
    readonly files: readonly ChatAttachmentDto[];
}

const RULES: DraftRules<Reply> = {
    empty: { text: '', files: [] },
    isEmpty: (reply) => reply.text.trim() === '' && reply.files.length === 0,
};

/** Each conversation's unsent reply, kept while another one is open, on the drafts core Messages keeps its own with. */
export class ReplyDrafts {
    private state: DraftsState<Reply> = createDrafts();

    keep(id: string, reply: Reply): void {
        this.state = keepDraft(this.state, draftKey(id), reply, RULES);
    }

    /** The reply kept for a conversation, or an empty one. */
    of(id: string): Reply {
        return draftOf(this.state, draftKey(id), RULES);
    }

    /** One more file: an upload that ended after its conversation was left. */
    attach(id: string, file: ChatAttachmentDto): void {
        this.state = changeDraft(this.state, draftKey(id), (reply) => ({ ...reply, files: [...reply.files, file] }), RULES);
    }

    forget(id: string): void {
        this.keep(id, RULES.empty);
    }
}
