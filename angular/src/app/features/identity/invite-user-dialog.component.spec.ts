import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ErrorHandlerService } from '@coolms/core-angular';
import { InviteUserDialogComponent, SUMMARY_WAIT_MS } from './invite-user-dialog.component';
import { IdentityApiService } from './identity-api.service';
import type { GroupPresetDto, InvitationSectionDto, InvitationSpaceDto, InvitationSummaryDto } from './identity.types';

/** An invitation names the address, the section and the groups of the ticked modules, as the server offers them. */
describe('InviteUserDialogComponent', () => {
    const SECTIONS: InvitationSectionDto[] = [{ key: 'workspace', label: 'Workspace' }, { key: 'partners', label: 'Partners' }];
    const SPACES: InvitationSpaceDto[] = [
        { key: 'shared', label: 'Shared', modules: [
            { key: 'calendar', label: 'Calendar', description: 'Can use Calendar.', groupId: 'g-cal', on: true },
            { key: 'document', label: 'Documents', description: null, groupId: 'g-doc', on: true },
            { key: 'media_library', label: 'Media library', description: null, groupId: 'g-med', on: false },
        ] },
        { key: 'empty', label: 'Empty space', modules: [] },
    ];
    let fixture: ComponentFixture<InviteUserDialogComponent>;
    let invite: ReturnType<typeof vi.fn>;
    let getInvitationSpaces: ReturnType<typeof vi.fn>;
    let getInvitationSections: ReturnType<typeof vi.fn>;
    let close: ReturnType<typeof vi.fn>;
    let getGroupPresets: ReturnType<typeof vi.fn>;
    let invitationSummary: ReturnType<typeof vi.fn>;
    let openDialog: ReturnType<typeof vi.fn>;
    let hasGroupPresets: boolean;

    const refused = (status: number) => throwError(() => new HttpErrorResponse({ status }));

    function mount(): void {
        close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: IdentityApiService, useValue: { invite, getInvitationSpaces, getInvitationSections, getGroupPresets, invitationSummary, hasGroupPresets } },
                { provide: Dialog, useValue: { open: openDialog } },
                { provide: ErrorHandlerService, useValue: { humanize: (e: HttpErrorResponse) => `refused ${e.status}` } },
            ],
        });
        TestBed.overrideComponent(InviteUserDialogComponent, { set: { imports: [NgTemplateOutlet], schemas: [NO_ERRORS_SCHEMA] } });
        fixture = TestBed.createComponent(InviteUserDialogComponent);
        fixture.detectChanges();
        // The space's modules open under its chip.
        const chip = el().querySelector<HTMLButtonElement>('[data-space="shared"]');
        if (chip !== null) { chip.click(); fixture.detectChanges(); }
    }

    beforeEach(() => {
        invite = vi.fn().mockReturnValue(of({ id: 'i1' }));
        getInvitationSpaces = vi.fn().mockReturnValue(of(SPACES));
        getInvitationSections = vi.fn().mockReturnValue(of(SECTIONS));
        getGroupPresets = vi.fn().mockReturnValue(of([]));
        invitationSummary = vi.fn().mockReturnValue(of(null));
        openDialog = vi.fn();
        hasGroupPresets = false;
    });

    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const q = <T extends HTMLElement>(s: string): T | null => el().querySelector<T>(s);
    const send = (): HTMLButtonElement => q<HTMLButtonElement>('[data-test="invite-send"]')!;
    const box = (key: string): HTMLInputElement => q<HTMLInputElement>(`[data-module="${key}"]`)!;
    const write = (value: string): void => {
        const field = q<HTMLInputElement>('[data-test="invite-email"]')!;
        field.value = value;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };

    it('lists the spaces that offer a module as chips, each opening its modules, ticked as the server suggests', () => {
        mount();
        const chips = [...el().querySelectorAll<HTMLButtonElement>('[data-space]')];
        expect(chips.map(c => c.getAttribute('data-space'))).toEqual(['shared']);
        expect(chips[0]!.getAttribute('aria-expanded')).toBe('true');
        expect(chips[0]!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Shared 2/3');
        expect(['calendar', 'document', 'media_library'].map(k => box(k).checked)).toEqual([true, true, false]);
        expect(el().textContent).toContain('Can use Calendar.');
        chips[0]!.click();
        fixture.detectChanges();
        expect(q('[data-module="calendar"]'), 'closed again').toBeNull();
    });

    it('a preset ticks exactly its offered groups, and a tick changed afterwards marks it changed', () => {
        const PRESETS: GroupPresetDto[] = [{ id: 'p1', name: 'Staff', description: 'Most people', groupIds: ['g-med', 'g-gone'] }];
        getGroupPresets = vi.fn().mockReturnValue(of(PRESETS));
        mount();
        const chip = q<HTMLButtonElement>('[data-preset="p1"]')!;
        chip.click();
        fixture.detectChanges();
        expect(['calendar', 'document', 'media_library'].map(k => box(k).checked), 'g-gone is not offered').toEqual([false, false, true]);
        expect(chip.getAttribute('aria-pressed')).toBe('true');
        expect(chip.textContent).not.toContain('changed');
        box('calendar').click();
        fixture.detectChanges();
        expect(chip.textContent).toContain('(changed)');
        write('ann@example.test');
        send().click();
        expect(invite, 'groups only, no preset id').toHaveBeenCalledWith('ann@example.test', 'workspace', ['g-med', 'g-cal'], false);
    });

    it('saves the ticks as a preset, which the choice then starts from; the invitation still sends groups', () => {
        hasGroupPresets = true;
        openDialog = vi.fn().mockReturnValue({ closed: of({ id: 'p7', name: 'Desk', description: null, groupIds: ['g-cal', 'g-doc'] }) });
        mount();
        const save = q<HTMLButtonElement>('[data-test="invite-save-preset"]');
        expect(save, 'ticks that are no preset yet can be saved as one').not.toBeNull();
        save!.click();
        fixture.detectChanges();

        expect(openDialog.mock.calls[0]?.[1]).toEqual({ data: { preset: null, groupIds: ['g-cal', 'g-doc'] } });
        const chip = q<HTMLButtonElement>('[data-preset="p7"]')!;
        expect(chip.getAttribute('aria-pressed'), 'the new preset is the one chosen').toBe('true');
        expect(q('[data-test="invite-save-preset"]'), 'nothing left to save').toBeNull();
        write('ann@example.test');
        send().click();
        expect(invite).toHaveBeenCalledWith('ann@example.test', 'workspace', ['g-cal', 'g-doc'], false);
    });

    it('offers no saving where the server keeps no presets', () => {
        mount();
        expect(q('[data-test="invite-save-preset"]')).toBeNull();
    });

    it('no presets row where the server offers none', () => {
        mount();
        expect(q('[data-test="invite-presets"]')).toBeNull();
    });

    it('the modules of no space are a block of their own, and their groups are sent like any other', () => {
        getInvitationSpaces = vi.fn().mockReturnValue(of([...SPACES,
            { key: 'services', label: 'Services', kind: 'services', modules: [{ key: 'chat', label: 'Chat', description: null, groupId: 'g-chat', on: false }] }]));
        mount();
        expect([...el().querySelectorAll('[data-space]')].map(c => c.getAttribute('data-space')), 'not a chip').toEqual(['shared']);
        expect(q('[data-test="invite-services"] legend')!.textContent).toBe('Services');
        box('chat').click();
        write('ann@example.test');
        send().click();
        expect(invite).toHaveBeenCalledWith('ann@example.test', 'workspace', ['g-cal', 'g-doc', 'g-chat'], false);
    });

    it("says under the choices what the person will get, asked again after each change, and holds back what may not be given", () => {
        vi.useFakeTimers();
        try {
            const said: InvitationSummaryDto = { lines: ['Shared: Calendar and Documents'], refused: [] };
            invitationSummary = vi.fn().mockReturnValue(of(said));
            mount();
            vi.advanceTimersByTime(SUMMARY_WAIT_MS);
            fixture.detectChanges();
            expect(invitationSummary).toHaveBeenLastCalledWith('workspace', ['g-cal', 'g-doc']);
            expect(q('[data-test="invite-summary"]')!.textContent).toContain('Shared: Calendar and Documents');

            invitationSummary.mockReturnValue(of({ lines: ['Shared: all three'], refused: [{ groupId: 'g-med', reason: 'Only an administrator gives this.' }] }));
            box('media_library').click();
            fixture.detectChanges();
            vi.advanceTimersByTime(SUMMARY_WAIT_MS - 1);
            expect(invitationSummary, 'waits for the changes to settle').toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(1);
            fixture.detectChanges();
            expect(invitationSummary).toHaveBeenLastCalledWith('workspace', ['g-cal', 'g-doc', 'g-med']);
            expect(q('[data-test="invite-refused"]')!.textContent).toBe('Only an administrator gives this.');
            write('ann@example.test');
            expect(send().disabled, 'a ticked group that may not be given').toBe(true);
            box('media_library').click();
            fixture.detectChanges();
            expect(send().disabled).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('a list longer than eight sits in a box with a search', () => {
        const many = Array.from({ length: 10 }, (_, i) => ({ key: `m${i}`, label: i === 7 ? 'Wiki' : `Module ${i}`, description: null, groupId: `g${i}`, on: false }));
        getInvitationSpaces = vi.fn().mockReturnValue(of([{ key: 'shared', label: 'Shared', modules: many }]));
        mount();
        const search = q<HTMLInputElement>('[data-search="shared"]')!;
        expect(search).not.toBeNull();
        expect(el().querySelectorAll('[data-module]').length).toBe(10);
        search.value = 'wik';
        search.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect([...el().querySelectorAll('[data-module]')].map(b => b.getAttribute('data-module'))).toEqual(['m7']);
    });

    it('sends the trimmed address with the groups of the ticked modules only, and closes with the address', () => {
        mount();
        expect(send().disabled).toBe(true);
        write('ann');
        expect(send().disabled).toBe(true);
        write(' ann@example.test ');
        box('calendar').click();
        box('media_library').click();
        fixture.detectChanges();
        send().click();
        expect(invite).toHaveBeenCalledTimes(1);
        expect(invite).toHaveBeenCalledWith('ann@example.test', 'workspace', ['g-doc', 'g-med'], false);
        expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: true });
    });

    it('an address invited before gets a new invitation, with what is chosen then', () => {
        invite = vi.fn()
            .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409, error: { type: '/errors/identity/invitation-not-accepted-yet' } })))
            .mockReturnValue(of({ id: 'i2', mailed: true }));
        mount();
        write('ann@example.test');
        send().click();
        fixture.detectChanges();
        expect(q('[data-test="invite-refusal"]')!.textContent).toBe('refused 409');
        expect(close).not.toHaveBeenCalled();
        box('calendar').click();
        fixture.detectChanges();
        q<HTMLButtonElement>('[data-test="invite-again"]')!.click();
        expect(invite).toHaveBeenLastCalledWith('ann@example.test', 'workspace', ['g-doc'], true);
        expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: true });
    });

    it('offers a new invitation for that address alone, and never for an address with an account', () => {
        invite = vi.fn().mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { type: '/errors/identity/invitation-not-accepted-yet' } })));
        mount();
        write('ann@example.test');
        send().click();
        fixture.detectChanges();
        expect(q('[data-test="invite-again"]')).not.toBeNull();
        write('bea@example.test');
        expect(q('[data-test="invite-again"]'), 'another address was written').toBeNull();
        invite.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { type: '/errors/identity/invitation-has-account' } })));
        send().click();
        fixture.detectChanges();
        expect(q('[data-test="invite-again"]'), 'the address has an account').toBeNull();
    });

    it('says when the mail could not be handed over', () => {
        invite = vi.fn().mockReturnValue(of({ id: 'i1', mailed: false }));
        mount();
        write('ann@example.test');
        send().click();
        expect(close).toHaveBeenCalledWith({ email: 'ann@example.test', mailed: false });
    });

    it('offers the sections of the server, the first one chosen, and sends the one picked', () => {
        mount();
        const pick = q<HTMLSelectElement>('[data-test="invite-section"]')!;
        expect([...pick.options].map(o => o.textContent)).toEqual(['Workspace', 'Partners']);
        expect(pick.value).toBe('workspace');
        write('ann@example.test');
        pick.value = 'partners';
        pick.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        send().click();
        expect(invite).toHaveBeenCalledWith('ann@example.test', 'partners', ['g-cal', 'g-doc'], false);
    });

    it('sends nothing when no section can take an invitation', () => {
        getInvitationSections = vi.fn().mockReturnValue(of([]));
        mount();
        write('ann@example.test');
        expect(send().disabled).toBe(true);
    });

    it('an invitation with nothing ticked is sent with no groups', () => {
        mount();
        write('ann@example.test');
        box('calendar').click();
        box('document').click();
        fixture.detectChanges();
        send().click();
        expect(invite).toHaveBeenCalledWith('ann@example.test', 'workspace', [], false);
    });

    it("says the server's refusal and stays open with what was written", () => {
        invite = vi.fn().mockReturnValue(refused(409));
        mount();
        write('ann@example.test');
        send().click();
        fixture.detectChanges();
        expect(q('[data-test="invite-refusal"]')!.textContent).toBe('refused 409');
        expect(close).not.toHaveBeenCalled();
        expect(send().disabled).toBe(false);
        expect(q<HTMLInputElement>('[data-test="invite-email"]')!.value).toBe('ann@example.test');
    });

    it('sends nothing while the spaces are unknown, says why, and asks again', () => {
        getInvitationSpaces = vi.fn().mockReturnValueOnce(refused(503)).mockReturnValue(of(SPACES));
        mount();
        write('ann@example.test');
        expect(q('[data-test="invite-load-failure"]')!.textContent).toBe('refused 503');
        expect(send().disabled).toBe(true);
        q<HTMLButtonElement>('[data-test="invite-retry"]')!.click();
        fixture.detectChanges();
        q<HTMLButtonElement>('[data-space="shared"]')!.click();
        fixture.detectChanges();
        expect(box('calendar').checked).toBe(true);
        expect(send().disabled).toBe(false);
    });
});
