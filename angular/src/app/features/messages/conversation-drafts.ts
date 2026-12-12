import type { ChatAttachmentDto, MentionRef } from './messages.types';

/** A conversation's unsent draft: its text (the editor's HTML), its attachments and its drafted @-mentions. */
export interface ComposerDraft {
    readonly html: string;
    readonly pending: readonly ChatAttachmentDto[];
    readonly mentions: ReadonlyMap<string, string>;
}

/** A message the server did not take: kept in its own conversation until it is sent again or dismissed. */
export interface FailedSend {
    readonly clientId: string;
    readonly conversationId: string;
    /** What the composer held when it was sent, to tell it from what was written after. */
    readonly draftHtml: string;
    readonly body: string;
    readonly attachments: readonly ChatAttachmentDto[];
    readonly mentions: readonly MentionRef[];
    /** What the person reads beside it. */
    readonly words: string;
}

export const EMPTY_DRAFT: ComposerDraft = { html: '', pending: [], mentions: new Map() };

/** Whether HTML holds any text a person wrote (tags and non-breaking spaces aside). */
export function hasWrittenText(html: string): boolean {
    return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() !== '';
}

/** Each conversation's unsent draft, kept while another conversation is open. */
export class ConversationDrafts {
    private readonly byConversation = new Map<string, ComposerDraft>();

    /** Keeps a conversation's draft; one with no text and no attachment is forgotten. */
    keep(id: string, draft: ComposerDraft): void {
        if (hasWrittenText(draft.html) || draft.pending.length > 0) {
            this.byConversation.set(id, draft);
        } else {
            this.byConversation.delete(id);
        }
    }

    /** The draft kept for a conversation, or an empty one. */
    of(id: string | null): ComposerDraft {
        return (id === null ? undefined : this.byConversation.get(id)) ?? EMPTY_DRAFT;
    }

    /** Forgets a conversation's kept draft when it is still the one given (it was sent); a later one stays. */
    forgetIfStill(id: string, html: string): void {
        if (this.byConversation.get(id)?.html === html) {
            this.byConversation.delete(id);
        }
    }

    /** Adds an attachment to a conversation's kept draft: an upload that finished after its conversation was left. */
    attach(id: string, attachment: ChatAttachmentDto): void {
        const draft = this.of(id);
        this.keep(id, { ...draft, pending: [...draft.pending, attachment] });
    }
}
