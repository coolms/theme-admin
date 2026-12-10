import { DestroyRef, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, firstValueFrom, of, shareReplay, switchMap } from 'rxjs';
import type { DefinitionCatalogDto } from './definitions.types';

/**
 * A definition's catalog row, read one read at a time: a new read ends the one before it, so an earlier answer that
 * arrives late never replaces a later one (a save's read answering after the deploy's). A failed read leaves no row.
 */
export class CatalogRowReader {
    /** The row the latest read answered; null before one did, or when it failed. */
    readonly row = signal<DefinitionCatalogDto | null>(null);
    private readonly reads = new Subject<Observable<DefinitionCatalogDto | null>>();

    constructor(destroyRef: DestroyRef) {
        this.reads.pipe(
            switchMap(read => read),
            takeUntilDestroyed(destroyRef),
        ).subscribe(row => this.row.set(row));
    }

    /** Reads the row again; the read before it, if still going, is ended. */
    read(source: Observable<DefinitionCatalogDto | null>): void {
        this.reads.next(this.once(source));
    }

    /** Reads the row again and answers it, for a step that needs the versions as they stand now. */
    fresh(source: Observable<DefinitionCatalogDto | null>): Promise<DefinitionCatalogDto | null> {
        const read = this.once(source);
        this.reads.next(read);
        return firstValueFrom(read);
    }

    private once(source: Observable<DefinitionCatalogDto | null>): Observable<DefinitionCatalogDto | null> {
        return source.pipe(catchError(() => of(null)), shareReplay(1));
    }
}
