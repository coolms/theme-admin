import { InjectionToken, type Type } from '@angular/core';
import { isTextKind } from './text-editor.component';

/**
 * The kit editors this page draws under its bar, by the MIME types each kit registers for its editor in the admin, and
 * loaded only when a file of one of them is opened: a text file never waits for the document or spreadsheet editor.
 * The lists are the kits' own (a spec holds them to the kits' constants and registrations).
 */
export const PAGE_KIT_EDITORS: ReadonlyArray<{ readonly mimes: readonly string[]; readonly load: () => Promise<Type<unknown>> }> = [
    {
        mimes: [
            'text/x-dtmpl',
            'application/x-coolms-document+json',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
        ],
        load: () => import('@coolms/dtmpl-angular').then((kit) => kit.DtmplEditorDialogComponent),
    },
    {
        mimes: [
            'application/x-coolms-sheet+json',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
        ],
        load: () => import('@coolms/sheet-editor-angular').then((kit) => kit.SheetEditorDialogComponent),
    },
    {
        mimes: ['image/png', 'image/jpeg'],
        load: () => import('@coolms/image-editor-angular').then((kit) => kit.CoolmsImageEditorHostComponent),
    },
];

/** Whether a MIME type opens in the document editor, which needs a profile of the server's. */
export const isDocumentKind = (mimeType: string): boolean => PAGE_KIT_EDITORS[0].mimes.includes(mimeType);

/** The kit editor for a MIME type, loaded on first use; null when no kit edits it here. */
export function loadKitEditor(mimeType: string): Promise<Type<unknown>> | null {
    return PAGE_KIT_EDITORS.find((kit) => kit.mimes.includes(mimeType))?.load() ?? null;
}

/** How the page comes to the kit editor of a MIME type. */
export const KIT_EDITOR = new InjectionToken<typeof loadKitEditor>('KIT_EDITOR', { providedIn: 'root', factory: () => loadKitEditor });

/**
 * What edits a file of this MIME type here: a kit editor first (so a kind a kit owns is never opened as raw text), else
 * the page's text editor for text-like kinds, else nothing.
 */
export function pageEditorFor(mimeType: string): 'hosted' | 'text' | null {
    if (PAGE_KIT_EDITORS.some((kit) => kit.mimes.includes(mimeType))) return 'hosted';
    return isTextKind(mimeType) ? 'text' : null;
}
