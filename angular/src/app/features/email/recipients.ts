import { type Observable } from 'rxjs';

/** A recipient as the server read it. `written` is the form to send back, unchanged: a name with a comma keeps it. */
export interface RecipientDto {
    readonly name: string | null;
    readonly address: string;
    readonly written: string;
}

/** A piece the server could not read as a recipient, with its sentence. */
export interface RefusedRecipientDto {
    readonly text: string;
    readonly detail: string;
    /** It ends inside an open quote or an open "<": more of it is still to come. */
    readonly unfinished: boolean;
}

export interface RecipientsAnswerDto {
    readonly recipients: readonly RecipientDto[];
    readonly refused: readonly RefusedRecipientDto[];
}

/** Someone picked from the suggestions: name and address known apart. */
export interface PickedRecipient {
    readonly name: string | null;
    readonly address: string;
}

/** What the server is asked to read: text as typed or pasted, or someone picked. */
export type RecipientsQuestion = { readonly text: string } | { readonly picked: readonly PickedRecipient[] };

export type ReadRecipients = (question: RecipientsQuestion) => Observable<RecipientsAnswerDto>;

/** The recipients as they are sent back: as the server wrote them, or the bare address where it wrote none. */
export function writtenOf(list: readonly (PickedRecipient & { readonly written?: string })[]): string[] {
    return list.map(r => r.written ?? r.address);
}

/** The recipients of a prepared answer or a draft, as the chips' names come from. */
export function recipientsRead(list: readonly (PickedRecipient & { readonly written?: string })[]): RecipientDto[] {
    return list.map(r => ({ name: r.name, address: r.address, written: r.written ?? r.address }));
}

/** What a chip, a suggestion and a bar say of a recipient. */
export function recipientLabel(who: PickedRecipient): string {
    const name = (who.name ?? '').trim();

    return name === '' ? who.address : `${name} <${who.address}>`;
}
