import { DestroyRef, effect, inject, Injectable, InjectionToken, Injector, type Signal, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, type UrlSegment } from '@angular/router';
import { map, type Observable } from 'rxjs';
import { filesCommands, filesPath, type FilesSpace } from './files-address';
import { FilesSpaces } from './files-spaces.service';

/**
 * A page that shows one folder at a time: where it stands in the admin, the folder open on it (empty while it has none
 * yet, and then no address is written), and how it opens one.
 */
export interface FolderPage {
    readonly base: string;
    readonly currentPath: Signal<string>;
    open(path: string): void;
}
export const FOLDER_PAGE = new InjectionToken<FolderPage>('FOLDER_PAGE');

/**
 * A page's folder and its address, kept the same: a folder opened on the page writes its address, a new entry of the
 * history, so Back and Forward walk the folders; an address that changes by itself (Back, a link) opens its folder.
 * One per page: provided by the page beside its state and its {@link FOLDER_PAGE}.
 */
@Injectable()
export class FilesAddressSync {
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly page = inject(FOLDER_PAGE);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    private readonly spaces = signal<readonly FilesSpace[] | null>(null);
    private following = false;
    /** The folder of the address written last, and those written before it whose navigation has not come round yet. */
    private written: string | null = null;
    private readonly underway = new Set<string>();

    private readonly answered = inject(FilesSpaces).all();

    /** The folder the address asks for, or null where it names none (the page's own address alone); emits null for a name that is none. */
    asked(): Observable<string | null> | null {
        const names = namesOf(this.route.snapshot.url);
        return names.length === 0 ? null : this.answered.pipe(map(spaces => filesPath(names, spaces)));
    }

    /** From now on the two follow each other. Called once the page has its first folder. */
    follow(): void {
        if (this.following) return;
        this.following = true;
        this.answered.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(spaces => this.spaces.set(spaces));
        effect(() => {
            const path = this.page.currentPath();
            const spaces = this.spaces();
            if (spaces !== null && path !== '') untracked(() => this.write(path, spaces));
        }, { injector: this.injector });
        this.route.url.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(url => this.read(url));
    }

    private write(path: string, spaces: readonly FilesSpace[]): void {
        if (path === this.written) return;
        const first = this.written === null;
        if (this.written !== null) this.underway.add(this.written);
        this.written = path;
        const commands = filesCommands(path, spaces, this.page.base);
        if (this.router.serializeUrl(this.router.createUrlTree(commands)) === this.router.url) return;
        // The address the page opened with gives way to the folder's own; every later folder is an entry of its own.
        void this.router.navigate(commands, { replaceUrl: first });
    }

    private read(url: readonly UrlSegment[]): void {
        const spaces = this.spaces();
        if (spaces === null || this.written === null) return;
        const names = namesOf(url);
        const path = filesPath(names, spaces);
        if (path === this.written) {
            this.underway.clear();
            return;
        }
        // An address written a moment ago, come round after the person went on: not a wish to go back.
        if (path === null || this.underway.delete(path)) return;
        this.written = path;
        this.page.open(path);
    }
}

const namesOf = (url: readonly UrlSegment[]): string[] => url.map(segment => segment.path);
