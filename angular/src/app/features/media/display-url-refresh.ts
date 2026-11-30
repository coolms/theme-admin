import { DestroyRef } from '@angular/core';

/** How long a listing's display URLs are trusted before the list is read again. */
export const DISPLAY_URL_REFRESH_MS = 15 * 60_000;

/** At most one image-error-driven refetch per this window. */
export const DISPLAY_URL_ERROR_COOLDOWN_MS = 60_000;

/** How often the visible page checks whether its listing is due a refetch. */
const VISIBLE_CHECK_MS = 60_000;

/** True for a signed display URL (one that stops working after a while). */
export function isSignedDisplayUrl(url: string | null | undefined): boolean {
    return typeof url === 'string' && url.includes('/vfs/files/signed/');
}

/**
 * Decides when a listing holding signed display URLs reads itself again:
 * once its last full read is {@link DISPLAY_URL_REFRESH_MS} old, and once on a
 * signed image's load error, never more than one error-driven refetch per
 * {@link DISPLAY_URL_ERROR_COOLDOWN_MS} (a list whose images keep failing
 * cannot loop).
 */
export class DisplayUrlRefetchGate {
    private fetchedAt = Number.NEGATIVE_INFINITY;
    private lastErrorRefetchAt = Number.NEGATIVE_INFINITY;

    constructor(
        private readonly refetch: () => void,
        private readonly now: () => number = () => Date.now(),
    ) {}

    /** Records a full read of the listing (every display URL in it is fresh). */
    markFetched(): void {
        this.fetchedAt = this.now();
    }

    /** True once a read happened and its display URLs are due a refresh. */
    isStale(): boolean {
        return this.fetchedAt !== Number.NEGATIVE_INFINITY
            && this.now() - this.fetchedAt >= DISPLAY_URL_REFRESH_MS;
    }

    /** Refetches when stale; true when it did. */
    refetchIfStale(): boolean {
        if (!this.isStale()) return false;
        this.fetchedAt = this.now();
        this.refetch();
        return true;
    }

    /**
     * An image failed to load. Refetches once when its URL is a signed display
     * URL and no error-driven refetch ran within the cooldown; true when it did.
     */
    imageFailed(src: string | null | undefined): boolean {
        if (!isSignedDisplayUrl(src)) return false;
        const now = this.now();
        if (now - this.lastErrorRefetchAt < DISPLAY_URL_ERROR_COOLDOWN_MS) return false;
        this.lastErrorRefetchAt = now;
        this.fetchedAt = now;
        this.refetch();
        return true;
    }
}

/**
 * While the document is visible, refetches through the gate once the listing
 * is stale; nothing runs while it is hidden, and becoming visible refetches
 * when the listing went stale meanwhile. Timer and listener end with destroyRef.
 */
export function refreshWhileVisible(gate: DisplayUrlRefetchGate, destroyRef: DestroyRef, doc: Document = document): void {
    const check = (): void => {
        if (!doc.hidden) gate.refetchIfStale();
    };
    const timer = setInterval(check, VISIBLE_CHECK_MS);
    doc.addEventListener('visibilitychange', check);
    destroyRef.onDestroy(() => {
        clearInterval(timer);
        doc.removeEventListener('visibilitychange', check);
    });
}
