import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { of } from 'rxjs';
import { NaviGraphService } from '@coolms/core-angular';
import { ConfirmDialogService, UserCalendarPreferencesService } from '@coolms/ui-angular';

import { AdminTopbarProfileComponent } from './admin-topbar-profile.component';

/**
 * The top bar's user chip names who is signed in as people read them: the name, or "No name", never a login in its
 * place; the avatar's letter is that same name's first, so the two never disagree ("T" beside "Demo user"). The
 * sign-in itself is shown under the name in the account menu.
 */
describe('AdminTopbarProfileComponent -- the name on the chip', () => {
    let httpMock: HttpTestingController;

    function chip(user: Record<string, unknown>): HTMLElement {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [AdminTopbarProfileComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                provideRouter([]),
                {
                    provide:  Store,
                    useValue: {
                        selectSnapshot: () => ({
                            apiBase:  '/api/v1',
                            identity: { elevationUrl: '/api/v1/auth/elevation' },
                            navi:     { topbarNavGraph: '/api/v1/navi/topbar' },
                        }),
                        select:   () => of(user),
                        dispatch: () => of(null),
                    },
                },
                { provide: ConfirmDialogService, useValue: { open: () => of(false) } },
                {
                    provide:  NaviGraphService,
                    useValue: { loadTopbarNav: () => of([]), getTree: () => of([]), tree: () => [] },
                },
                {
                    provide:  UserCalendarPreferencesService,
                    useValue: { ensureLoaded: () => undefined, tz: () => 'UTC', dateFormat: () => 'yyyy-MM-dd', timeFormat: () => '24h' },
                },
            ],
        });
        httpMock = TestBed.inject(HttpTestingController);
        const fixture = TestBed.createComponent(AdminTopbarProfileComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const letter = (host: HTMLElement): string => text(host.querySelector('app-user-avatar'));

    afterEach(() => {
        httpMock.match(() => true).forEach(r => r.flush({
            elevated: false, expiresAt: null, ended: { reason: 'never', at: null },
            lifetimeSeconds: 900, lifetimeCeilingSeconds: 3600, mfaRequired: false, warnings: [],
        }));
        httpMock.verify();
    });

    it('shows the full name, and the avatar takes its letter from it', () => {
        const host = chip({ identifier: 'shots@example.test', firstName: 'Tess', lastName: 'Lane', fullName: 'Demo user' });

        expect(text(host.querySelector('[data-test="topbar-user-name"]'))).toBe('Demo user');
        expect(letter(host)).toBe('D');
    });

    it('puts the first and last name together when there is no full name', () => {
        const host = chip({ identifier: 'ann@example.test', firstName: 'Ann', lastName: 'Lee' });

        expect(text(host.querySelector('[data-test="topbar-user-name"]'))).toBe('Ann Lee');
        expect(letter(host)).toBe('A');
    });

    it('says "No name" for a person with none, never the login in its place', () => {
        const host = chip({ identifier: 'jane.doe@example.com' });

        const shown = text(host.querySelector('[data-test="topbar-user-name"]'));
        expect(shown).toBe('No name');
        expect(shown).not.toContain('jane.doe');
    });
});
