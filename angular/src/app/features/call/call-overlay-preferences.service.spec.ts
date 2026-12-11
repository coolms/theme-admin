import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { IdentityApiService } from '../identity/identity-api.service';
import { CallOverlayPreferencesService } from './call-overlay-preferences.service';

/**
 * Companion to `user-calendar-preferences.service.spec.ts` for the call side of
 * the fallout, and the sharper of the two: the screen-pop overlay is
 * mounted once by the admin shell and refreshes only in its own ngOnInit, so
 * nothing re-fetches these values after boot. A save that failed to land in
 * this cache stayed un-landed for the whole session.
 *
 * `merge()` here rebuilds from a whitelist exactly as the calendar service
 * does, so a keyless bag could not put `undefined` into the overlay's
 * `autoDismissSeconds` -- it just could not put the user's value there either.
 */
describe('CallOverlayPreferencesService.update()', () => {
    const STORED = { overlayEnabled: false, autoDismissSeconds: 0, sipEndpoint: 'PJSIP/2002' };

    function setup(): CallOverlayPreferencesService {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                CallOverlayPreferencesService,
                { provide: IdentityApiService, useValue: { getSettings: () => of({ call: {} }) } },
            ],
        });

        return TestBed.inject(CallOverlayPreferencesService);
    }

 it('applies a keyed section to the live signals', () => {
        const svc = setup();

        svc.update(STORED);

 // `false` and `0` are both real user choices here -- popup off, and
 // "keep the card until I close it" -- so neither may fall back.
        expect(svc.overlayEnabled()).toBe(false);
        expect(svc.autoDismissSeconds()).toBe(0);
        expect(svc.sipEndpoint()).toBe('PJSIP/2002');
    });

 it('keeps wire junk out of the VO — a keyless bag stores nothing and changes nothing', () => {
        const svc = setup();
        svc.update(STORED);

        const hydra = { member: Object.values(STORED), totalItems: 3 };
        svc.update(hydra as unknown as Partial<typeof STORED>);

        expect(Object.keys(svc.prefs()).sort()).toEqual(
            ['autoDismissSeconds', 'overlayEnabled', 'sipEndpoint'],
        );
        expect(svc.overlayEnabled()).toBe(false);
        expect(svc.autoDismissSeconds()).toBe(0);
        expect(svc.sipEndpoint()).toBe('PJSIP/2002');
    });
});

/**
 * The write half, since the Calls pane on My Profile became Call's own
 * (Identity's `profile.tab` slot): the pane no longer hands a `(saved)` value
 * to a page handler, it saves here, and here is where the echo must land.
 */
describe('CallOverlayPreferencesService.save()', () => {
    const STORED = { overlayEnabled: false, autoDismissSeconds: 0, sipEndpoint: 'PJSIP/2002' };

    function setup(echo: unknown): { svc: CallOverlayPreferencesService; updateSettings: Mock } {
        const updateSettings = vi.fn().mockReturnValue(of(echo));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                CallOverlayPreferencesService,
                { provide: IdentityApiService, useValue: { getSettings: () => of({ call: {} }), updateSettings } },
            ],
        });

        return { svc: TestBed.inject(CallOverlayPreferencesService), updateSettings };
    }

 it('PATCHes the named section and applies the echo to the live signals', () => {
        const { svc, updateSettings } = setup({ ...STORED });

        let emitted: unknown;
        svc.save('call', STORED).subscribe(v => (emitted = v));

        expect(updateSettings).toHaveBeenCalledWith('call', STORED);
        expect(svc.overlayEnabled()).toBe(false);
        expect(svc.autoDismissSeconds()).toBe(0);
        expect(svc.sipEndpoint()).toBe('PJSIP/2002');
 // What the caller gets back is what the overlay now runs on.
        expect(emitted).toEqual(STORED);
    });

 it('a keyless echo lands nothing, and the value emitted says so', () => {
        const { svc } = setup({ member: Object.values(STORED), totalItems: 3 });

        let emitted: { sipEndpoint: string } | undefined;
        svc.save('call', STORED).subscribe(v => (emitted = v));

        expect(svc.sipEndpoint()).toBe('');
        expect(emitted?.sipEndpoint).toBe('');
    });
});
