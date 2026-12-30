import type { ToastInput } from '@coolms/ui-angular';

/** Who was invited, and what became of the mail with the link. */
export interface InvitedPerson {
    readonly email:  string;
    /** Whether the mail could be handed over for sending. */
    readonly mailed: boolean;
    /** Whether the server keeps its mail on its own machine: the mail was made and reaches nobody. */
    readonly kept:   boolean;
}

/** What is said after an invitation: never more than the server knows. That a mail arrived, it does not. */
export function invitedWords({ email, mailed, kept }: InvitedPerson): ToastInput {
    if (!mailed) return { type: 'error', message: `${email} is invited, but the email could not be sent` };
    if (kept) {
        return {
            type: 'warning',
            message: `${email} is invited, but the email stays on this machine. Invite from the public address of the site.`,
        };
    }
    return { type: 'success', message: `The invitation is on its way to ${email}` };
}
