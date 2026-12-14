import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Dialog, type DialogRef } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';
import { parseEditorAddress } from '@coolms/ui-client';
import { AppConfigState } from '@coolms/core-angular';
import { FileEditorRegistry, type VfsNodeDto } from '@coolms/ui-angular';
import { failureWords } from '../../shared/failure-words';

/** The admin's editors address, under its base. */
export const EDIT_ROUTE = 'edit';

/** What the edit page says when it opens nothing. */
export const NO_EDITOR = 'No editor is installed for this kind of file.';

/**
 * Where Close goes, as a router URL: the address's return (a path under the admin's base, checked by the editor
 * shell) with the base taken off, or the dashboard.
 */
export function routerReturn(returnTo: string | null, base: string): string {
    if (returnTo === null || !returnTo.startsWith(base)) return '/dashboard';
    return '/' + returnTo.slice(base.length);
}

/**
 * The admin edit address, `edit?path=<file>&return=<admin path>`: opens the file in the editor registered for its
 * kind, and Close goes back to where the person came from. A file is addressed by its path, so a link can be shared
 * and Back works.
 */
@Component({
    selector: 'app-edit-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (said(); as sentence) {
            <div class="cms-page-body"><p role="alert" data-test="edit-refused">{{ sentence }}</p></div>
        }
    `,
})
export class EditPage implements OnInit {
    protected readonly said = signal<string | null>(null);
    private readonly document = inject(DOCUMENT);
    private readonly http = inject(HttpClient);
    private readonly dialog = inject(Dialog);
    private readonly router = inject(Router);
    private readonly store = inject(Store);
    private readonly registry = inject(FileEditorRegistry);
    private ref: DialogRef<unknown, unknown> | null = null;
    private left = false;

    constructor() {
        // Leaving the address by Back or a link closes the editor; its unsaved changes were asked about by the guard.
        inject(DestroyRef).onDestroy(() => {
            this.left = true;
            this.ref?.close();
        });
    }

    async ngOnInit(): Promise<void> {
        const location = this.document.location;
        const base = new URL('.', this.document.baseURI).pathname;
        const reading = parseEditorAddress(location.href, location.origin, base, base + EDIT_ROUTE);
        if (reading.kind === 'refused') {
            this.said.set(reading.reason);
            return;
        }
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '';
        let node: VfsNodeDto;
        try {
            node = await firstValueFrom(this.http.get<VfsNodeDto>(
                `${apiBase}/vfs/files?path=${encodeURIComponent(reading.address.path)}`,
                { headers: { Accept: 'application/ld+json' } },
            ));
        } catch (err: unknown) {
            this.said.set(failureWords(err));
            return;
        }
        if (this.left) return;
        const descriptor = this.registry.resolve(node);
        if (descriptor === null) {
            this.said.set(NO_EDITOR);
            return;
        }
        const back = routerReturn(reading.address.returnTo, base);
        if ((descriptor.mode ?? 'dialog') === 'drawer') {
            this.registry.openFor(node);
            void this.router.navigateByUrl(back, { replaceUrl: true });
            return;
        }
        this.ref = this.dialog.open(descriptor.component, { data: { node }, panelClass: 'cms-editor-dialog' });
        this.ref.closed.subscribe(() => {
            this.ref = null;
            if (!this.left) void this.router.navigateByUrl(back);
        });
    }
}
