import { Injectable, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

/**
 * The version of one page's details (its package node's stored extras) in one open editor. The sections editor, the
 * Fields panel and the page-size control all save that one node, so they name one version: a read gives it, each
 * save names it (If-Match) and takes the version it wrote (its ETag), and a refusal (412: saved elsewhere meanwhile,
 * 404: deleted) stops every save of the details until they are read again. Provided by the page editor, so each
 * editor keeps its own; a part opened on its own makes its own.
 */
@Injectable()
export class PageDetailsVersion {
    private readonly current = signal<string | null>(null);
    private readonly refusal = signal<'changed' | 'deleted' | null>(null);

    /** Why the details can no longer be saved over, until they are read again; null while they can. */
    readonly conflict = this.refusal.asReadonly();

    /** How many times the details were asked to be read again: each part that reads them reads again when it moves. */
    readonly reloads = signal(0);

    /**
     * A read's version. The first read sets it. A later read naming another version means the details moved between
     * the reads, and saving what either read showed could undo the other: that counts as saved elsewhere.
     */
    read(version: string | null | undefined): void {
        if (version === null || version === undefined || version === '') return;
        const now = this.current();
        if (now === null) this.current.set(version);
        else if (now !== version) this.refusal.set('changed');
    }

    /** The version a save names; null when none was read or a save was refused (nothing is saved then). */
    forSave(): string | null {
        return this.refusal() === null ? this.current() : null;
    }

    /** A save's answer: the version it wrote, which the next save names. */
    wrote(version: string | null): void {
        if (version !== null && version !== '') this.current.set(version);
    }

    /** A save's error: true when it was the details moving on (412) or going (404), which stops every save. */
    refused(err: unknown): boolean {
        if (!(err instanceof HttpErrorResponse) || (err.status !== 412 && err.status !== 404)) return false;
        this.refusal.set(err.status === 412 ? 'changed' : 'deleted');
        return true;
    }

    /** Read the details again: the version is forgotten, and every part that reads them reads them now. */
    reload(): void {
        this.current.set(null);
        this.refusal.set(null);
        this.reloads.update(n => n + 1);
    }
}

/** The version a save answers in its ETag, without quotes or the weak mark; null when it sends none. */
export function etagVersion(etag: string | null): string | null {
    const v = (etag ?? '').replace(/^W\//, '').replace(/"/g, '').trim();
    return v === '' ? null : v;
}
