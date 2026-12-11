import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, ToastService } from '@coolms/ui-angular';

import { MailboxAccessSectionComponent } from './mailbox-access-section.component';
import { EmailService } from './email.service';
import { type MailboxAccessAction, type MailboxAccessAnswer, type MailboxAccessDto } from './email.types';

/**
 * A mailbox's Access section, against invented people: the owner first and fixed, each other person with their level
 * in the server's words, a level changed in place, a person removed after a question, a person found and added. What
 * the caller may not do is not offered, and the server's sentence says why.
 */
describe('MailboxAccessSectionComponent', () => {
    const ACCESS: MailboxAccessDto = {
        levels: [{ key: 'read', label: 'Read' }, { key: 'send', label: 'Read and send' }],
        people: [
            { rowId: '', userId: 'u-own', person: 'Olga Owner', identifier: 'olga@example.test', level: null, levelLabel: null, owner: true },
            { rowId: 'd-bob', userId: 'u-bob', person: 'Bob Reader', identifier: 'bob@example.test', level: 'read', levelLabel: 'Read', owner: false },
        ],
    };
    const allowed: MailboxAccessAnswer = { state: 'allowed', reasonText: null };
    const ALL: Record<MailboxAccessAction, MailboxAccessAnswer> = {
        'email.mailbox.access.grant': allowed,
        'email.mailbox.access.change': allowed,
        'email.mailbox.access.revoke': allowed,
    };

    let email: SpyObj<EmailService>;
    let confirmed: boolean;

    function render(answers = ALL): ComponentFixture<MailboxAccessSectionComponent> {
        email = createSpyObj<EmailService>('EmailService', [
            'mailboxAccess', 'mailboxAccessCapabilities', 'giveMailboxAccess', 'changeMailboxAccess', 'removeMailboxAccess', 'mailboxAccessCandidates',
        ]);
        email.mailboxAccess.mockReturnValue(of(ACCESS));
        email.mailboxAccessCapabilities.mockReturnValue(of(answers));
        email.giveMailboxAccess.mockReturnValue(of({}));
        email.changeMailboxAccess.mockReturnValue(of({}));
        email.removeMailboxAccess.mockReturnValue(of({}));
        email.mailboxAccessCandidates.mockReturnValue(of([
            { userId: 'u-bob', person: 'Bob Reader', identifier: 'bob@example.test' },
            { userId: 'u-cat', person: 'Cat Sender', identifier: 'cat@example.test' },
        ]));
        confirmed = true;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [MailboxAccessSectionComponent],
            providers: [
                { provide: EmailService, useValue: email },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'Refused.' } },
                { provide: ToastService, useValue: createSpyObj('ToastService', ['success', 'error']) },
                { provide: ConfirmDialogService, useValue: { open: () => of(confirmed) } },
            ],
        });
        const fixture = TestBed.createComponent(MailboxAccessSectionComponent);
        fixture.componentRef.setInput('mailboxId', 'mb-1');
        fixture.detectChanges();
        return fixture;
    }

    const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
    const row = (f: ComponentFixture<unknown>, id: string) => el(f).querySelector(`[data-person="${id}"]`) as HTMLElement;
    const text = (n: Element | null) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();

    it('lists the owner first, fixed, and each other person with their level in the server\'s words', () => {
        const f = render();
        const rows = Array.from(el(f).querySelectorAll('[data-person]')).map(r => r.getAttribute('data-person'));

        expect(rows).toEqual(['u-own', 'u-bob']);
        expect(text(row(f, 'u-own').querySelector('[data-test="access-owner"]'))).toBe('Owner');
        expect(row(f, 'u-own').querySelector('select, button'), 'the owner is never changed or removed').toBeNull();
        const options = Array.from(row(f, 'u-bob').querySelectorAll('option')).map(o => text(o));
        expect(options).toEqual(['Read', 'Read and send']);
        expect((row(f, 'u-bob').querySelector('select') as HTMLSelectElement).value).toBe('read');
    });

    it('changes a person\'s level in place, then reads the list again', () => {
        const f = render();
        const select = row(f, 'u-bob').querySelector('select') as HTMLSelectElement;
        select.value = 'send';
        select.dispatchEvent(new Event('change'));

        expect(email.changeMailboxAccess, 'a change names the access row').toHaveBeenCalledExactlyOnceWith('mb-1', 'd-bob', 'send');
        expect(email.mailboxAccess).toHaveBeenCalledTimes(2);
    });

    it('removes a person only once the question is answered yes', () => {
        const f = render();
        confirmed = false;
        (row(f, 'u-bob').querySelector('[data-test="access-remove"]') as HTMLButtonElement).click();
        expect(email.removeMailboxAccess).not.toHaveBeenCalled();

        confirmed = true;
        (row(f, 'u-bob').querySelector('[data-test="access-remove"]') as HTMLButtonElement).click();
        expect(email.removeMailboxAccess).toHaveBeenCalledExactlyOnceWith('mb-1', 'd-bob');
    });

    it('finds people who may be added, leaves out who already has access, and adds the one picked at the level chosen', async () => {
        vi.useFakeTimers();
        const f = render();
        const input = el(f).querySelector('[data-test="access-add"] input') as HTMLInputElement;
        input.value = 'ca';
        input.dispatchEvent(new Event('input'));
        await vi.advanceTimersByTimeAsync(300);
        f.detectChanges();

        const found = Array.from(el(f).querySelectorAll('.mas__found .mas__name')).map(b => text(b));
        expect(found, 'Bob already has access').toEqual(['Cat Sender']);
        expect(email.mailboxAccessCandidates).toHaveBeenCalledExactlyOnceWith('mb-1', 'ca');

        (el(f).querySelector('.mas__found button') as HTMLButtonElement).click();
        f.detectChanges();
        const level = el(f).querySelector('[data-test="access-add"] select') as HTMLSelectElement;
        level.value = 'send';
        level.dispatchEvent(new Event('change'));
        f.detectChanges();
        (el(f).querySelector('[data-test="access-grant"]') as HTMLButtonElement).click();

        expect(email.giveMailboxAccess).toHaveBeenCalledExactlyOnceWith('mb-1', 'u-cat', 'send');
    });

    it('offers nothing the caller may not do, and says the server\'s reason', () => {
        const refused: MailboxAccessAnswer = { state: 'denied', reasonText: 'Only the owner gives access to this mailbox.' };
        const f = render({
            'email.mailbox.access.grant': refused,
            'email.mailbox.access.change': refused,
            'email.mailbox.access.revoke': refused,
        });

        expect(el(f).querySelector('[data-test="access-add"]')).toBeNull();
        expect(el(f).querySelector('[data-test="access-remove"]')).toBeNull();
        expect(row(f, 'u-bob').querySelector('select')).toBeNull();
        expect(text(row(f, 'u-bob'))).toContain('Read');
        expect(Array.from(el(f).querySelectorAll('[data-test="access-refused"]')).map(p => text(p)))
            .toEqual(['Only the owner gives access to this mailbox.']);
    });

    it('marks with a lock what needs an elevated session, and still offers it', () => {
        const f = render({ ...ALL, 'email.mailbox.access.grant': { state: 'elevate', reasonText: null } });

        expect(el(f).querySelector('[data-test="access-grant"] .bi-lock')).not.toBeNull();
    });
});
