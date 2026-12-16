import { computed, type WritableSignal } from '@angular/core';
import { changed, type EditorShellState } from '@coolms/ui-client';
import type { EditorHost, HostedEditor } from '@coolms/ui-angular';

/**
 * What a hosted kit editor is given to talk to the page: it is read-only unless the shell is in edit mode, its changes
 * mark the shell dirty, a refusal turns the shell to view with the editor's sentence, and the editor it registers is
 * the one the page saves through.
 */
export function shellEditorHost(
    state: WritableSignal<EditorShellState | null>,
    registered: (editor: HostedEditor) => void,
): EditorHost {
    return {
        readOnly: computed(() => state()?.mode !== 'edit'),
        changed: () => {
            const s = state();
            if (s !== null) state.set(changed(s));
        },
        refused: (reason) => {
            const s = state();
            if (s !== null) state.set({ ...s, mode: 'view', canEdit: false, reason });
        },
        register: (editor) => registered(editor),
    };
}
