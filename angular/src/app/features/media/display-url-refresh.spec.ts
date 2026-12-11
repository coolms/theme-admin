import { vi } from 'vitest';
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
        vi.useFakeTimers();
        vi.setSystemTime(new Date(T0));
        refetches = 0;
        gate = new DisplayUrlRefetchGate(() => refetches++);
    });
    afterEach(() => vi.useRealTimers());

    it('tells a signed display URL from a stable one', () => {
        expect(isSignedDisplayUrl(SIGNED)).toBe(true);
        expect(isSignedDisplayUrl('/api/v1/vfs/files/preview?path=%2Fmedia%2Fa.png')).toBe(false);
        expect(isSignedDisplayUrl('/media/images/public/a.png')).toBe(false);
        expect(isSignedDisplayUrl(null)).toBe(false);
    });

    it('refetches once on a signed image error, and not again within 60 seconds', () => {
        expect(gate.imageFailed(SIGNED)).toBe(true);
        expect(refetches).toBe(1);

        // The whole grid failing at once, and the refetched images failing too.
        gate.imageFailed(SIGNED);
        vi.setSystemTime(new Date(T0 + DISPLAY_URL_ERROR_COOLDOWN_MS - 1));
        expect(gate.imageFailed(SIGNED)).toBe(false);
        expect(refetches, 'no second error-driven refetch inside the cooldown').toBe(1);

        vi.setSystemTime(new Date(T0 + DISPLAY_URL_ERROR_COOLDOWN_MS));
        expect(gate.imageFailed(SIGNED)).toBe(true);
        expect(refetches).toBe(2);
    });

    it('ignores an error of a URL that is not signed', () => {
        expect(gate.imageFailed('/media/images/public/a.png')).toBe(false);
        expect(gate.imageFailed('')).toBe(false);
        expect(refetches).toBe(0);
    });

    it('is stale 15 minutes after the last full read, never before a first read', () => {
        expect(gate.isStale(), 'nothing read yet').toBe(false);

        gate.markFetched();
        vi.setSystemTime(new Date(T0 + DISPLAY_URL_REFRESH_MS - 1));
        expect(gate.refetchIfStale()).toBe(false);

        vi.setSystemTime(new Date(T0 + DISPLAY_URL_REFRESH_MS));
        expect(gate.refetchIfStale()).toBe(true);
        expect(gate.refetchIfStale(), 'the refetch restarts the clock').toBe(false);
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

            vi.setSystemTime(new Date(T0 + DISPLAY_URL_REFRESH_MS));
            vi.advanceTimersByTime(60_000);
            expect(refetches).toBe(1);

            hidden = true;
            vi.setSystemTime(new Date(T0 + 2 * DISPLAY_URL_REFRESH_MS));
            vi.advanceTimersByTime(60_000);
            expect(refetches, 'nothing runs while the page is hidden').toBe(1);

            hidden = false;
            listener?.();
            expect(refetches, 'becoming visible refetches the stale listing').toBe(2);
        });

        it('stops its timer and listener on destroy', () => {
            refreshWhileVisible(gate, destroyRef, doc);
            gate.markFetched();
            onDestroy?.();
            expect(listener).toBeNull();

            vi.setSystemTime(new Date(T0 + DISPLAY_URL_REFRESH_MS));
            vi.advanceTimersByTime(5 * 60_000);
            expect(refetches).toBe(0);
        });
    });
});
