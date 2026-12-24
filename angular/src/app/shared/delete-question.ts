import type { ConfirmDialogData } from '@coolms/ui-angular';

/** What a person is told before a page or a file is deleted: today the server keeps nothing of it. */
export const NO_WAY_BACK = "This can't be undone.";

/** The question before one page or file is deleted, or several at once. */
export function deleteQuestion(names: readonly string[]): ConfirmDialogData {
    return {
        title:        `Delete ${names.length === 1 ? names[0] : `${names.length} files`}?`,
        message:      NO_WAY_BACK,
        confirmLabel: 'Delete',
        danger:       true,
    };
}
