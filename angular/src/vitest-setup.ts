/**
 * The Vitest target's setup. A spec that runs on Vitest's fake timers (in place of fakeAsync, which needs zone's
 * ProxyZone and zone.js sets that up for jasmine, mocha and jest only) gets real timers back after each test.
 */
import { afterEach, vi } from 'vitest';

afterEach(() => {
    vi.useRealTimers();
});
