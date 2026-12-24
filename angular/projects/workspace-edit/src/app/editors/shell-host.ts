import { computed, type Signal, type WritableSignal } from '@angular/core';
import { changed, type EditorShellState } from '@coolms/ui-client';
import type { EditorHost, HostedCommand, HostedEditor } from '@coolms/ui-angular';

/**
 * What a hosted kit editor is given to talk to the page: it is read-only unless the shell is in edit mode, and while
 * the page is `busy` reading the file again or writing a copy; its changes mark the shell dirty, a refusal turns the shell to view with the editor's sentence, and the editor it registers is
 * the one the page saves through. The commands it offers are for the page's bar.
 */
export function shellEditorHost(
    state: WritableSignal<EditorShellState | null>,
    busy: Signal<boolean>,
    registered: (editor: HostedEditor) => void,
    offered: (commands: Signal<readonly HostedCommand[]>) => void,
): EditorHost {
    return {
        readOnly: computed(() => state()?.mode !== 'edit' || busy()),
        changed: () => {
            const s = state();
            if (s !== null) state.set(changed(s));
        },
        refused: (reason) => {
            const s = state();
            if (s !== null) state.set({ ...s, mode: 'view', canEdit: false, reason });
        },
        register: (editor) => registered(editor),
        offer: (commands) => offered(commands),
    };
}
