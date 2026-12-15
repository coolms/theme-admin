import { kindsThatOpen as kindsWhoseEditorIsHere, type CreatableKind } from '@coolms/ui-client';

/**
 * For each editor a kind can name (its `opensWith.editor`), a type the admin's editor registry is asked about: a kind
 * is offered for creating only if what it makes then opens here. An editor the admin does not know, or one whose
 * type no editor is registered for, takes the kind out of the list. The image editor opens images from Media and the
 * File System outside the registry, so it answers for itself.
 */
const PROBE: Readonly<Record<string, string | true>> = {
    word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    spreadsheet: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    code: 'text/plain',
    image: true,
};

/** Whether what a kind creates opens in this admin: the editor it names is one the admin has. */
export function opensHere(kind: Pick<CreatableKind, 'opensWith'>, hasEditorForMime: (mime: string | null) => boolean): boolean {
    const editor = kind.opensWith?.editor ?? null;
    if (editor === null) {
        return false;
    }
    const probe = PROBE[editor];
    if (probe === undefined) {
        return false;
    }
    return probe === true || hasEditorForMime(probe);
}

/** The kinds to offer: those that open where they are made. */
export function kindsThatOpenHere<K extends Pick<CreatableKind, 'opensWith'>>(
    kinds: ReadonlyArray<K>,
    hasEditorForMime: (mime: string | null) => boolean,
): K[] {
    // The shared rule (a kind naming no editor, or one this host lacks, is left out); the probes say which editors are here.
    return kindsWhoseEditorIsHere(kinds, (editor) => {
        const probe = PROBE[editor];
        return probe !== undefined && (probe === true || hasEditorForMime(probe));
    });
}
