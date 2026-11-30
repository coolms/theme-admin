import { provideHttpClient, withXhr } from '@angular/common/http';
import { of } from 'rxjs';
import { DeclaredSettingsService } from './declared-settings.service';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { paginateFlow } from '@coolms/document-engine';
import { ComponentRegistry, FormRenderDefinition, NaviGraphService, ThemeService } from '@coolms/core-angular';
import { ProfileSection } from './identity.types';
import { DynamicFormComponent, UserCalendarPreferencesService } from '@coolms/ui-angular';
import { ProfileCalendarTabComponent } from './profile-calendar-tab.component';
import { ProfilePageComponent } from './profile-page.component';

/**
 * My Profile -- the three save handlers, RUN.
 *
 * This file exists because it could not. `ProfilePageComponent` imports
 * `DynamicFormComponent`, whose rich-text field pulls `@coolms/editor-angular`
 * -> `@coolms/document-engine`; the engine's `index.ts` uses ESM-correct
 * `'./layout/page-layout.js'` specifiers against `.ts` sources, and the old
 * `@angular-devkit/build-angular:karma` builder was webpack with no
 * `resolve.extensionAlias`, so it could not follow them. Importing this page
 * from any spec killed the WHOLE suite at build time -- ~40 "Can't resolve
 * './layout/x.js'" errors, "Found 1 load error", zero specs executed. The
 * `test` target now runs `@angular/build:karma`, which shares the `build`
 * target's esbuild resolution, so the two agree by construction.
 *
 * `profile-settings-echo.spec.ts` covers the same fallout from the
 * OUTSIDE: it drives the real ApiService and the real preference services, but
 * where the page's handlers merge the echo it has to REPLICATE those lines by
 * hand. A hand-copied line proves nothing about the line it copies -- delete
 * `this.calPrefs.update(updated)` from `saveCalendarPrefs` and that spec stays
 * green while every calendar widget on screen silently keeps the pre-save
 * timezone. This file closes that gap: it renders the real page and lets the
 * real handlers do the merging.
 *
 * The fake backend models API Platform's content negotiation rather than
 * hardcoding a good response, so these stay regression tests: a section is a
 * MAP, and ld+json renders a map as a Hydra Collection with the KEYS STRIPPED.
 * The spec never picks the good shape -- the `Accept` header the code sends does.
 */
describe('ProfilePageComponent — save handlers over a real render', () => {
    const THEME_CACHE_KEY  = 'coolms_theme';
    const ACCENT_CACHE_KEY = 'coolms_accent';

    const API_BASE          = '/api/v1';
    const ME_URL            = '/api/v1/auth/me';
    const SETTINGS_URL      = '/api/v1/auth/me/settings';
    const SECTIONS_URL      = '/api/v1/auth/me/settings/sections';
    const CALENDAR_LIST_URL    = `${API_BASE}/calendar`;
    const TIMEZONE_OPTIONS_URL = `${API_BASE}/options/calendar.timezones`;

    const MANIFEST = {
        apiBase: API_BASE,
        identity: {
            meUrl:               ME_URL,
            settingsUrl:         SETTINGS_URL,
            settingsSectionsUrl: SECTIONS_URL,
            settingsSectionUrl:  '/api/v1/auth/me/settings/{section}',
        },
        platformDefaults: {
            timezone:   'UTC',
            dateFormat: 'yyyy-MM-dd',
            timeFormat: '24h',
            weekStart:  'monday',
        },
    };

    /**
     * The three sections the page routes three different ways: Identity's own
     * bespoke Calendar pane, another module's pane through the `profile.tab`
     * slot, and the generic form. The slot's section is spec-owned (`guest`),
     * bound below to a stub: the page must know no module by name, so this
     * spec names none either -- Call's real pane has its own spec in
     * features/call.
     */
    const SECTIONS: ProfileSection[] = [
        { section: 'calendar',    label: 'Calendar',    icon: 'calendar', formId: 'calendar:user_preferences' },
        { section: 'guest',       label: 'Guest',       icon: 'plug',     formId: 'guest:settings' },
        { section: 'preferences', label: 'Preferences', icon: 'sliders',  formId: 'identity:user_preferences' },
    ];

    /** A module's pane, as the slot contract has it: one input, `section`, and the pane owns the rest. */
    @Component({
        selector: 'spec-profile-guest-pane',
        standalone: true,
        template: `<p class="guest-pane">pane for {{ section() }}</p><button class="guest-save">Save</button>`,
    })
    class SpecProfileGuestPane {
        readonly section = input.required<string>();
    }

    // The registry is a static map shared by the whole suite, so the key is
    // spec-owned: nothing in the app binds `profile.tab:guest`.
    ComponentRegistry.register('profile.tab:guest', SpecProfileGuestPane);

    /** What GET /auth/me/settings serves -- i.e. what the user had on load. */
    const SETTINGS_ON_LOAD = {
        region: {
            timezone:   'Europe/Kyiv',
            dateFormat: 'yyyy-MM-dd',
            timeFormat: '24h',
            weekStart:  'monday',
        },
        // The keys this section held before region: the page must not read them.
        calendar: {
            tz:                  'UTC',
            dateFormat:          'yyyy-MM-dd',
            timeFormat:          '24h',
            weekStart:           'monday',
            defaultCalendarSlug: null,
        },
        guest: {
            anything: 'the page stores it and hands the pane nothing but the section name',
        },
        preferences: {
            theme:       'light',
            accentColor: '#112233',
            locale:      'en',
            pageSize:    20,
        },
    };

    const USER = {
        id:             'u-1',
        identifier:     'jane.doe@example.com',
        identifierType: 'email',
        isVerified:     true,
        identifiers:    [],
        avatarUrl:      null,
        avatarColor:    null,
        firstName:      'Jane',
        lastName:       'Doe',
        fullName:       'Jane Doe',
        roles:          ['ROLE_ADMIN'],
        isActive:       true,
        lastLoginAt:    null,
        createdAt:      '2026-01-01T00:00:00+00:00',
        primaryGroup:   null,
        groups:         [],
        groupsCount:    0,
        uiPrefs:        {},
    };

    /**
     * A two-field render definition for the generic Preferences tab -- the two
     * fields `saveSection` actually reads off the echo. Plain `text` controls:
     * the widget is not what is under test, the handler is.
     */
    const PREFERENCES_FORM: FormRenderDefinition = {
        id:      'identity:user_preferences',
        context: 'create',
        layout:  [{ type: 'theme' }, { type: 'accentColor' }],
        items:   [
            {
                alias: 'theme', type: 'text', label: 'Theme',
                required: false, readonly: false, locked: false, private: false, validators: [],
            },
            {
                alias: 'accentColor', type: 'text', label: 'Accent',
                required: false, readonly: false, locked: false, private: false, validators: [],
            },
        ],
        actions: [],
    };

    let fixture:   ComponentFixture<ProfilePageComponent>;
    let page:      ProfilePageComponent;
    let http:      HttpTestingController;
    let calPrefs:  UserCalendarPreferencesService;
    let theme:     ThemeService;

    /**
     * API Platform's content negotiation for a settings section, modelled.
     * A request that did not ask for plain JSON gets the Hydra shape, keys and
     * all -- which is to say, no keys.
     */
    function flushSection(req: TestRequest, body: Record<string, unknown>): void {
        if ('application/json' === req.request.headers.get('Accept')) {
            req.flush(body);
            return;
        }
        req.flush({
            '@context':  '/api/contexts/Settings',
            '@type':     'Collection',
            member:      Object.values(body),
            totalItems:  Object.keys(body).length,
        });
    }

    /** The PATCH a save handler issues, answered with the merged bag as the server does. */
    function flushSave(section: string, stored: Record<string, unknown>): void {
        flushSection(http.expectOne(`${SETTINGS_URL}/${section}`), stored);
    }

    /**
     * The declared read the calendar prefs make after a region is applied, answered as the server does: the region
     * section, each key with its declaration, the value in force, the person's own and whether it is locked. A UI kit
     * whose prefs make no such read leaves none open, and none is answered.
     */
    function flushDeclaredRegion(own: Record<string, unknown>): void {
        const defaults: Record<string, unknown> = {
            language:   'en',
            timezone:   MANIFEST.platformDefaults.timezone,
            dateFormat: MANIFEST.platformDefaults.dateFormat,
            timeFormat: MANIFEST.platformDefaults.timeFormat,
            weekStart:  MANIFEST.platformDefaults.weekStart,
        };
        const declared: Record<string, { type: string; label: string; choices: string[] }> = {
            language:   { type: 'language', label: 'Language',       choices: [] },
            timezone:   { type: 'timezone', label: 'Time zone',      choices: ['automatic'] },
            dateFormat: { type: 'choice',   label: 'Date format',    choices: ['yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy', 'dd MMM yyyy', 'MMM d, yyyy'] },
            timeFormat: { type: 'choice',   label: 'Time format',    choices: ['12h', '24h'] },
            weekStart:  { type: 'choice',   label: 'Week starts on', choices: ['monday', 'sunday'] },
        };
        const answer = [{
            section: 'region',
            label:   'Language & region',
            icon:    'globe',
            version: 'region-version',
            keys:    Object.entries(declared).map(([key, d]) => ({
                key, type: d.type, default: defaults[key], label: d.label, min: null, max: null, choices: d.choices,
                nullable: false, readOnly: false, serverChecked: false,
                value: own[key] ?? defaults[key], own: own[key] ?? null, locked: false,
            })),
        }];
        http.match(`${SETTINGS_URL}/declared`).forEach(req => req.flush(answer));
    }

    /** Switch tabs the way the tab bar does, and settle the new tab body. */
    function openTab(section: string): void {
        page.activeTab.set(section);
        fixture.detectChanges();
    }

    beforeEach(() => {
        localStorage.removeItem(THEME_CACHE_KEY);
        localStorage.removeItem(ACCENT_CACHE_KEY);

        TestBed.configureTestingModule({
            imports: [ProfilePageComponent],
            providers: [
                provideHttpClient(withXhr()),
                provideHttpClientTesting(),
                { provide: DeclaredSettingsService, useValue: { read: () => of([]) } },
 // Covers both roles this graph asks of the store: the API
 // manifest (ApiService, FormRenderService, ThemeService) and
 // `AuthState.currentUser` (the calendar prefs' personal-calendar
 // fallback). The manifest object carries no `id`, so that
 // fallback resolves to null -- nothing here leans on it.
                { provide: Store, useValue: { selectSnapshot: () => MANIFEST } },
            ],
        });

        http      = TestBed.inject(HttpTestingController);
        calPrefs  = TestBed.inject(UserCalendarPreferencesService);
        theme     = TestBed.inject(ThemeService);

        fixture = TestBed.createComponent(ProfilePageComponent);
        page    = fixture.componentInstance;

 // ngOnInit's forkJoin -- the page renders nothing until all three land.
        fixture.detectChanges();
        http.expectOne(ME_URL).flush(USER);
        http.expectOne(SECTIONS_URL).flush({ member: SECTIONS });
        http.expectOne(SETTINGS_URL).flush(SETTINGS_ON_LOAD);
        flushDeclaredRegion(SETTINGS_ON_LOAD.region);
        fixture.detectChanges();
    });

    afterEach(() => {
        http.verify();
        localStorage.removeItem(THEME_CACHE_KEY);
        localStorage.removeItem(ACCENT_CACHE_KEY);
        document.documentElement.removeAttribute('data-theme');
        document.documentElement.style.removeProperty('--cms-accent');
    });

 // -- The builder itself ---------------------------------------------------

    /**
     * The pin on the change that made this file possible. `paginateFlow` is the
     * export webpack named when it gave up ("export 'paginateFlow' was not
     * found in '@coolms/document-engine' (module has no exports)") -- under the
     * old builder the engine resolved to an empty module, so every symbol was
     * undefined and the bundle never linked. Should `test` ever drift back to a
     * resolver that cannot follow the engine's `./x.js` specifiers to its `.ts`
     * sources, this fails as a one-line diagnosis instead of ~40 opaque
     * "Can't resolve" errors and a suite that executes nothing.
     */
 it('resolves @coolms/document-engine to real code, not an empty module', () => {
        expect(typeof paginateFlow).toBe('function');
    });

 it('renders the page, so every component it imports is reachable from a spec', () => {
        expect(page.user()?.fullName).toBe('Jane Doe');
        expect(page.sections().length).toBe(3);
        expect(fixture.nativeElement.textContent).toContain('Jane Doe');
    });

 // -- ngOnInit seeding -----------------------------------------------------

 it('seeds the calendar prefs from the load response: the zone from region, never the calendar section', () => {
 // The service is shared with widgets mounted elsewhere in the shell,
 // so the page loading is what saves it a request.
        expect(calPrefs.tz()).toBe('Europe/Kyiv');
    });

 // -- saveCalendarPrefs ----------------------------------------------------

    const CALENDAR_SAVED = {
        tz:                  'Europe/Berlin',
        dateFormat:          'dd.MM.yyyy',
        timeFormat:          '12h' as const,
        weekStart:           'sunday' as const,
        defaultCalendarSlug: 'team-ops',
    };

 it('a Region saved as automatic leaves the explicit zone behind: the device zone, or the default', () => {
        expect(calPrefs.tz()).toBe('Europe/Kyiv');

        page.declaredSaved('region');
        http.expectOne(SETTINGS_URL).flush({
            ...SETTINGS_ON_LOAD,
            region: { ...SETTINGS_ON_LOAD.region, timezone: 'automatic' },
        });
        flushDeclaredRegion({ ...SETTINGS_ON_LOAD.region, timezone: 'automatic' });
 // The console's declared read answered with no time zone setting: nothing is known about the person, so the
 // device's zone, told to the server.
        http.expectOne(`${SETTINGS_URL}/declared?host=console`).flush([]);
        const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
        http.expectOne('/api/v1/auth/me/device-timezone').flush(null, { status: 204, statusText: 'No Content' });

        expect(calPrefs.tz()).toBe(device);
    });

 it('saveCalendarPrefs moves the default calendar, and leaves the zone and formats to region', () => {
        expect(calPrefs.tz()).toBe('Europe/Kyiv');

        page.saveCalendarPrefs('calendar', CALENDAR_SAVED);
        flushSave('calendar', { ...CALENDAR_SAVED });

 // Each of these is read by something already on screen: FullCalendar's
 // timeZone and firstDay, MiniCalendar, the date/time formatting
 // service, the topbar calendar quick-access. The handler's
 // `this.calPrefs.update(updated)` is the only thing that moves them.
        expect(calPrefs.defaultCalendarSlug()).toBe('team-ops');
 // A calendar echo still carrying the keys region took over moves none of them.
        expect(calPrefs.tz()).toBe('Europe/Kyiv');
        expect(calPrefs.dateFormat()).toBe('yyyy-MM-dd');
        expect(calPrefs.timeFormat()).toBe('24h');
        expect(calPrefs.weekStart()).toBe('monday');
        expect(calPrefs.firstDay()).toBe(1);
    });

 it('saveCalendarPrefs caches the echo under its section and clears the spinner', () => {
        page.saveCalendarPrefs('calendar', CALENDAR_SAVED);
        expect(page.savingCalendar()).withContext('spinner during the request').toBeTrue();

        flushSave('calendar', { ...CALENDAR_SAVED });

 // `settings()[section]` is what re-seeds a tab body when the user
 // leaves the tab and comes back; a keyless bag there sends the tab to
 // its hardcoded defaults, and the next Save writes THOSE to the server.
        expect(page.settings()['calendar']).toEqual(CALENDAR_SAVED);
        expect(page.savingCalendar()).toBeFalse();
    });

 it('the Calendar tab, re-opened after a save, offers the saved values back', () => {
        page.saveCalendarPrefs('calendar', CALENDAR_SAVED);
        flushSave('calendar', { ...CALENDAR_SAVED });

 // Switching to the tab builds the body from `settings()[section]`, so
 // this runs the cache the handler just wrote through the real
 // component, exactly as a user returning to the tab would. Fed a
 // keyless bag the tab falls to UTC / yyyy-MM-dd / 24h / monday and the
 // next Save writes THOSE over what the user actually stored.
        // The default-calendar list is asked only where the account's navigation offers Calendar.
        TestBed.inject(NaviGraphService).adminNav.set([{ id: 'calendars', path: '/calendars', title: 'Calendars', parentId: null, sortOrder: 0, isActive: true, isVisible: true, meta: { resource: '/api/v1/calendar' }, children: [] }]);
        openTab('calendar');
        TestBed.flushEffects();
        http.expectOne(CALENDAR_LIST_URL).flush({ member: [] });
 // The tab's timezone picker is a lazy-select over the
 // `calendar.timezones` OptionSource -- rows keyed by `value`, not `id`.
        fixture.detectChanges();

        const tab = fixture.debugElement
            .query(de => de.componentInstance instanceof ProfileCalendarTabComponent)
            .componentInstance as ProfileCalendarTabComponent;

        expect(tab.defaultCalendarSlug).toBe('team-ops');
    });

 it('a failed calendar save leaves the previous prefs alone and stops the spinner', () => {
        page.saveCalendarPrefs('calendar', CALENDAR_SAVED);
        http.expectOne(`${SETTINGS_URL}/calendar`).flush({ detail: 'nope' }, { status: 422, statusText: 'Unprocessable' });

 // A half-applied save is worse than a failed one: the widgets would
 // show a timezone the server does not have.
        expect(calPrefs.tz()).toBe('Europe/Kyiv');
        expect(page.settings()['calendar']).toEqual(SETTINGS_ON_LOAD.calendar);
        expect(page.savingCalendar()).toBeFalse();
    });

 // -- the settings layout -------------------------------------------------

 it('the settings layout: the card heads the section list, each entry opens its pane, Personal saves through its pane', () => {
        const host = fixture.nativeElement as HTMLElement;
        const column = host.querySelector('.cms-settings-shell__list') as HTMLElement;
        const nav = column.querySelector('nav') as HTMLElement;
        expect(column.firstElementChild?.getAttribute('data-test')).withContext('the card heads the list column').toBe('profile-card');
        expect(nav.querySelector('[data-test="profile-card"]')).withContext('outside the navigation of the sections').toBeNull();
        expect(column.querySelector('[data-test="profile-card"] app-user-avatar')).withContext('the avatar is on the card').not.toBeNull();

        const entries = () => [...nav.querySelectorAll<HTMLButtonElement>('.cms-settings-shell__item')];
        expect(entries().map(b => b.textContent!.trim())).toEqual(page.tabItems().map(t => t.label));
        expect(entries()[0].textContent!.trim()).toBe('Personal');
        expect(entries().at(-1)!.textContent!.trim()).toBe('Security');
        expect(entries()[0].getAttribute('aria-current')).toBe('page');

        // Personal: the pane's Save and Discard, offered once a name differs from the one read.
        const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.cms-settings-pane__buttons button')]
            .find(b => b.textContent!.trim() === label)!;
        expect(button('Save changes').disabled).withContext('nothing changed yet').toBeTrue();
        // Typed, as a person does: the field's input event is what marks the page for checking.
        const first = host.querySelector<HTMLInputElement>('input[placeholder="First name"]')!;
        first.value = 'Janet';
        first.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(page.firstName).toBe('Janet');
        expect(button('Save changes').disabled).toBeFalse();
        button('Discard').click();
        fixture.detectChanges();
        expect(page.personalDirty()).withContext('Discard puts the names back').toBeFalse();
        expect(button('Save changes').disabled).toBeTrue();

        // Another entry opens its own pane, headed by its label, with no Save of the pane's.
        const preferences = page.tabItems().find(t => t.id === 'preferences')!;
        entries().find(b => b.textContent!.trim() === preferences.label)!.click();
        fixture.detectChanges();
        http.expectOne(`${API_BASE}/forms/${encodeURIComponent('identity:user_preferences')}/render?context=create`)
            .flush(PREFERENCES_FORM);
        fixture.detectChanges();
        expect(page.activeTab()).toBe('preferences');
        expect(host.querySelector('cms-settings-pane cms-section-header')?.textContent).toContain(preferences.label);
        expect(host.querySelector('.cms-settings-pane__buttons button')).withContext('the form saves itself').toBeNull();
        expect(entries().find(b => b.textContent!.trim() === preferences.label)!.getAttribute('aria-current')).toBe('page');
    });

 it('a failed read of the profile shows no card and nothing on it to press; the card returns once it is read', () => {
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[data-test="profile-card"]')).withContext('read: the card is there').not.toBeNull();
        page.loadFailure.set(new Error('unreachable'));
        fixture.detectChanges();
        expect(host.querySelector('[data-test="profile-card"]')).withContext('failed: no card').toBeNull();
        expect(host.querySelector('input[type="file"]')).withContext('no avatar upload').toBeNull();
        expect(host.querySelector('.color-dot')).withContext('no colour to press').toBeNull();
        page.loadFailure.set(null);
        fixture.detectChanges();
        expect(host.querySelector('[data-test="profile-card"]')).withContext('read again: the card is back').not.toBeNull();
    });

 // -- the profile.tab slot -------------------------------------------------

 it('a section another module bound a pane for renders that pane, handed the section name', () => {
        openTab('guest');

        const pane = fixture.nativeElement.querySelector('.guest-pane') as HTMLElement | null;
        expect(pane).withContext('the bound pane is in the DOM').not.toBeNull();
        expect(pane!.textContent).toContain('pane for guest');

 // The pane owns its whole tab area. The page renders neither the generic
 // form nor a footer of its own around it -- it cannot press a Save
 // button inside a slot, so a footer here would be a dead button.
        expect(fixture.debugElement.query(de => de.componentInstance instanceof DynamicFormComponent))
            .withContext('no generic form beside the pane').toBeNull();
        expect(fixture.nativeElement.querySelector('.profile-footer'))
            .withContext('no page footer around the pane').toBeNull();
        expect(fixture.nativeElement.querySelector('.guest-save'))
            .withContext('the pane brought its own Save').not.toBeNull();
    });

 it('a bound pane is opened without the page fetching or seeding anything for it', () => {
 // The page loaded `guest` with the other sections (SETTINGS_ON_LOAD) and
 // keeps it, but the pane is told only which section it is: what the
 // pane shows, it asks the server for itself. No request leaves here.
        openTab('guest');
        http.expectNone(() => true);
        expect(page.settings()['guest']).toEqual(SETTINGS_ON_LOAD.guest);
    });

 it('the page decides by the registry key, not by a module name -- unbound sections take the generic form (the Preferences tests below)', () => {
        expect(page.hasProfileTab('preferences')).toBeFalse();
        expect(page.hasProfileTab('guest')).toBeTrue();
        expect(page.profileTabKey('preferences')).toBe('profile.tab:preferences');
    });

 // -- saveSection, driven through the real DynamicForm ---------------------

    /** Open Preferences and answer the form-definition fetch it triggers. */
    function openPreferencesTab(): DynamicFormComponent {
        openTab('preferences');
        http.expectOne(`${API_BASE}/forms/${encodeURIComponent('identity:user_preferences')}/render?context=create`)
            .flush(PREFERENCES_FORM);
        fixture.detectChanges();

        const el = fixture.debugElement.query(de => de.componentInstance instanceof DynamicFormComponent);
        expect(el).withContext('the Preferences tab renders a DynamicFormComponent').not.toBeNull();

        return el.componentInstance as DynamicFormComponent;
    }

 it('the Preferences tab renders the dynamic form seeded from the cached section', () => {
        const form = openPreferencesTab();

 // The surface that had no coverage at all: the form loads a definition,
 // builds its group, and patches it from `settings()['preferences']`.
        expect(form.loading()).toBeFalse();
        expect(form.formGroup().getRawValue()).toEqual({ theme: 'light', accentColor: '#112233' });
    });

 it('submitting the form re-themes on the spot and clears the form spinner', () => {
        const form = openPreferencesTab();
        form.formGroup().patchValue({ theme: 'dark', accentColor: '#3366ff' });

 // The real chain from here: submit() -> `submitted` -> saveSection().
        form.submit();
        expect(form.saving()).withContext('form spinner during the request').toBeTrue();

        flushSave('preferences', { theme: 'dark', accentColor: '#3366ff', locale: 'en', pageSize: 20 });
        TestBed.flushEffects();
        fixture.detectChanges();

 // The original report. Both reads take a NAMED field off the
 // echo, so under a keyless Hydra bag both got `undefined` and were
 // dropped by the services' own guards: the save worked, and the admin
 // stayed the colour it already was until the next reload.
        expect(theme.choice()).toBe('dark');
        expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
        expect(theme.userAccent()).toBe('#3366ff');
        expect(document.documentElement.style.getPropertyValue('--cms-accent')).toBe('#3366ff');

 // `settingsForm()?.resetSaving()` -- a viewChild call that was
 // unreachable from a spec until this file could exist. Miss it and the
 // button says "Saving..." forever after a successful save.
        expect(form.saving()).toBeFalse();
        expect(page.settings()['preferences']).toEqual({
            theme: 'dark', accentColor: '#3366ff', locale: 'en', pageSize: 20,
        });
    });

 it('a rejected save shows the server detail on the form and re-enables it', () => {
        const form = openPreferencesTab();
        form.formGroup().patchValue({ theme: 'dark', accentColor: 'not-a-hex' });
        form.submit();

        http.expectOne(`${SETTINGS_URL}/preferences`)
            .flush({ detail: 'accentColor: must be a 6-digit hex colour.' }, { status: 422, statusText: 'Unprocessable' });
        fixture.detectChanges();

 // The error branch reads `e.error.detail` and hands it to the same
 // viewChild. Without it the user gets a generic toast and no idea which
 // field the server rejected.
        expect(form.serverError()).toBe('accentColor: must be a 6-digit hex colour.');
        expect(form.saving()).toBeFalse();
        expect(fixture.nativeElement.textContent).toContain('must be a 6-digit hex colour');

 // Nothing may be applied from a rejected save.
        expect(theme.choice()).not.toBe('dark');
        expect(page.settings()['preferences']).toEqual(SETTINGS_ON_LOAD.preferences);
    });
});
