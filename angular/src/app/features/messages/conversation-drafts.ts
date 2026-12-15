import { changeDraft, createDrafts, draftKey, draftOf, forgetDraftIfStill, keepDraft, type DraftRules, type DraftsState } from '@coolms/ui-client';
import type { ChatAttachmentDto, MentionRef } from './messages.types';
import type { ChosenFile } from './chat-files';

/** A quote waiting in the input: the message quoted, the words selected (null for all of it), and what the input shows. */
export interface DraftQuote {
    readonly messageId: string;
    readonly text: string | null;
    readonly senderName: string;
    /** The quoted message is the person's own. */
    readonly mine: boolean;
    readonly preview: string;
}

/** A conversation's unsent draft: its text (the editor's HTML), its attachments, its files chosen from Files, the quote waiting in it and its
 * drafted @-mentions. */
export interface ComposerDraft {
    readonly html: string;
    readonly pending: readonly ChatAttachmentDto[];
    readonly files: readonly ChosenFile[];
    readonly quote: DraftQuote | null;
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
    readonly files: readonly ChosenFile[];
    readonly quote: DraftQuote | null;
    readonly mentions: readonly MentionRef[];
    /** What the person reads beside it. */
    readonly words: string;
    /** Whether sending it again as it was could be taken: not when the server refused its files or the quoted words are gone from the original. */
    readonly retryable?: boolean;
}

export const EMPTY_DRAFT: ComposerDraft = { html: '', pending: [], files: [], quote: null, mentions: new Map() };

/** Whether HTML holds any text a person wrote (tags and non-breaking spaces aside). */
export function hasWrittenText(html: string): boolean {
    return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() !== '';
}

/** The rule a composer draft is kept by: nothing written, no attachment and no file from Files is nothing to keep. */
const COMPOSER_RULES: DraftRules<ComposerDraft> = {
    empty: EMPTY_DRAFT,
    isEmpty: draft => !hasWrittenText(draft.html) && draft.pending.length === 0 && draft.files.length === 0 && draft.quote === null,
};

/** Each conversation's unsent draft, kept while another conversation is open (@coolms/ui-client's drafts core). */
export class ConversationDrafts {
    private state: DraftsState<ComposerDraft> = createDrafts();

    /** Keeps a conversation's draft; one with no text and no attachment is forgotten. */
    keep(id: string, draft: ComposerDraft): void {
        this.state = keepDraft(this.state, draftKey(id), draft, COMPOSER_RULES);
    }

    /** The draft kept for a conversation, or an empty one. */
    of(id: string | null): ComposerDraft {
        return draftOf(this.state, id === null ? null : draftKey(id), COMPOSER_RULES);
    }

    /** Forgets a conversation's kept draft when it is still the one given (it was sent); a later one stays. */
    forgetIfStill(id: string, html: string): void {
        this.state = forgetDraftIfStill(this.state, draftKey(id), kept => kept.html === html);
    }

    /** Adds an attachment to a conversation's kept draft: an upload that finished after its conversation was left. */
    attach(id: string, attachment: ChatAttachmentDto): void {
        this.state = changeDraft(this.state, draftKey(id), draft => ({ ...draft, pending: [...draft.pending, attachment] }), COMPOSER_RULES);
    }
}

const TEXT_RULES: DraftRules<string> = { empty: '', isEmpty: text => text.trim() === '' };

/** Plain-text reply drafts by composer key (a thread's, the quick panel's), on the same drafts core. */
export class TextDrafts {
    private state: DraftsState<string> = createDrafts();

    /** Keeps a composer's text; text with nothing in it is forgotten. */
    keep(key: string, text: string): void {
        this.state = keepDraft(this.state, key, text, TEXT_RULES);
    }

    /** The text kept for a composer, or none. */
    of(key: string): string {
        return draftOf(this.state, key, TEXT_RULES);
    }

    /** Forgets a composer's text after a send, only while it is still what was sent. */
    forgetIfStill(key: string, sent: string): void {
        this.state = forgetDraftIfStill(this.state, key, kept => kept === sent);
    }
}
