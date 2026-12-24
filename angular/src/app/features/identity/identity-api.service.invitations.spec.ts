import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { IdentityApiClient } from '@coolms/core-angular';
import { IdentityApiService } from './identity-api.service';

/** The invitation routes as the server answers them: its lists are collections, asked for as such and unwrapped. */
describe('IdentityApiService, invitations', () => {
    const URLS = {
        invitationsUrl: '/api/v1/auth/invitations',
        invitationSpacesUrl: '/api/v1/auth/invitations/spaces',
        invitationSectionsUrl: '/api/v1/auth/invitations/sections',
        groupPresetsUrl: '/api/v1/auth/group-presets',
    };

    function service(identity: Partial<typeof URLS>): { api: IdentityApiService; http: HttpTestingController } {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ identity }) } },
                { provide: IdentityApiClient, useValue: {} },
            ],
        });
        return { api: TestBed.inject(IdentityApiService), http: TestBed.inject(HttpTestingController) };
    }

    it('unwraps the sections and the spaces from the collections the server answers', () => {
        const { api, http } = service(URLS);
        const got: unknown[] = [];
        api.getInvitationSections().subscribe(v => got.push(v));
        api.getInvitationSpaces().subscribe(v => got.push(v));
        const sections = [{ key: 'workspace', label: 'Workspace' }];
        const spaces = [{ key: 'shared', label: 'Shared', modules: [] }];
        for (const [url, member] of [[URLS.invitationSectionsUrl, sections], [URLS.invitationSpacesUrl, spaces]] as const) {
            const asked = http.expectOne(url);
            expect(asked.request.headers.get('Accept')).toBe('application/ld+json');
            asked.flush({ '@type': 'Collection', member, totalItems: member.length });
        }
        expect(got).toEqual([sections, spaces]);
        http.verify();
    });

    it('asks for all presets, in the order and with the filters given', () => {
        const { api, http } = service(URLS);
        api.getGroupPresets().subscribe();
        api.getGroupPresets({ sort: '-name', filters: ['a', 'b'] }).subscribe();

        const asked = http.match(request => request.url === URLS.groupPresetsUrl).map(one => one.request.urlWithParams);

        const first = `${URLS.groupPresetsUrl}?page=1&limit=200`;
        expect(asked).toEqual([first, `${first}&sort=-name&filter=a&filter=b`]);
    });

    it('reads the presets on past a full page', () => {
        const { api, http } = service(URLS);
        const got: number[] = [];
        api.getGroupPresets().subscribe(presets => got.push(presets.length));
        const answer = (page: number, rows: number): void => http.expectOne(`${URLS.groupPresetsUrl}?page=${page}&limit=200`)
            .flush({ member: Array.from({ length: rows }, (_, i) => ({ id: `p${page}-${i}` })) });

        answer(1, 200);
        expect(got).toEqual([]);
        answer(2, 3);

        expect(got).toEqual([203]);
        http.verify();
    });

    it('sends the address, the section and the groups', () => {
        const { api, http } = service(URLS);
        api.invite('ann@example.test', 'workspace', ['g-cal']).subscribe();
        const sent = http.expectOne(URLS.invitationsUrl);
        expect(sent.request.method).toBe('POST');
        expect(sent.request.body).toEqual({ email: 'ann@example.test', section: 'workspace', groupIds: ['g-cal'] });
        api.invite('ann@example.test', 'workspace', [], true).subscribe();
        expect(http.expectOne(URLS.invitationsUrl).request.body).toEqual({ email: 'ann@example.test', section: 'workspace', groupIds: [], again: true });
    });

    it('takes invitations only from a server that sends all three addresses', () => {
        expect(service(URLS).api.hasInvitations).toBe(true);
        for (const missing of ['invitationsUrl', 'invitationSpacesUrl', 'invitationSectionsUrl']) {
            TestBed.resetTestingModule();
            expect(service({ ...URLS, [missing]: undefined }).api.hasInvitations, missing).toBe(false);
        }
    });
});
