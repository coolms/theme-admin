import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FileEditorRegistry, type VfsNodeDto } from '@coolms/ui-angular';
import type { EditorMode } from '@coolms/ui-client';
import { DOCUMENTS_PATH, FILES_PATH, filesCommands } from '../vfs/files-address';
import { FilesSpaces } from '../vfs/files-spaces.service';
import type { OpenFileState } from './open-file.route';

/** Opens files at their own address, `/files/personal/docs/new.docx#edit`, so an open file has a link and Back and Close return. */
@Injectable({ providedIn: 'root' })
export class EditAddress {
    private readonly router = inject(Router);
    private readonly registry = inject(FileEditorRegistry);
    private readonly spaces = inject(FilesSpaces);

    /** Opens a File System file in its editor, Close returning to its folder with it selected; false when it has none. */
    openFromFiles(node: VfsNodeDto): boolean {
        return this.open(node, FILES_PATH, {});
    }

    /**
     * Opens a file of Documents in its editor, in Edit or in Read, Close returning to the page it was opened from; false
     * when it has none.
     */
    openFromHere(node: VfsNodeDto, mode: EditorMode = 'edit'): boolean {
        return this.open(node, DOCUMENTS_PATH, { returnTo: this.router.url }, mode);
    }

    private open(node: VfsNodeDto, base: string, state: OpenFileState, mode: EditorMode = 'edit'): boolean {
        if (this.registry.resolve(node) === null) return false;
        this.go(node.path, base, mode, state);
        return true;
    }

    /** The address of a file open in this mode; `replace` where it stands in place of another address of the same file. */
    go(path: string, base: string, mode: EditorMode, state: OpenFileState, replace = false): void {
        this.spaces.all().subscribe(spaces => {
            void this.router.navigate(filesCommands(path, spaces, base), { fragment: mode, state, replaceUrl: replace });
        });
    }
}
