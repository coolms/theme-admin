import { ChatMessageDto } from './messages.types';

/**
 * How a conversation's messages are laid out: a visitor conversation (Dynamic Chat) as bubbles, every other kind as
 * flat rows (avatar, name, time and the text at full width; one's own messages on the left like everyone's).
 */
export type MessageLayout = 'rows' | 'bubbles';

/** The layout a conversation's kind, as the server declares it, reads in. */
export function messageLayoutOf(kind: string | null | undefined): MessageLayout {
    return kind === 'dynamic_chat' ? 'bubbles' : 'rows';
}

/** Messages from one person closer together than this read as one run: one avatar and name over them. */
export const RUN_GAP_MS = 5 * 60 * 1000;

/**
 * Whether a message begins a run: the first of a day group, another sender than the message above it, or more than
 * {@link RUN_GAP_MS} after it. A message with an unreadable time never joins the run above it.
 */
export function startsRun(m: Pick<ChatMessageDto, 'senderParticipantId' | 'createdAt'>,
                          prev: Pick<ChatMessageDto, 'senderParticipantId' | 'createdAt'> | null): boolean {
    if (!prev || prev.senderParticipantId !== m.senderParticipantId) {
        return true;
    }
    const at = Date.parse(m.createdAt ?? '');
    const before = Date.parse(prev.createdAt ?? '');
    if (Number.isNaN(at) || Number.isNaN(before)) {
        return true;
    }
    return at - before > RUN_GAP_MS;
}

/**
 * A run's follow-up time without the day period, for the narrow column beside it: "9:51 AM" reads "9:51", a 24-hour
 * "09:51" stays as it is. The full time is its tooltip.
 */
export function compactTime(full: string): string {
    return full.replace(/[\s ]*(?:[AaPp]\.?\s?[Mm]\.?)$/, '');
}
