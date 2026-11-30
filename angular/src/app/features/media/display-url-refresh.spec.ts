import { DestroyRef } from '@angular/core';

import {
    DISPLAY_URL_ERROR_COOLDOWN_MS,
    DISPLAY_URL_REFRESH_MS,
    DisplayUrlRefetchGate,
    isSignedDisplayUrl,
    refreshWhileVisible,
} from './display-url-refresh';

/**
 * When a listing holding signed display URLs reads itself again: on a signed
 * image's load error (once, never again within the cooldown, so a list whose
 * images keep failing cannot loop), and every 15 minutes while the page is
 * visible.
 */
describe('DisplayUrlRefetchGate', () => {
    const SIGNED = '/api/v1/vfs/files/signed/n-1?u=1&k=preview&e=2&s=abc';
    const T0     = Date.UTC(2026, 10, 30, 9, 0, 0);

    let refetches: number;
    let gate: DisplayUrlRefetchGate;

    beforeEach(() => {
        jasmine.clock().install();
        jasmine.clock().mockDate(new Date(T0));
        refetches = 0;
        gate = new DisplayUrlRefetchGate(() => refetches++);
    });
    afterEach(() => jasmine.clock().uninstall());

    it('tells a signed display URL from a stable one', () => {
        expect(isSignedDisplayUrl(SIGNED)).toBeTrue();
        expect(isSignedDisplayUrl('/api/v1/vfs/files/preview?path=%2Fmedia%2Fa.png')).toBeFalse();
        expect(isSignedDisplayUrl('/media/images/public/a.png')).toBeFalse();
        expect(isSignedDisplayUrl(null)).toBeFalse();
    });

    it('refetches once on a signed image error, and not again within 60 seconds', () => {
        expect(gate.imageFailed(SIGNED)).toBeTrue();
        expect(refetches).toBe(1);

        // The whole grid failing at once, and the refetched images failing too.
        gate.imageFailed(SIGNED);
        jasmine.clock().mockDate(new Date(T0 + DISPLAY_URL_ERROR_COOLDOWN_MS - 1));
        expect(gate.imageFailed(SIGNED)).toBeFalse();
        expect(refetches).withContext('no second error-driven refetch inside the cooldown').toBe(1);

        jasmine.clock().mockDate(new Date(T0 + DISPLAY_URL_ERROR_COOLDOWN_MS));
        expect(gate.imageFailed(SIGNED)).toBeTrue();
        expect(refetches).toBe(2);
    });

    it('ignores an error of a URL that is not signed', () => {
        expect(gate.imageFailed('/media/images/public/a.png')).toBeFalse();
        expect(gate.imageFailed('')).toBeFalse();
        expect(refetches).toBe(0);
    });

    it('is stale 15 minutes after the last full read, never before a first read', () => {
        expect(gate.isStale()).withContext('nothing read yet').toBeFalse();

        gate.markFetched();
        jasmine.clock().mockDate(new Date(T0 + DISPLAY_URL_REFRESH_MS - 1));
        expect(gate.refetchIfStale()).toBeFalse();

        jasmine.clock().mockDate(new Date(T0 + DISPLAY_URL_REFRESH_MS));
        expect(gate.refetchIfStale()).toBeTrue();
        expect(gate.refetchIfStale()).withContext('the refetch restarts the clock').toBeFalse();
        expect(refetches).toBe(1);
    });

    describe('refreshWhileVisible', () => {
        let hidden: boolean;
        let listener: (() => void) | null;
        let onDestroy: (() => void) | null;
        let doc: Document;
        let destroyRef: DestroyRef;

        beforeEach(() => {
            hidden = false;
            listener = null;
            onDestroy = null;
            doc = {
                get hidden() { return hidden; },
                addEventListener: (_: string, fn: () => void) => { listener = fn; },
                removeEventListener: (_: string, fn: () => void) => { if (listener === fn) listener = null; },
            } as unknown as Document;
            destroyRef = { onDestroy: (fn: () => void) => { onDestroy = fn; return () => {}; } } as unknown as DestroyRef;
        });

        it('refetches every 15 minutes while visible, pauses while hidden, catches up on becoming visible', () => {
            refreshWhileVisible(gate, destroyRef, doc);
            gate.markFetched();

            jasmine.clock().mockDate(new Date(T0 + DISPLAY_URL_REFRESH_MS));
            jasmine.clock().tick(60_000);
            expect(refetches).toBe(1);

            hidden = true;
            jasmine.clock().mockDate(new Date(T0 + 2 * DISPLAY_URL_REFRESH_MS));
            jasmine.clock().tick(60_000);
            expect(refetches).withContext('nothing runs while the page is hidden').toBe(1);

            hidden = false;
            listener?.();
            expect(refetches).withContext('becoming visible refetches the stale listing').toBe(2);
        });

        it('stops its timer and listener on destroy', () => {
            refreshWhileVisible(gate, destroyRef, doc);
            gate.markFetched();
            onDestroy?.();
            expect(listener).toBeNull();

            jasmine.clock().mockDate(new Date(T0 + DISPLAY_URL_REFRESH_MS));
            jasmine.clock().tick(5 * 60_000);
            expect(refetches).toBe(0);
        });
    });
});
