/**
 * The Vitest target's setup. A spec that runs on Vitest's fake timers (in place of fakeAsync, which needs zone's
 * ProxyZone and zone.js sets that up for jasmine, mocha and jest only) gets real timers back after each test, and every spy is restored. The
 * specs lay out at a desktop size, as Karma's window did: Vitest's frame is 414 px wide by default, too narrow for a
 * pane to grow.
 */
import { afterEach, beforeAll, vi } from 'vitest';
import { page } from 'vitest/browser';

beforeAll(async () => {
    await page.viewport(1280, 900);
});

afterEach(() => {
    vi.useRealTimers();
    // Jasmine removed a spec's spies after it; Vitest keeps them until told: a spy on window or a service must not
    // outlive its test.
    vi.restoreAllMocks();
});
