import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Store } from '@ngxs/store';
import { NEVER, of, Subject } from 'rxjs';

import {
    AppInitService,
    ComponentRegistry,
    AuthState,
    ConsoleAccessService,
    ConsoleActivation,
    ErrorHandlerService,
    NaviGraphService,
    UserPreferencesService,
} from '@coolms/core-angular';
import { ConfirmDialogService, FormRenderService, ToastService } from '@coolms/ui-angular';

import { ModuleSettingsService } from './module-settings.service';
import { ModuleSettingsBlockDto } from './module-settings.types';
import { MODULE_SETTINGS_ROUTE, SETTINGS_ROUTES } from './settings.routes';
import { SETTINGS_PANE_SLOT, SettingsHubPageComponent } from './settings-hub.page';

/** Something a module binds under one of its settings. */
@Component({ selector: 'app-pane-extra-stub', standalone: true, template: 'extra' })
class PaneExtraStubComponent {
    readonly settingKey = input<string>('');
}

/**
 * The scope of the Settings screen is chosen by the route, never by the setting picked.
 *
 * Global (`/settings/{module}/{key}`) lists every module; picking another module's setting changes only the pane and
 * the URL. Module (`/{module}/settings/{key}`) lists that module only. Before the shell, the global URL and a
 * module's own URL were one shape, so picking a setting of another module turned the global list into that module's.
 */
describe('SettingsHubPageComponent -- the route chooses the scope', () => {
    function block(module: string, key: string, label: string): ModuleSettingsBlockDto {
        return {
            key, module, label, moduleLabel: module.toUpperCase(), moduleIcon: null, moduleRoute: null, formId: null,
            data: {}, defaults: {}, effective: {}, locked: {},
        } as unknown as ModuleSettingsBlockDto;
    }

    const BLOCKS = [block('call', 'call.originate', 'Originate'), block('email', 'email.sync', 'Sync')];

    let installed: Set<string>;
    let routing: RouterTestingHarness;
    let router: Router;

    beforeEach(async () => {
        installed = new Set(['settings']);
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    MODULE_SETTINGS_ROUTE,
                    { path: 'settings', children: SETTINGS_ROUTES },
                    { path: 'dashboard', children: [] },
                ]),
                { provide: ModuleSettingsService, useValue: { list: () => of(BLOCKS), get: () => NEVER, save: (key: string) => of(BLOCKS.find(b => b.key === key)) } },
                { provide: FormRenderService, useValue: { fetch: () => NEVER } },
                { provide: NaviGraphService, useValue: { loadTree: () => NEVER, isVisible: () => true, matchesShowWhen: () => true } },
                // Signed in: a module's mount is then asked of the console, as the test means.
                {
                    provide: Store,
                    useValue: {
                        select: () => of([]),
                        selectSnapshot: (s: unknown) => (s === AuthState.isAuthenticated || undefined),
                    },
                },
                { provide: UserPreferencesService, useValue: { getPageState: () => null, setPageState: () => undefined } },
                { provide: ConfirmDialogService, useValue: { confirmDiscard: () => of(true), confirm: () => of(true) } },
                { provide: ToastService, useValue: createSpyObj('ToastService', ['success', 'error']) },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                // What a module mount's canMatch asks: is Settings installed here.
                { provide: AppInitService, useValue: { ready$: of(true) } },
                { provide: ConsoleAccessService, useValue: { ensure: () => Promise.resolve() } },
                { provide: ConsoleActivation, useValue: { isInstalled: (m: string) => installed.has(m) } },
            ],
        });
        routing = await RouterTestingHarness.create();
        router = TestBed.inject(Router);
    });

    /** The entries of the section list, by their labels. */
    function listed(): string[] {
        return Array.from(routing.routeNativeElement?.querySelectorAll('nav button, aside button') ?? [])
            .map(b => (b.textContent ?? '').trim())
            .filter(t => 'Originate' === t || 'Sync' === t);
    }

    function entry(label: string): HTMLButtonElement {
        const found = Array.from(routing.routeNativeElement?.querySelectorAll('button') ?? [])
            .find(b => (b.textContent ?? '').trim() === label);
        expect(found, `an entry "${label}" in the list`).toBeDefined();

        return found as HTMLButtonElement;
    }

    it('a module\'s extra under a setting is what it bound to settings.pane:<key>, for that setting only', async () => {
        await routing.navigateByUrl('/settings/email/email.sync');
        const hub = routing.routeDebugElement?.componentInstance as SettingsHubPageComponent;
        // The registry is one static map for the whole run, with no removal: a key no other test opens, so this
        // binding cannot appear under another test's setting.
        TestBed.inject(ComponentRegistry).register('settings.pane:test.pane-extra', PaneExtraStubComponent);

        expect(hub.paneExtraKey('test.pane-extra')).toBe(`${SETTINGS_PANE_SLOT}:test.pane-extra`);
        expect(hub.hasPaneExtra('test.pane-extra')).toBe(true);
        expect(hub.hasPaneExtra('call.originate'), 'another setting has none').toBe(false);
    });

    it('a save raises the revision a setting\'s guest reads, so it can read its own state again', async () => {
        await routing.navigateByUrl('/settings/email/email.sync');
        const hub = routing.routeDebugElement?.componentInstance as SettingsHubPageComponent;
        const before = hub.storedRevision();

        hub.save({});

        expect(hub.storedRevision()).toBe(before + 1);
    });

    it('a setting changed while the save ran stays unsaved; with none changed the pane is clean', async () => {
        await routing.navigateByUrl('/settings/email/email.sync');
        const hub = routing.routeDebugElement?.componentInstance as SettingsHubPageComponent;
        const change = () => (hub as unknown as { edited(): void }).edited();
        const answer = new Subject<ModuleSettingsBlockDto>();
        vi.spyOn(TestBed.inject(ModuleSettingsService), 'save').mockReturnValueOnce(answer as never);

        change();
        hub.save({});
        change();
        answer.next(BLOCKS[1]!);
        expect(hub.dirty(), 'the later change is in no answer').toBe(true);

        hub.save({});
        expect(hub.dirty()).toBe(false);
    });

    it('from the global route, picking another module\'s setting keeps the global list and the global URL', async () => {
        await routing.navigateByUrl('/settings/call/call.originate');
        routing.detectChanges();
        expect(listed(), 'the global list, before').toEqual(['Originate', 'Sync']);

        entry('Sync').click();
        await routing.fixture.whenStable();
        routing.detectChanges();

        expect(router.url).toBe('/settings/email/email.sync');
        expect(listed(), 'the global list, after picking another module\'s setting').toEqual(['Originate', 'Sync']);
    });

    it('a module\'s own route lists that module only, and keeps its URL shape when a setting is picked', async () => {
        await routing.navigateByUrl('/email/settings/email.sync');
        routing.detectChanges();

        expect(listed()).toEqual(['Sync']);
        expect(routing.routeNativeElement?.textContent).toContain('EMAIL settings');
        expect(router.url).toBe('/email/settings/email.sync');
    });

    it('a module\'s own settings route exists only where Settings is installed, like every module mount', async () => {
        installed = new Set();

        await expect(routing.navigateByUrl('/email/settings/email.sync')).rejects.toBeDefined();
    });

    it('the global route with nothing selected opens the first setting', async () => {
        await routing.navigateByUrl('/settings');
        routing.detectChanges();
        await routing.fixture.whenStable();

        expect(router.url).toBe('/settings/call/call.originate');
    });
});
