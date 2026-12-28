import type { ConfirmDialogData } from '@coolms/ui-angular';

/** What a person is told before a file, a folder or a page is deleted: the server keeps it for a time, out of reach. */
export const KEPT_OUT_OF_REACH = "You won't be able to restore it yourself.";

/** The same where nothing is kept: whatever is no file, folder or page. */
export const NO_WAY_BACK = "This can't be undone.";

/** The question before one page or file is deleted, or several at once. */
export function deleteQuestion(names: readonly string[]): ConfirmDialogData {
    const one = names.length === 1;

    return question(
        one ? names[0] : `${names.length} files`,
        one ? KEPT_OUT_OF_REACH : "You won't be able to restore them yourself.",
    );
}

/** The question before something the server keeps nothing of is deleted. */
export function deleteForGoodQuestion(name: string): ConfirmDialogData {
    return question(name, NO_WAY_BACK);
}

function question(what: string, message: string): ConfirmDialogData {
    return { title: `Delete ${what}?`, message, confirmLabel: 'Delete', danger: true };
}
