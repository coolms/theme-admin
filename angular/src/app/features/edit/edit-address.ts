import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router } from '@angular/router';
import { FileEditorRegistry, type VfsNodeDto } from '@coolms/ui-angular';
import { EDIT_ROUTE } from './edit.page';

/** The edit address for a file, as a router URL; Close goes to `returnTo` (a path under the admin's base). */
export function editUrl(path: string, returnTo: string | null): string {
    const query = new URLSearchParams({ path });
    if (returnTo !== null) query.set('return', returnTo);
    return `/${EDIT_ROUTE}?${query.toString()}`;
}

/** Where Close goes for a file opened from File System: its folder there, the file selected. */
export function filesReturn(base: string, path: string): string {
    const cut = path.lastIndexOf('/');
    const folder = cut > 0 ? path.slice(0, cut) : '/';
    const query = new URLSearchParams({ path: folder, select: path.slice(cut + 1) });
    return `${base}vfs?${query.toString()}`;
}

/** Opens files at the admin's edit address, so the editor has a link and Back and Close return. */
@Injectable({ providedIn: 'root' })
export class EditAddress {
    private readonly router = inject(Router);
    private readonly registry = inject(FileEditorRegistry);
    private readonly document = inject(DOCUMENT);

    /** Opens a File System file in its editor, Close returning to its folder with it selected; false when it has none. */
    openFromFiles(node: VfsNodeDto): boolean {
        return this.open(node, filesReturn(this.base(), node.path));
    }

    /** Opens a file in its editor, Close returning to the page it was opened from; false when it has none. */
    openFromHere(node: VfsNodeDto): boolean {
        return this.open(node, this.base() + this.router.url.replace(/^\//, ''));
    }

    private open(node: VfsNodeDto, returnTo: string): boolean {
        if (this.registry.resolve(node) === null) return false;
        void this.router.navigateByUrl(editUrl(node.path, returnTo));
        return true;
    }

    private base(): string {
        return new URL('.', this.document.baseURI).pathname;
    }
}
