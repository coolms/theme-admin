import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { ELEVATION_REQUIRED_HEADER, ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, ToastService } from '@coolms/ui-angular';

import { EmailService } from './email.service';
import { EmailMailboxDto } from './email.types';
import { MailboxSettingsComponent } from './mailbox-settings.component';

/**
 * A mailbox's settings, in the settings shell's object scope: the mailbox and what the caller may do to it are read
 * together; the host's pane is shown, and a pick is told to the host (which keeps the URL); each pane saves on its
 * own; someone who may only read the settings sees them so, with no Save and no Delete; Access is a shared mailbox's;
 * Delete is the last pane, asks first and tells the host. It draws no back link.
 */
describe('MailboxSettingsComponent -- one mailbox\'s settings, a pane at a time', () => {
    const MAILBOX: EmailMailboxDto = {
        id: 'mb-1', label: 'Support', emailAddress: 'support@example.test', kind: 'personal',
        imapHost: 'imap.example.test', imapPort: 993, imapSecurity: 'ssl', smtpHost: 'smtp.example.test',
        smtpPort: 465, smtpSecurity: 'ssl', enabled: true, authMethod: 'password', version: 'v7',
    };
    let email: SpyObj<EmailService>;
    let confirmed: boolean;
    let asked: { title?: string; message?: string } | null;

    function render(mailbox: EmailMailboxDto, update: 'allowed' | 'elevate' | 'denied', pane: string | null = null) {
        email.getMailbox.mockReturnValue(of(mailbox));
        email.mailboxCapabilities.mockReturnValue(of({ 'email.mailbox.update': update, 'email.mailbox.authorize': update }));
        const fixture = TestBed.createComponent(MailboxSettingsComponent);
        fixture.componentRef.setInput('mailboxId', 'mb-1');
        fixture.componentRef.setInput('paneId', pane);
        fixture.detectChanges();
        return fixture;
    }

    const panes = (host: HTMLElement) =>
        Array.from(host.querySelectorAll('.cms-settings-shell__item')).map(b => (b.textContent ?? '').trim());
    const buttons = (host: HTMLElement) =>
        Array.from(host.querySelectorAll('cms-settings-pane button')).map(b => (b.textContent ?? '').trim());

    beforeEach(() => {
        email = createSpyObj<EmailService>('EmailService', [
            'getMailbox', 'mailboxCapabilities', 'deleteMailbox', 'listInboundWorkflowOptions', 'listDelegations',
            'saveMailboxSection', 'authorizeMailbox', 'testMailbox', 'listAliases', 'mailboxAccess', 'mailboxAccessCapabilities',
        ]);
        email.listInboundWorkflowOptions.mockReturnValue(of([]));
        email.listDelegations.mockReturnValue(of([]));
        email.deleteMailbox.mockReturnValue(of({}));
        email.testMailbox.mockReturnValue(of({ imap: { ok: true }, smtp: { ok: true } }));
        confirmed = true;
        asked = null;
        TestBed.configureTestingModule({
            imports: [MailboxSettingsComponent],
            providers: [
                provideRouter([]),
                { provide: EmailService, useValue: email },
                { provide: ConfirmDialogService, useValue: { open: (o: { title?: string; message?: string }) => { asked = o; return of(confirmed); } } },
                { provide: ToastService, useValue: createSpyObj('ToastService', ['success', 'error', 'show']) },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                { provide: ElevationService, useValue: { elevated: () => false, offerFor: () => of(true) } },
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            ],
        });
    });

    it('reads the mailbox and the caller\'s answer for it together, and lists its panes, Delete last', () => {
        const host = render(MAILBOX, 'allowed').nativeElement as HTMLElement;

        expect(email.getMailbox).toHaveBeenCalledExactlyOnceWith('mb-1');
        expect(email.mailboxCapabilities).toHaveBeenCalledExactlyOnceWith('mb-1');
        expect(panes(host)).toEqual(['General', 'Addresses you send from', 'Connection', 'Sync', 'Filters', 'Rules', 'Access', 'Delete this mailbox']);
    });

    it('the host chooses the pane; a pick is told to the host, and an unknown pane is corrected to the first', () => {
        const fixture = render(MAILBOX, 'allowed', 'sync');
        const host = fixture.nativeElement as HTMLElement;
        const told: { pane: string; replace: boolean }[] = [];
        fixture.componentInstance.paneChange.subscribe(change => told.push(change));
        expect(host.querySelector('[name=enabled]')).not.toBeNull();
        expect(host.querySelector('[name=imapHost]')).toBeNull();

        fixture.componentInstance.open('rules');
        expect(told).toEqual([{ pane: 'rules', replace: false }]);

        fixture.componentRef.setInput('paneId', 'nonsense');
        fixture.detectChanges();
        expect(told[1]).toEqual({ pane: 'general', replace: true });
        expect(host.querySelector('[name=imapHost]')).toBeNull();
        expect(fixture.componentInstance.pane()).toBe('general');
    });

    it('a new mailbox from the host is read; a pane change reads nothing', () => {
        const fixture = render(MAILBOX, 'allowed', 'general');
        fixture.componentRef.setInput('paneId', 'connection');
        fixture.detectChanges();
        expect(email.getMailbox).toHaveBeenCalledTimes(1);

        fixture.componentRef.setInput('mailboxId', 'mb-2');
        fixture.detectChanges();
        expect(email.getMailbox).toHaveBeenCalledTimes(2);
        expect(email.getMailbox.mock.lastCall!).toEqual(['mb-2']);
    });

    it('draws no back link: the modal\'s close button is the way back', () => {
        const host = render(MAILBOX, 'allowed').nativeElement as HTMLElement;
        expect(host.querySelector('.cms-settings-shell__back')).toBeNull();
        expect(host.querySelector('.bi-arrow-left')).toBeNull();
    });

    it('settings the caller may only read: said at the top, fields disabled, no Save, no Delete', () => {
        const host = render(MAILBOX, 'denied').nativeElement as HTMLElement;

        expect(host.textContent).toContain('You can read these settings; only the mailbox\'s owners can change them.');
        expect(panes(host)).not.toContain('Delete this mailbox');
        expect(Array.from(host.querySelectorAll('fieldset')).every(f => (f as HTMLFieldSetElement).disabled)).toBe(true);
        expect(buttons(host)).not.toContain('Save');
    });

    it('Access is offered on a mailbox of either kind, only to someone who may change it', () => {
        expect(panes(render(MAILBOX, 'allowed').nativeElement)).toContain('Access');
        expect(panes(render({ ...MAILBOX, kind: 'shared' }, 'allowed').nativeElement)).toContain('Access');
        expect(panes(render({ ...MAILBOX, kind: 'shared' }, 'denied').nativeElement)).not.toContain('Access');
    });

    it('an administrator refused the addresses is not offered their pane; any other answer offers it', () => {
        const manager: EmailMailboxDto = { ...MAILBOX, access: 'manager' };
        const addresses = 'Addresses you send from';
        email.listAliases.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
        const host = render(manager, 'allowed', 'addresses').nativeElement as HTMLElement;
        expect(panes(host)).toEqual(['General', 'Connection', 'Sync', 'Filters', 'Rules', 'Access', 'Delete this mailbox']);
        expect(host.querySelector('app-mailbox-aliases-section')).toBeNull();
        expect(host.querySelector('app-mailbox-details-section'), 'the first pane instead').not.toBeNull();

        email.listAliases.mockReturnValue(of({ canManage: true, aliases: [] }));
        expect(panes(render(manager, 'allowed').nativeElement)).toContain(addresses);
        email.listAliases.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
        expect(panes(render(manager, 'allowed').nativeElement), 'a failure is the pane\'s to say').toContain(addresses);
        email.listAliases.mockReturnValue(throwError(() => new HttpErrorResponse({
            status: 403, headers: new HttpHeaders({ [ELEVATION_REQUIRED_HEADER]: '1' }),
        })));
        expect(panes(render(manager, 'allowed').nativeElement), 'so is one for want of elevation').toContain(addresses);
    });

    it('its own people are not asked about: their addresses are read when the pane opens', () => {
        render({ ...MAILBOX, access: 'owner' }, 'allowed');
        render(MAILBOX, 'allowed');
        expect(email.listAliases).not.toHaveBeenCalled();
    });

    it('a delegate reads the settings, told it reads them as a delegate', () => {
        const host = render({ ...MAILBOX, access: 'read_only' }, 'denied').nativeElement as HTMLElement;

        expect(host.textContent).toContain('You read this mailbox as a delegate (read only)');
        expect(panes(host)).not.toContain('Delete this mailbox');
    });

    it('a pane saves on its own: Save is off until it changes, and saves only that pane\'s fields', async () => {
        const fixture = render(MAILBOX, 'allowed', 'sync');
        // ngModel writes the read into the controls asynchronously: click only once the box shows it.
        await fixture.whenStable();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const save = () => Array.from(host.querySelectorAll('cms-settings-pane button'))
            .find(b => 'Save' === (b.textContent ?? '').trim()) as HTMLButtonElement;
        expect(save().disabled).toBe(true);

        email.saveMailboxSection.mockReturnValue(of({ ...MAILBOX, enabled: false, version: 'v8' }));
        const box = host.querySelector('[name=enabled]') as HTMLInputElement;
        box.click();
        fixture.detectChanges();
        expect(save().disabled).toBe(false);
        save().click();

        expect(email.saveMailboxSection).toHaveBeenCalledExactlyOnceWith('mb-1', { enabled: false }, 'v7');
    });

    it('Test connection is the Connection pane\'s, in its footer, and saves nothing', () => {
        const fixture = render(MAILBOX, 'allowed', 'connection');
        const host = fixture.nativeElement as HTMLElement;
        const test = Array.from(host.querySelectorAll('cms-settings-pane button'))
            .find(b => 'Test connection' === (b.textContent ?? '').trim()) as HTMLButtonElement;

        test.click();
        fixture.detectChanges();

        expect(email.testMailbox).toHaveBeenCalledTimes(1);
        expect(email.saveMailboxSection).not.toHaveBeenCalled();
        expect(host.textContent).toContain('Incoming (IMAP): connected');
    });

    it('deleting is the last pane, a danger one, and its question names what goes and what stays', () => {
        const fixture = render(MAILBOX, 'allowed', 'delete');
        const host = fixture.nativeElement as HTMLElement;
        expect(buttons(host)).toEqual(['Delete this mailbox']);

        confirmed = false;
        fixture.componentInstance.remove(MAILBOX);
        expect(asked?.title).toBe('Delete "Support"?');
        expect(asked?.message).toContain("CoolMS's copies of its mail, its rules and its settings are deleted.");
        expect(asked?.message).toContain('The account at the mail provider is not touched');
    });

    it('removing asks first; confirmed, the mailbox is deleted and the host is told', () => {
        const page = render(MAILBOX, 'allowed').componentInstance;
        let deleted = 0;
        page.deleted.subscribe(() => deleted++);

        confirmed = false;
        page.remove(MAILBOX);
        expect(email.deleteMailbox).not.toHaveBeenCalled();
        expect(deleted).toBe(0);

        confirmed = true;
        page.remove(MAILBOX);
        expect(email.deleteMailbox).toHaveBeenCalledExactlyOnceWith('mb-1');
        expect(deleted).toBe(1);
    });
});
