import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { provideStore, Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';
import { AppConfigState, ConfigService, ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import { SiteDetailPageComponent } from './site-detail.page';
import { SectionsApiService } from './sections-api.service';
import type { SiteDto, SiteSectionDto } from './sections.types';

/**
 * The section page: every card is the shared card component, framed and titled (the child cards had repeated the
 * page's class names, whose styles never reached them); people and groups by name, the mode as File System shows it,
 * the stack by its name; a redirect section shows only its target and its hosts.
 */
describe('SiteDetailPageComponent -- cards and values', () => {
    const site = {
        sectionId: 's1', slug: 'acme', label: 'Acme', host: 'acme.test', pathPrefix: null, priority: null,
        themeSlug: null, defaultLocale: null, feStack: 'ssr', feStackLabel: 'Server-rendered pages', isActive: true,
        naviTrees: [], currentUserMembership: null,
        contentRoot: {
            path: '/web/acme', ownerId: '0190aa00-0000-7000-8000-000000000001', ownerName: 'Ann Lee',
            editorGroupId: '0190aa00-0000-7000-8000-000000000002', editorGroupName: 'Acme editors', modeInt: 0o2775,
        },
    } as unknown as SiteDto;

    let fixture: ComponentFixture<SiteDetailPageComponent>;

    const navigated: unknown[][] = [];

    function open(section: Partial<SiteSectionDto>, query: Record<string, string> = {}): void {
        const api = {
            getSite: () => of(site),
            getSection: () => of({ sectionId: 's1', slug: 'acme', label: 'Acme', isActive: true, hosts: [], ...section }),
            listSiteMembers: () => of([]),
            listScriptSources: () => of([]),
        };
        const params = convertToParamMap({ slug: 'acme' });
        TestBed.configureTestingModule({
            imports: [SiteDetailPageComponent],
            providers: [
                provideStore([AppConfigState]),
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: SectionsApiService, useValue: api },
                { provide: ConfigService, useValue: { layout: () => of(null) } },
                { provide: ErrorHandlerService, useValue: { humanize: (e: HttpErrorResponse) => e.message } },
                {
                    provide: ActivatedRoute,
                    useValue: { paramMap: of(params), queryParamMap: of(convertToParamMap(query)), snapshot: { paramMap: params } },
                },
                {
                    provide: Router,
                    useValue: {
                        navigate: (...args: unknown[]) => { navigated.push(args); return Promise.resolve(true); }, events: NEVER,
                        createUrlTree: () => ({}), serializeUrl: () => '/',
                    },
                },
                {
                    provide: ElevationService,
                    useValue: { changes$: NEVER, elevated: signal(true), available: true, offerFor: () => of(true) },
                },
            ],
        });
        TestBed.inject(Store).reset({ appConfig: { loaded: true, config: { manifest: { vfs: {} } } } });
        fixture = TestBed.createComponent(SiteDetailPageComponent);
        fixture.detectChanges();
        fixture.detectChanges();
    }

    const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const titles = (): string[] =>
        Array.from(root().querySelectorAll('app-detail-card .card__title')).map(t => (t.textContent ?? '').trim());
    const text = (sel: string): string => (root().querySelector(sel)?.textContent ?? '').trim();

    it('draws every card, the child cards included, on the card component, each framed', () => {
        open({});
        expect(titles()).toEqual(expect.arrayContaining([
            'Settings', 'Other hosts', 'robots.txt', 'External scripts and styles', 'Navigation Trees', 'Content Root', 'Members',
        ]));
        for (const card of Array.from(root().querySelectorAll<HTMLElement>('app-detail-card .card'))) {
            expect(getComputedStyle(card).borderTopStyle, 'framed').toBe('solid');
        }
        document.body.appendChild(root());
        const card = root().querySelector('app-detail-card [data-part="card-count"]')!.closest('.card') as HTMLElement;
        const mid = (e: Element): number => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
        const title = card.querySelector('.card__title')!;
        const count = card.querySelector('[data-part="card-count"]')!;
        expect(Math.abs(mid(count) - mid(title)), 'the count sits beside the title, not on a line of its own').toBeLessThan(6);
    });

    it('shows the owner and the group by name, the mode as File System does, and the stack by its name', () => {
        open({});
        expect(text('[data-test="content-root-owner"]')).toBe('Ann Lee');
        expect(text('[data-test="content-root-group"]')).toBe('Acme editors');
        expect(text('[data-test="content-root-mode"]')).toBe('rwxrwsr-x');
        expect(text('[data-test="section-fe-stack"]')).toBe('Server-rendered pages');
        expect(root().textContent).not.toContain('0o2775');
    });

    it('a redirect section shows its target and its hosts, and nothing else', () => {
        open({ redirectTarget: 'https://www.acme.test', redirectStatus: 301, redirectKeepPath: true });
        expect(titles().sort()).toEqual(['Other hosts', 'Redirect']);
        expect(text('[data-test="section-redirect"]')).toContain('https://www.acme.test');
    });

    it('shows a site section\'s cards in four tabs, Settings first, the others hidden and inert', () => {
        open({});
        const tabs = Array.from(root().querySelectorAll('app-tab-strip [role="tab"]')).map(t => (t.textContent ?? '').trim());
        expect(tabs).toEqual(['Settings', 'Address', 'Content', 'Members']);
        const panel = (id: string): HTMLElement => root().querySelector(`.sd-panel[data-tab="${id}"]`)!;
        expect(panel('settings').classList).toContain('sd-panel--on');
        expect(panel('address').classList).not.toContain('sd-panel--on');
        expect(panel('address').hasAttribute('inert')).toBe(true);
        expect(panel('content').textContent).toMatch(/content root/i);
    });

    it('opens the tab the address names, and puts a tab chosen into the address', () => {
        open({}, { tab: 'address' });
        expect(root().querySelector('.sd-panel[data-tab="address"]')!.classList).toContain('sd-panel--on');
        const members = Array.from(root().querySelectorAll<HTMLElement>('app-tab-strip [role="tab"]')).find(t => t.textContent?.includes('Members'))!;
        members.click();
        expect(navigated.at(-1)?.[1]).toMatchObject({ queryParams: { tab: 'members' } });
    });

    it('a redirect section has no tabs', () => {
        open({ redirectTarget: 'https://www.acme.test', redirectStatus: 301, redirectKeepPath: true });
        expect(root().querySelector('app-tab-strip')).toBeNull();
    });
});
