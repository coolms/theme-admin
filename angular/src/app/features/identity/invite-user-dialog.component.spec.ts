import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ErrorHandlerService } from '@coolms/core-angular';
import { InviteUserDialogComponent } from './invite-user-dialog.component';
import { IdentityApiService } from './identity-api.service';
import type { InvitationSectionDto, InvitationSpaceDto } from './identity.types';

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

    const refused = (status: number) => throwError(() => new HttpErrorResponse({ status }));

    function mount(): void {
        close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close } },
                { provide: IdentityApiService, useValue: { invite, getInvitationSpaces, getInvitationSections } },
                { provide: ErrorHandlerService, useValue: { humanize: (e: HttpErrorResponse) => `refused ${e.status}` } },
            ],
        });
        TestBed.overrideComponent(InviteUserDialogComponent, { set: { imports: [], schemas: [NO_ERRORS_SCHEMA] } });
        fixture = TestBed.createComponent(InviteUserDialogComponent);
        fixture.detectChanges();
    }

    beforeEach(() => {
        invite = vi.fn().mockReturnValue(of({ id: 'i1' }));
        getInvitationSpaces = vi.fn().mockReturnValue(of(SPACES));
        getInvitationSections = vi.fn().mockReturnValue(of(SECTIONS));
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

    it('lists the spaces that offer a module, ticked as the server suggests', () => {
        mount();
        expect([...el().querySelectorAll('legend')].map(l => l.textContent)).toEqual(['Shared']);
        expect(['calendar', 'document', 'media_library'].map(k => box(k).checked)).toEqual([true, true, false]);
        expect(el().textContent).toContain('Can use Calendar.');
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
        expect(box('calendar').checked).toBe(true);
        expect(send().disabled).toBe(false);
    });
});
