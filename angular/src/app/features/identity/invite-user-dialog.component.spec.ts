import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ErrorHandlerService } from '@coolms/core-angular';
import { AppsAndSpacesComponent } from './apps-and-spaces.component';
import { InviteUserDialogComponent, SUMMARY_WAIT_MS } from './invite-user-dialog.component';
import { IdentityApiService } from './identity-api.service';
import type { GroupPresetDto, InvitationSectionDto, InvitationSummaryDto, SectionOfferDto } from './identity.types';

/** An invitation names the address, the section and the groups of what is given, as the server offers it. */
describe('InviteUserDialogComponent', () => {
    const SECTIONS: InvitationSectionDto[] = [{ key: 'workspace', label: 'Workspace' }, { key: 'partners', label: 'Partners' }];
    const levels = (groupId: string, on = false) => [
        { key: 'none', label: 'None', groupId: null, on: false },
        { key: 'edit', label: 'Can edit', groupId, on },
    ];
    const WORKSPACE: SectionOfferDto = {
        key: 'workspace', label: 'Workspace', groupId: 'g-in',
        apps: [
            { key: 'mail', label: 'Mail', description: null, groupId: 'g-mail', on: true },
            { key: 'document', label: 'Documents', description: 'Can create and edit their own documents.', groupId: 'g-doc', on: true },
        ],
        spaces: [
            { key: 'shared', label: 'Shared', on: true, apps: [{ key: 'document', label: 'Documents', levels: levels('g-shared', true) }] },
            { key: 'site:default', label: 'Website: Main Site', on: false, apps: [{ key: 'document', label: 'Documents', levels: levels('g-site') }] },
        ],
    };
    const PARTNERS: SectionOfferDto = {
        key: 'partners', label: 'Partners', spaces: [],
        apps: [{ key: 'orders', label: 'Orders', description: null, groupId: 'g-orders', on: true }],
    };
    const TEAM: GroupPresetDto = { id: 'p1', name: 'Team member', description: 'All apps', groupIds: ['g-mail', 'g-doc', 'g-shared'] };
    // An older one: it names the level in the space and not the app.
    const OLDER: GroupPresetDto = { id: 'p2', name: 'Shared only', description: null, groupIds: ['g-shared', 'g-gone'] };

    let fixture: ComponentFixture<InviteUserDialogComponent>;
    let invite: ReturnType<typeof vi.fn>;
    let getSectionOffer: ReturnType<typeof vi.fn>;
    let getInvitationSections: ReturnType<typeof vi.fn>;
    let getGroupPresets: ReturnType<typeof vi.fn>;
    let invitationSummary: ReturnType<typeof vi.fn>;
    let openDialog: ReturnType<typeof vi.fn>;
    let close: ReturnType<typeof vi.fn>;
    let hasGroupPresets: boolean;

    const refused = (status: number, type?: string) => throwError(() => new HttpErrorResponse({ status, error: type ? { type } : null }));

    function mount(presets: GroupPresetDto[] = []): void {
        close = vi.fn();
        getGroupPresets = vi.fn().mockReturnValue(of(presets));
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: IdentityApiService, useValue: { invite, getSectionOffer, getInvitationSections, getGroupPresets, invitationSummary, hasGroupPresets } },
                { provide: Dialog, useValue: { open: openDialog } },
                { provide: ErrorHandlerService, useValue: { humanize: (e: HttpErrorResponse) => `refused ${e.status}` } },
            ],
        });
        TestBed.overrideComponent(InviteUserDialogComponent, { set: { imports: [AppsAndSpacesComponent], schemas: [NO_ERRORS_SCHEMA] } });
        fixture = TestBed.createComponent(InviteUserDialogComponent);
        fixture.detectChanges();
    }

    beforeEach(() => {
        invite = vi.fn().mockReturnValue(of({ id: 'i1' }));
        getSectionOffer = vi.fn().mockImplementation((key: string) => of(key === 'workspace' ? WORKSPACE : PARTNERS));
        getInvitationSections = vi.fn().mockReturnValue(of(SECTIONS));
        invitationSummary = vi.fn().mockReturnValue(of(null));
        openDialog = vi.fn();
        hasGroupPresets = true;
    });

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const q = <T extends HTMLElement>(s: string): T | null => el().querySelector<T>(s);
    const click = (s: string): void => { q<HTMLElement>(s)!.click(); fixture.detectChanges(); };
    const send = (): HTMLButtonElement => q<HTMLButtonElement>('[data-test="invite-send"]')!;
    const app = (key: string): HTMLButtonElement => q<HTMLButtonElement>(`[data-app="${key}"]`)!;
    const boxes = (): (string | null)[] => [...el().querySelectorAll('[data-space]')].map(b => b.getAttribute('data-space'));
    const level = (space: string, key: string): HTMLInputElement => q<HTMLInputElement>(`[data-space="${space}"] [data-level="${key}"]`)!;
    const fill = (test: string, value: string): void => {
        const field = q<HTMLInputElement>(`[data-test="${test}"]`)!;
        field.value = value;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const sent = (): string[] => {
        fill('invite-email', 'ann@example.test');
        send().click();
        return [...(invite.mock.lastCall![2] as string[])].sort();
    };

    describe('the presets', () => {
        it('are cards with the first one chosen, and Custom last', () => {
            mount([TEAM, OLDER]);
            const cards = [...el().querySelectorAll('.iud-card')];
            expect(cards.map(c => c.querySelector('strong')!.textContent)).toEqual(['Team member', 'Shared only', 'Custom']);
            expect(cards.map(c => c.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
            expect(q('[data-test="offer-apps"]'), 'the apps are not shown yet').toBeNull();
            expect(sent()).toEqual(['g-doc', 'g-mail', 'g-shared']);
        });

        it('one that names a level alone gives its app too, and nothing the section does not offer', () => {
            mount([TEAM, OLDER]);
            click('[data-preset="p2"]');
            expect(sent()).toEqual(['g-doc', 'g-shared']);
        });

        it('say what they give in the words of the server', () => {
            vi.useFakeTimers();
            try {
                const said: InvitationSummaryDto = { lines: [], uses: ['Mail', 'Documents'], sees: ['Shared: documents (can edit)'], refused: [] };
                invitationSummary = vi.fn().mockReturnValue(of(said));
                mount([TEAM]);
                vi.advanceTimersByTime(SUMMARY_WAIT_MS);
                fixture.detectChanges();
                expect(q('[data-test="invite-uses"]')!.textContent).toBe('Mail, Documents');
                expect(q('[data-test="invite-sees"]')!.textContent).toBe('Shared: documents (can edit)');
                expect(invitationSummary).toHaveBeenCalledExactlyOnceWith('workspace', ['g-mail', 'g-doc', 'g-shared']);
            } finally {
                vi.useRealTimers();
            }
        });

        it('open filled from the link, stay the choice until something changes, and Custom opens empty', () => {
            mount([TEAM]);
            click('[data-test="invite-change"]');
            expect(app('mail').getAttribute('aria-pressed')).toBe('true');
            expect(level('shared', 'edit').checked).toBe(true);
            expect(el().textContent).toContain('Preset: Team member.');
            app('mail').click();
            fixture.detectChanges();
            expect(el().textContent).toContain('Preset: Custom.');

            click('[data-test="invite-back"]');
            expect(q('[data-test="invite-custom"]')!.getAttribute('aria-pressed'), 'the choice made is kept').toBe('true');
            click('[data-test="invite-custom"]');
            expect(app('document').getAttribute('aria-pressed')).toBe('true');

            click('[data-test="invite-back"]');
            click('[data-preset="p1"]');
            click('[data-test="invite-custom"]');
            expect(el().querySelectorAll('[aria-pressed="true"]').length, 'from a preset it is empty').toBe(0);
            expect(boxes()).toEqual([]);
        });

        it('with none saved it opens on the apps and spaces, as the server suggests them, with no way back', () => {
            mount();
            expect(app('mail').getAttribute('aria-pressed')).toBe('true');
            expect(boxes(), 'the website is not given at first').toEqual(['shared']);
            expect(q('[data-test="invite-back"]')).toBeNull();
            expect(sent()).toEqual(['g-doc', 'g-mail', 'g-shared']);
        });

        it('keep the choice made as a new one, which is then the chosen', () => {
            const made: GroupPresetDto = { id: 'p7', name: 'Mail only', description: null, groupIds: ['g-mail'] };
            openDialog = vi.fn().mockReturnValue({ closed: of(made) });
            mount([TEAM]);
            const save = (): HTMLButtonElement => q<HTMLButtonElement>('[data-test="invite-save-preset"]')!;
            expect(save().disabled, 'a preset is saved already').toBe(true);
            click('[data-test="invite-change"]');
            app('document').click();
            fixture.detectChanges();
            save().click();
            fixture.detectChanges();
            expect(openDialog.mock.lastCall![1]).toEqual({ data: { preset: null, groupIds: ['g-mail'], section: 'workspace' } });
            expect(el().textContent).toContain('Preset: Mail only.');
        });
    });

    describe('the apps and the spaces', () => {
        it('a row is there for a ticked app alone, and a box without one says so', () => {
            mount();
            expect(q('[data-space="shared"] [data-row="document"]')).not.toBeNull();
            app('document').click();
            fixture.detectChanges();
            expect(q('[data-space="shared"] [data-row]')).toBeNull();
            expect(q('[data-space="shared"]')!.textContent).toContain('No app ticked above keeps content in this space.');
            expect(sent(), 'the level went with its app').toEqual(['g-mail']);
        });

        it('an app that needs another can be ticked only with it, and says so', () => {
            const orders = { key: 'orders', label: 'Orders', description: null, groupId: 'g-orders', on: false, needs: ['mail'] };
            getSectionOffer = vi.fn().mockReturnValue(of({ ...WORKSPACE, apps: [...WORKSPACE.apps, orders] }));
            mount();
            expect(app('orders').disabled).toBe(false);
            expect(q('[data-test="offer-needs"]')).toBeNull();
            app('orders').click();
            fixture.detectChanges();
            app('mail').click();
            fixture.detectChanges();
            expect(app('orders').getAttribute('aria-pressed'), 'it went with the app it needs').toBe('false');
            expect(app('orders').disabled).toBe(true);
            expect(q('[data-test="offer-needs"]')!.textContent).toBe('Orders needs Mail.');
            expect(sent()).toEqual(['g-doc', 'g-shared']);
        });

        it('one given without the app it needs can still be taken away', () => {
            const orders = { key: 'orders', label: 'Orders', description: null, groupId: 'g-orders', on: false, needs: ['mail'] };
            getSectionOffer = vi.fn().mockReturnValue(of({ ...WORKSPACE, apps: [...WORKSPACE.apps, orders] }));
            mount([{ id: 'p3', name: 'Orders alone', description: null, groupIds: ['g-orders'] }]);
            click('[data-test="invite-change"]');
            expect(app('orders').getAttribute('aria-pressed')).toBe('true');
            expect(app('orders').disabled).toBe(false);
            expect(q('[data-test="offer-needs"]')!.textContent).toBe('Orders needs Mail.');
        });

        it('a level set to None leaves the box, Remove takes it away', () => {
            mount();
            level('shared', 'none').click();
            fixture.detectChanges();
            expect(boxes()).toEqual(['shared']);
            click('[data-space="shared"] button');
            expect(boxes()).toEqual([]);
            expect(sent()).toEqual(['g-doc', 'g-mail']);
        });

        it('a space is found by a part of its name and added with nothing given in it yet', () => {
            mount();
            const add = (): HTMLButtonElement => q<HTMLButtonElement>('[data-test="offer-add-space"]')!;
            expect(add().disabled).toBe(true);
            fill('offer-find-space', 'nothing like it');
            expect(add().disabled).toBe(true);
            fill('offer-find-space', 'main');
            add().click();
            fixture.detectChanges();
            expect(boxes()).toEqual(['shared', 'site:default']);
            expect(level('site:default', 'none').checked).toBe(true);
            expect(q('[data-test="offer-find-space"]'), 'no space is left to add').toBeNull();
            level('site:default', 'edit').click();
            fixture.detectChanges();
            expect(sent()).toEqual(['g-doc', 'g-mail', 'g-shared', 'g-site']);
        });

        it('a space added is a choice of its own already, and gives nothing by itself', () => {
            mount([TEAM]);
            click('[data-test="invite-change"]');
            expect(el().textContent).toContain('Preset: Team member.');
            fill('offer-find-space', 'main');
            click('[data-test="offer-add-space"]');
            expect(boxes()).toEqual(['shared', 'site:default']);
            expect(el().textContent).toContain('Preset: Custom.');
            expect(sent()).toEqual(['g-doc', 'g-mail', 'g-shared']);
        });

        it('what may not be given says why, and holds the invitation back until it is taken away', () => {
            vi.useFakeTimers();
            try {
                invitationSummary = vi.fn().mockReturnValue(of({ lines: [], refused: [{ groupId: 'g-mail', reason: 'Only an administrator gives this.' }] }));
                mount();
                vi.advanceTimersByTime(SUMMARY_WAIT_MS);
                fixture.detectChanges();
                expect(q('[data-test="offer-refused"]')!.textContent).toBe('Mail: Only an administrator gives this.');
                fill('invite-email', 'ann@example.test');
                expect(send().disabled).toBe(true);
                app('mail').click();
                fixture.detectChanges();
                expect(send().disabled).toBe(false);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe('the sections', () => {
        it('are the ones of the server; the one picked brings its own apps, and no preset that gives nothing there', () => {
            mount([TEAM]);
            const pick = q<HTMLSelectElement>('[data-test="invite-section"]')!;
            expect([...pick.options].map(o => o.textContent!.trim())).toEqual(['Workspace', 'Partners']);
            pick.value = 'partners';
            pick.dispatchEvent(new Event('change'));
            fixture.detectChanges();
            expect(el().textContent).toContain('Apps in Partners');
            expect(q('[data-test="offer-spaces"]'), 'a section without spaces shows no block for them').toBeNull();
            fill('invite-email', 'ann@example.test');
            send().click();
            expect(invite).toHaveBeenCalledWith('ann@example.test', 'partners', ['g-orders'], false);
        });

        it('with none there is nothing to send, and it says so', () => {
            getInvitationSections = vi.fn().mockReturnValue(of([]));
            mount();
            fill('invite-email', 'ann@example.test');
            expect(q('[data-test="invite-load-failure"]')!.textContent).toContain('no section');
            expect(send().disabled).toBe(true);
        });

        it('nothing is sent while the offer is unknown; it says why, and asks again', () => {
            getSectionOffer = vi.fn().mockReturnValueOnce(refused(503)).mockReturnValue(of(WORKSPACE));
            mount();
            fill('invite-email', 'ann@example.test');
            expect(q('[data-test="invite-load-failure"]')!.textContent).toBe('refused 503');
            expect(send().disabled).toBe(true);
            click('[data-test="invite-retry"]');
            expect(q('[data-test="invite-load-failure"]')).toBeNull();
            expect(send().disabled).toBe(false);
        });
    });

    describe('the sending', () => {
        it('takes a written address, trims it, and closes with it', () => {
            mount([TEAM]);
            expect(send().disabled).toBe(true);
            fill('invite-email', 'ann');
            expect(send().disabled).toBe(true);
            fill('invite-email', ' ann@example.test ');
            send().click();
            expect(invite).toHaveBeenCalledExactlyOnceWith('ann@example.test', 'workspace', ['g-mail', 'g-doc', 'g-shared'], false);
            expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: true, kept: false });
        });

        it('says when the mail could not be handed over', () => {
            invite = vi.fn().mockReturnValue(of({ id: 'i1', mailed: false }));
            mount();
            sent();
            expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: false, kept: false });
        });

        it('with nothing given sends no groups', () => {
            mount([TEAM]);
            click('[data-test="invite-custom"]');
            expect(sent()).toEqual([]);
        });

        it('an address invited before gets a new invitation, with what is chosen then', () => {
            invite = vi.fn().mockReturnValueOnce(refused(409, '/errors/identity/invitation-not-accepted-yet')).mockReturnValue(of({ id: 'i2', mailed: true }));
            mount();
            sent();
            fixture.detectChanges();
            expect(q('[data-test="invite-before"]')!.textContent).toContain('refused 409');
            expect(q('[data-test="invite-refusal"]'), 'an offer, not an error').toBeNull();
            expect(close).not.toHaveBeenCalled();
            app('mail').click();
            fixture.detectChanges();
            expect(send().textContent).toBe('Send a new invitation');
            send().click();
            expect(invite).toHaveBeenLastCalledWith('ann@example.test', 'workspace', ['g-doc', 'g-shared'], true);
            expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: true, kept: false });
        });

        it('offers a new invitation for that address alone, and never for one with an account', () => {
            invite = vi.fn().mockReturnValue(refused(409, '/errors/identity/invitation-not-accepted-yet'));
            mount();
            sent();
            fixture.detectChanges();
            expect(send().textContent).toBe('Send a new invitation');
            fill('invite-email', 'bea@example.test');
            expect(send().textContent, 'another address was written').toBe('Invite');
            expect(q('[data-test="invite-before"]'), 'what was said is of the other address').toBeNull();
            invite.mockReturnValue(refused(409, '/errors/identity/invitation-has-account'));
            send().click();
            fixture.detectChanges();
            expect(invite).toHaveBeenLastCalledWith('bea@example.test', 'workspace', ['g-mail', 'g-doc', 'g-shared'], false);
            expect(send().textContent, 'the address has an account').toBe('Invite');
            expect(q('[data-test="invite-refusal"]')).not.toBeNull();
        });

        it('says when the mail stays on the machine, before the button and after it', () => {
            invite = vi.fn().mockReturnValue(of({ id: 'i1', mailed: true, letter: 'kept' }));
            getSectionOffer = vi.fn().mockReturnValue(of({ ...WORKSPACE, lettersKept: true }));
            mount();
            expect(q('[data-test="invite-kept"]')!.textContent).toContain('reaches nobody');
            expect(q('.iud-body')!.firstElementChild, 'in sight when the window opens').toBe(q('[data-test="invite-kept"]'));
            sent();
            expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: true, kept: true });
        });

        it('says nothing of it where the mail goes out, or the server does not say', () => {
            mount();
            expect(q('[data-test="invite-kept"]')).toBeNull();
        });

        it.each([
            ['an address invited before', '/errors/identity/invitation-not-accepted-yet', 'invite-before'],
            ['a refusal', '/errors/identity/invitation-has-account', 'invite-refusal'],
        ])('scrolls the answer into sight: %s', async (_what, type, said) => {
            const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
            invite = vi.fn().mockReturnValue(refused(409, type));
            mount();
            expect(scrolled).not.toHaveBeenCalled();
            sent();
            fixture.detectChanges();
            await fixture.whenStable();
            expect(scrolled.mock.contexts).toEqual([q(`[data-test="${said}"]`)]);
            scrolled.mockRestore();
        });

        it("says the server's refusal and stays open with what was written", () => {
            invite = vi.fn().mockReturnValue(refused(409));
            mount();
            sent();
            fixture.detectChanges();
            expect(q('[data-test="invite-refusal"]')!.textContent).toBe('refused 409');
            expect(close).not.toHaveBeenCalled();
            expect(send().disabled).toBe(false);
            expect(q<HTMLInputElement>('[data-test="invite-email"]')!.value).toBe('ann@example.test');
        });
    });
});
