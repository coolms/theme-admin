import { HttpClient } from '@angular/common/http';
import { inject, provideAppInitializer, type EnvironmentProviders, type Provider } from '@angular/core';
import {
    EDITOR_MANIFEST_PROVIDER, EditorActionRegistry, EditorExtensionRegistry, provideCoolmsEditor, provideCoolmsEditorFormField, useDocumentFontTransport, type EditorManifestProvider, type EditorProfileManifest,
} from '@coolms/editor-angular';
import { AppConfigState } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';
import type { EditorsPart } from '../session/editors-config';
import { isDocumentKind } from './page-kit-editors';
import { InsertPictureHandler, PICTURE_ACTION, PICTURES_TAKEN, takesPictures } from './page-pictures';

/** The profile the document editor edits a template or a page document in. */
export const DOCUMENT_PROFILE = 'document-builder';

/** The profile a Word file is edited in: only what Word has, so no code, callouts, calculator or HTML source. */
export const WORD_PROFILE = 'word';

/** Word's own kinds, which the document editor opens with Word's tools. */
const WORD_MIMES: ReadonlySet<string> = new Set([
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
]);

/** The profile the document editor needs for a file of this kind. */
export function documentProfileFor(mimeType: string): string {
    return WORD_MIMES.has(mimeType) ? WORD_PROFILE : DOCUMENT_PROFILE;
}

/** Whether a file is a document the page has no editor profile for: it is then not opened, see {@link pageProfile}. */
export function lacksDocumentEditor(mimeType: string, editors: EditorsPart | null): boolean {
    return isDocumentKind(mimeType) && !editors?.profiles?.[documentProfileFor(mimeType)];
}

/** Toolbar actions that open what only the admin has: a form's fields, and a Markdown file to read in. */
const ADMIN_ONLY: ReadonlySet<string> = new Set(['formField.upsert', 'content.importMarkdown']);

/**
 * A profile as this page can serve it. A button whose action the page does not have is left out, but what it can draw is not:
 * its parts of a document (`extensions`) go to the buttons that stay, since a part the editor does not know is dropped from the
 * document it opens, and a save would lose it. The admin's link picker is the editor's own link dialog here, and its
 * media library a picture from the person's computer.
 */
export function pageProfile(profile: EditorProfileManifest, has: (action: string) => boolean): EditorProfileManifest {
    const named = profile.contributors.map((c) => {
        if (c.actionType === 'editor.openLinkPicker' && !has(c.actionType)) return { ...c, actionType: 'editor.openLinkDialog' };
        return c.actionType === PICTURE_ACTION && has(c.actionType) ? { ...c, label: 'Insert picture', extensions: [...c.extensions, PICTURES_TAKEN] } : c;
    });
    const kept = named.filter((c) => has(c.actionType) && !ADMIN_ONLY.has(c.actionType));
    const [first, ...rest] = kept;
    if (first === undefined) return profile;
    const parts = [...new Set([...first.extensions, ...named.filter((c) => !kept.includes(c)).flatMap((c) => c.extensions)])];
    return { ...profile, contributors: [{ ...first, extensions: parts }, ...rest] };
}

/**
 * What the document editor needs from its host: its actions and parts, its profiles from the Workspace manifest, and the
 * document fonts, read through the page's session.
 */
export function providePageDocumentEditor(): Array<Provider | EnvironmentProviders> {
    return [
        ...provideCoolmsEditor(),
        ...provideCoolmsEditorFormField(),
        provideAppInitializer(() => {
            const pictures = inject(InsertPictureHandler);
            inject(EditorActionRegistry).register(PICTURE_ACTION, pictures);
            inject(EditorExtensionRegistry).register(PICTURES_TAKEN, () => takesPictures(pictures));
            const http = inject(HttpClient);
            useDocumentFontTransport({
                json: <T>(url: string) => firstValueFrom(http.get<T>(url)),
                bytes: async (url) => new Uint8Array(await firstValueFrom(http.get(url, { responseType: 'arraybuffer' }))),
            });
        }),
        {
            provide: EDITOR_MANIFEST_PROVIDER,
            useFactory: (): EditorManifestProvider => {
                const store = inject(Store);
                const actions = inject(EditorActionRegistry);
                return {
                    getProfile: (name) => {
                        const profile = store.selectSnapshot(AppConfigState.manifest)?.editor?.profiles?.[name];
                        return profile ? pageProfile(profile, (action) => actions.has(action)) : null;
                    },
                };
            },
        },
    ];
}
