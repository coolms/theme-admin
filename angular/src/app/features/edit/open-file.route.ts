import { inject } from '@angular/core';
import { type CanMatchFn, type Route, Router } from '@angular/router';

/** What an entry of the history keeps beside the address of an open file: where Close goes, when not to its folder. */
export interface OpenFileState { readonly returnTo?: string }

/** What an entry keeps for the folder Close goes to: the name of the file to select there. */
export interface FolderState { readonly select?: string }

/** The address names a file open in the content area: its own path, and how it is open (`#edit`, `#view`). */
export const namesAnOpenFile: CanMatchFn = (_route, segments) => {
    const under = inject(Router).getCurrentNavigation();
    const fragment = (under?.finalUrl ?? under?.extractedUrl)?.fragment;
    return segments.length > 0 && (fragment === 'edit' || fragment === 'view');
};

/** A file open at its own path, under the page whose folders it lies in (`base`); it stands before that page's route. */
export const openFileRoute = (base: string): Route => ({
    matcher: segments => ({ consumed: segments }),
    canMatch: [namesAnOpenFile],
    loadComponent: () => import('./edit.page').then(m => m.EditPage),
    data: { openFileBase: base },
});
