import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { vi } from 'vitest';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError, Subject } from 'rxjs';
import { ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import { DateTimeFormatService, ToastService } from '@coolms/ui-angular';

import { EmailService } from './email.service';
import { EmailMailboxDto, MailboxTestResult } from './email.types';
import { oauthProviderName } from './oauth-provider-name';
import {
    MailboxConnectionSectionComponent,
    connectionDraftOf,
    connectionPatch,
    connectionStatusOf,
} from './mailbox-connection-section.component';

/**
 * A mailbox's Connection settings are saved on their own, naming the version they were read at, and only the fields
 * the person changed: a field someone else changed meanwhile is never written back from this read. Settings changed
 * since are refused (412), said, and Reload offered; a read without a version saves nothing. What the caller may do is
 * the server's answer: `denied` shows them read-only.
 */
describe('MailboxConnectionSectionComponent -- a section saved on its own, at the version it was read', () => {
    const MAILBOX: EmailMailboxDto = {
        id: 'mb-1', label: 'Support', emailAddress: 'support@example.test',
        imapHost: 'imap.example.test', imapPort: 993, imapSecurity: 'ssl', imapUsername: 'support@example.test',
        smtpHost: 'smtp.example.test', smtpPort: 465, smtpSecurity: 'ssl', smtpUsername: 'support@example.test',
        enabled: true, authMethod: 'password', hasCredential: true, connectionKind: 'ok', version: 'v7',
    };

    describe('what a save sends', () => {
        it('nothing changed: an empty patch', () => {
            expect(connectionPatch(MAILBOX, connectionDraftOf(MAILBOX), '')).toEqual({});
        });

        it('only the changed fields, and a password only when one was typed', () => {
            const draft = { ...connectionDraftOf(MAILBOX), imapPort: 143, imapSecurity: 'starttls' as const };

            expect(connectionPatch(MAILBOX, draft, '')).toEqual({ imapPort: 143, imapSecurity: 'starttls' });
            expect(connectionPatch(MAILBOX, draft, 'new secret')).toEqual({
                imapPort: 143, imapSecurity: 'starttls', password: 'new secret',
            });
            expect(connectionPatch(MAILBOX, connectionDraftOf(MAILBOX), '   ')).toEqual({});
        });
    });

    it('says the last fetch in words, a stopped mailbox with the server\'s sentence for why', () => {
        expect(connectionStatusOf(MAILBOX).text).toBe('Connected');
        expect(connectionStatusOf({
            ...MAILBOX, connectionKind: 'permanent', connectionErrorKind: 'auth_refused', connectionErrorText: 'Said by the server.',
        })).toEqual({ tone: 'stop', text: 'Stopped. Said by the server.' });
        // The kind is for behaviour: with no sentence from the server, no reason is made up for it.
        for (const text of [null, undefined, '  ']) {
            expect(connectionStatusOf({ ...MAILBOX, connectionKind: 'permanent', connectionErrorKind: 'auth_refused', connectionErrorText: text }))
                .toEqual({ tone: 'stop', text: 'Stopped' });
        }
        expect(connectionStatusOf({ ...MAILBOX, connectionKind: null }).text).toBe('Not fetched yet');
    });

    it('says a mailbox held back as the server says it, with when it is tried again; without a sentence, that it retries', () => {
        const held = "The mail server isn't responding; we'll try again at 01:40.";
        expect(connectionStatusOf({
            ...MAILBOX, connectionKind: 'transient', connectionErrorKind: 'not_responding', connectionErrorText: held,
            connectionRetryAt: '2026-11-22T01:40:00+03:00',
        })).toEqual({ tone: 'warn', text: held });
        for (const text of [null, undefined, '  ']) {
            expect(connectionStatusOf({ ...MAILBOX, connectionKind: 'transient', connectionErrorText: text }))
                .toEqual({ tone: 'warn', text: 'Retrying: the last fetch failed' });
        }
    });

    describe('saving', () => {
        let email: SpyObj<EmailService>;
        let toast: SpyObj<ToastService>;

        function render(mailbox: EmailMailboxDto, access: 'allowed' | 'elevate' | 'denied' = 'allowed', part: 'connection' | 'sync' = 'connection') {
            const fixture = TestBed.createComponent(MailboxConnectionSectionComponent);
            fixture.componentRef.setInput('mailbox', mailbox);
            fixture.componentRef.setInput('access', access);
            fixture.componentRef.setInput('part', part);
            fixture.detectChanges();
            return fixture;
        }

        beforeEach(() => {
            email = createSpyObj<EmailService>('EmailService', ['saveMailboxSection', 'authorizeMailbox', 'retryMailbox', 'testMailbox']);
            toast = createSpyObj<ToastService>('ToastService', ['success', 'error', 'show']);
            TestBed.configureTestingModule({
                imports: [MailboxConnectionSectionComponent],
                providers: [
                    { provide: EmailService, useValue: email },
                    { provide: ToastService, useValue: toast },
                    { provide: DateTimeFormatService, useValue: { dateTime: () => '5 Nov, 10:00' } },
                    { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
                    { provide: ElevationService, useValue: { elevated: () => false, offerFor: () => of(true) } },
                ],
            });
        });

        it('names the version it was read at, sends only the change, and hands the answer back as the new read', () => {
            const answer = { ...MAILBOX, imapPort: 143, version: 'v8' };
            email.saveMailboxSection.mockReturnValue(of(answer));
            const fixture = render(MAILBOX);
            const section = fixture.componentInstance;
            const saved = vi.fn();
            section.saved.subscribe(saved);

            section.set('imapPort', 143);
            section.save();

            expect(email.saveMailboxSection).toHaveBeenCalledExactlyOnceWith('mb-1', { imapPort: 143 }, 'v7');
            expect(saved).toHaveBeenCalledExactlyOnceWith(answer);
        });

        it('a password typed while the save ran stays; the one that was sent is cleared', () => {
            const answer = new Subject<EmailMailboxDto>();
            email.saveMailboxSection.mockReturnValue(answer);
            const section = render(MAILBOX).componentInstance;

            section.password.set('sent');
            section.save();
            section.password.set('typed since');
            answer.next({ ...MAILBOX, version: 'v8' });
            expect(section.password()).toBe('typed since');

            section.save();
            answer.next({ ...MAILBOX, version: 'v9' });
            expect(section.password()).toBe('');
        });

        it('settings changed since they were read: refused, said, Reload offered, nothing sent again', () => {
            email.saveMailboxSection.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 412 })));
            const fixture = render(MAILBOX);
            const section = fixture.componentInstance;
            const reload = vi.fn();
            section.reload.subscribe(reload);

            section.set('smtpHost', 'mail.example.test');
            section.save();

            expect(email.saveMailboxSection).toHaveBeenCalledTimes(1);
            const shown = toast.show.mock.lastCall![0] as { title: string; action: { run: () => void } };
            expect(shown.title).toBe('These settings were changed since they were read');
            shown.action.run();
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('a read without a version: no Save, and it says why', () => {
            const fixture = render({ ...MAILBOX, version: undefined });
            const host = fixture.nativeElement as HTMLElement;

            expect(host.textContent).toContain('read without a version, so they cannot be saved here');
            expect(fixture.componentInstance.editable(), 'the pane draws no Save').toBe(false);
        });

        it('settings the caller may only read: every field disabled, no Save, and it says who can change them', () => {
            const fixture = render(MAILBOX, 'denied');
            const host = fixture.nativeElement as HTMLElement;

            expect((host.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
            expect(host.textContent).toContain('Only the mailbox\'s owners can change these settings.');
            expect(fixture.componentInstance.editable(), 'the pane draws no Save').toBe(false);
        });

        it('a save the server answers "elevate" for asks for an elevated session first, then saves', () => {
            email.saveMailboxSection.mockReturnValue(of(MAILBOX));
            const fixture = render(MAILBOX, 'elevate', 'sync');
            const section = fixture.componentInstance;

            section.set('enabled', false);
            section.save();

            expect(email.saveMailboxSection).toHaveBeenCalledExactlyOnceWith('mb-1', { enabled: false }, 'v7');
        });

        it('another section\'s save keeps what was typed here and not saved, a password too; an untouched field follows', () => {
            const fixture = render(MAILBOX);
            const section = fixture.componentInstance;
            section.set('imapPort', 143);
            section.password.set('not saved yet');

            // The Mailbox section saved: its answer is the page's new read, with an SMTP host someone else changed.
            fixture.componentRef.setInput('mailbox', { ...MAILBOX, label: 'Renamed', smtpHost: 'mx.example.test', version: 'v8' });
            fixture.detectChanges();

            expect(section.draft().imapPort, 'typed here, kept').toBe(143);
            expect(section.password(), 'typed here, kept').toBe('not saved yet');
            expect(section.draft().smtpHost, 'untouched here, follows the read').toBe('mx.example.test');
        });

        it('a Reload starts the section over from the read, dropping what was typed', () => {
            const fixture = render(MAILBOX);
            const section = fixture.componentInstance;
            section.set('imapPort', 143);
            section.password.set('typed');

            fixture.componentRef.setInput('reset', 1);
            fixture.detectChanges();

            expect(section.draft().imapPort).toBe(993);
            expect(section.password()).toBe('');
        });

        it('the test signs in with what is typed, says each line as the server gives it, and saves nothing', () => {
            email.testMailbox.mockReturnValue(of({
                imap: { ok: true },
                smtp: { ok: false, errorKind: 'unreachable', message: 'The server did not answer: check the host, the port and the security.' },
                sending: {
                    severity: 'error', message: 'Sending fails through SMTP: the server did not answer: check the host, the port and the security.',
                    mode: 'smtp', path: null, api: null,
                },
            }));
            const fixture = render({ ...MAILBOX, access: 'manager' });
            const section = fixture.componentInstance;
            section.set('imapPort', 143);
            section.password.set('typed');

            section.test();
            fixture.detectChanges();

            expect(email.testMailbox).toHaveBeenCalledExactlyOnceWith('mb-1', expect.objectContaining({
                imapPort: 143, password: 'typed', imapUsername: 'support@example.test',
            }));
            expect(email.saveMailboxSection).not.toHaveBeenCalled();
            const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
            expect(text).toContain('Incoming (IMAP): connected');
            expect(text).toContain('Sending fails through SMTP: the server did not answer: check the host, the port and the security.');
            expect(text).toContain('Outgoing (SMTP): The server did not answer: check the host, the port and the security.');
        });

        /**
         * The answers below are the server's, shape and sentence: what its connection tester builds for each case,
         * the classifier's and the API check's fixed sentences filled in. A sentence drawn with anything added to it,
         * or an SMTP line hidden or coloured, fails here.
         */
        describe('what a test found about sending, as the server answers it', () => {
            const GMAIL_API = 'Gmail API';
            const NOT_ENABLED = 'it is not switched on for this installation; an administrator enables it.';
            const NO_CONSENT = 'the mailbox\'s sign-in does not include sending; connect the mailbox again.';
            const REFUSED = 'it refused the last message at 2026-11-11 09:30 UTC (403), and none has gone through since.';
            const UNREACHABLE = 'The server did not answer: check the host, the port and the security.';
            const AUTH_REFUSED = 'The server refused the sign-in: check the username and password.';
            const SMTP_DOWN = { ok: false, errorKind: 'unreachable' as const, message: UNREACHABLE };
            const severityClasses = ['text-success', 'text-warning', 'text-danger'];
            const icons = ['bi-check-circle-fill', 'bi-exclamation-triangle-fill', 'bi-x-circle-fill'];

            function tested(result: MailboxTestResult): HTMLElement {
                email.testMailbox.mockReturnValue(of(result));
                const fixture = render({ ...MAILBOX, access: 'manager' });
                fixture.componentInstance.test();
                fixture.detectChanges();
                return fixture.nativeElement as HTMLElement;
            }
            const textOf = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
            const coloursOf = (el: Element | null): string[] => severityClasses.filter(c => el?.classList.contains(c));
            const iconsOf = (el: Element | null): string[] => icons.filter(c => el?.querySelector('i')?.classList.contains(c));

            const cases: Array<{
                name: string; result: MailboxTestResult; text: string; colour: string; icon: string; smtp: string | null;
            }> = [
                {
                    name: 'auto, the API works: green, no SMTP line',
                    result: {
                        imap: { ok: true },
                        smtp: null,
                        sending: {
                            severity: 'ok', message: 'Sending: through Gmail API, works.', mode: 'auto', path: 'api',
                            api: { ok: true, name: GMAIL_API },
                        },
                    },
                    text: 'Sending: through Gmail API, works.', colour: 'text-success', icon: 'bi-check-circle-fill', smtp: null,
                },
                {
                    name: 'auto, the API unavailable and SMTP works: amber',
                    result: {
                        imap: { ok: true },
                        smtp: { ok: true },
                        sending: {
                            severity: 'warning', message: `Sending works through SMTP; Gmail API unavailable: ${NO_CONSENT}`,
                            mode: 'auto', path: 'smtp', api: { ok: false, name: GMAIL_API, state: 'no_consent', message: NO_CONSENT },
                        },
                    },
                    text: 'Sending works through SMTP; Gmail API unavailable: the mailbox\'s sign-in does not include sending; connect the mailbox again.',
                    colour: 'text-warning', icon: 'bi-exclamation-triangle-fill', smtp: 'Outgoing (SMTP): connected',
                },
                {
                    name: 'auto, the API unavailable and SMTP fails too: red, path null, SMTP\'s reason shown uncoloured',
                    result: {
                        imap: { ok: true },
                        smtp: SMTP_DOWN,
                        sending: {
                            severity: 'error',
                            message: 'Sending fails: Gmail API unavailable (it is not switched on for this installation; an administrator enables it)'
                                + ', and through SMTP: the server did not answer: check the host, the port and the security.',
                            mode: 'auto', path: null, api: { ok: false, name: GMAIL_API, state: 'not_enabled', message: NOT_ENABLED },
                        },
                    },
                    text: 'Sending fails: Gmail API unavailable (it is not switched on for this installation; an administrator enables it)'
                        + ', and through SMTP: the server did not answer: check the host, the port and the security.',
                    colour: 'text-danger', icon: 'bi-x-circle-fill', smtp: `Outgoing (SMTP): ${UNREACHABLE}`,
                },
                {
                    name: 'auto, the API refuses: red, no fall back, no SMTP line',
                    result: {
                        imap: { ok: true },
                        smtp: null,
                        sending: {
                            severity: 'error',
                            message: 'Sending fails through Gmail API: it refused the last message at 2026-11-11 09:30 UTC (403), and none has gone'
                                + ' through since; it does not fall back to SMTP.',
                            mode: 'auto', path: null, api: { ok: false, name: GMAIL_API, reason: '403', message: REFUSED },
                        },
                    },
                    text: 'Sending fails through Gmail API: it refused the last message at 2026-11-11 09:30 UTC (403), and none has gone'
                        + ' through since; it does not fall back to SMTP.',
                    colour: 'text-danger', icon: 'bi-x-circle-fill', smtp: null,
                },
                {
                    name: 'SMTP mode, SMTP works: green',
                    result: {
                        imap: { ok: true },
                        smtp: { ok: true },
                        sending: { severity: 'ok', message: 'Sending: through SMTP, works.', mode: 'smtp', path: 'smtp', api: null },
                    },
                    text: 'Sending: through SMTP, works.', colour: 'text-success', icon: 'bi-check-circle-fill', smtp: 'Outgoing (SMTP): connected',
                },
                {
                    name: 'SMTP mode, SMTP fails: red, path null, SMTP\'s reason shown uncoloured',
                    result: {
                        imap: { ok: true },
                        smtp: { ok: false, errorKind: 'auth_refused', message: AUTH_REFUSED },
                        sending: {
                            severity: 'error', message: 'Sending fails through SMTP: the server refused the sign-in: check the username and password.',
                            mode: 'smtp', path: null, api: null,
                        },
                    },
                    text: 'Sending fails through SMTP: the server refused the sign-in: check the username and password.', colour: 'text-danger',
                    icon: 'bi-x-circle-fill', smtp: `Outgoing (SMTP): ${AUTH_REFUSED}`,
                },
                {
                    name: 'the system mailbox, its API unavailable: red, no SMTP line',
                    result: {
                        imap: { ok: true },
                        smtp: null,
                        sending: {
                            severity: 'error',
                            message: 'Sending fails: Gmail API is unavailable (it is not switched on for this installation; an administrator enables'
                                + ' it), and the platform\'s own mail is sent only through it.',
                            mode: 'auto', path: null, api: { ok: false, name: GMAIL_API, state: 'not_enabled', message: NOT_ENABLED },
                        },
                    },
                    text: 'Sending fails: Gmail API is unavailable (it is not switched on for this installation; an administrator enables'
                        + ' it), and the platform\'s own mail is sent only through it.',
                    colour: 'text-danger', icon: 'bi-x-circle-fill', smtp: null,
                },
            ];

            for (const c of cases) {
                it(`${c.name}: the server's sentence as given, its severity's colour and icon`, () => {
                    const host = tested(c.result);
                    const sending = host.querySelector('[data-test=test-sending]');
                    const smtp = host.querySelector('[data-test=test-smtp]');

                    expect(textOf(sending)).toBe(c.text);
                    expect(coloursOf(sending)).toEqual([c.colour]);
                    expect(iconsOf(sending)).toEqual([c.icon]);
                    expect(textOf(host.querySelector('[data-test=test-imap]'))).toBe('Incoming (IMAP): connected');
                    if (null === c.smtp) {
                        expect(smtp, 'no SMTP line when SMTP was not tried').toBeNull();
                    } else {
                        expect(textOf(smtp)).toBe(c.smtp);
                        expect(coloursOf(smtp), 'the SMTP detail is never coloured').toEqual([]);
                    }
                });
            }

            it('a failing SMTP next to a working API colours nothing red', () => {
                const host = tested({
                    imap: { ok: true },
                    smtp: SMTP_DOWN,
                    sending: {
                        severity: 'ok', message: 'Sending: through Gmail API, works.', mode: 'auto', path: 'api',
                        api: { ok: true, name: GMAIL_API },
                    },
                });

                expect(coloursOf(host.querySelector('[data-test=test-sending]'))).toEqual(['text-success']);
                expect(host.querySelectorAll('ul .text-danger').length).toBe(0);
                expect(coloursOf(host.querySelector('[data-test=test-smtp]'))).toEqual([]);
            });
        });

        it('too many tests: says when to try again, from Retry-After', () => {
            email.testMailbox.mockReturnValue(throwError(() => new HttpErrorResponse({
                status: 429, headers: new HttpHeaders({ 'Retry-After': '90' }),
            })));
            const section = render(MAILBOX).componentInstance;

            section.test();

            expect(section.testRefused()).toBe('Too many tests: try again in 90 seconds.');
        });

        it('an owner who is not an administrator signs in as the address: names shown read-only, never sent by a test', () => {
            email.testMailbox.mockReturnValue(of({ imap: { ok: true }, smtp: { ok: true } }));
            const fixture = render({ ...MAILBOX, access: 'owner' });
            const host = fixture.nativeElement as HTMLElement;

            expect((host.querySelector('[name=imapUsername]') as HTMLInputElement).readOnly).toBe(true);
            expect((host.querySelector('[name=smtpUsername]') as HTMLInputElement).readOnly).toBe(true);
            expect(host.textContent).toContain('Your mailbox signs in as its address.');

            fixture.componentInstance.test();
            const sent = email.testMailbox.mock.lastCall![1];
            expect('imapUsername' in sent).toBe(false);
            expect('smtpUsername' in sent).toBe(false);
        });

        it('past mail is a choice: back to the default sends null, all of it is -1', () => {
            email.saveMailboxSection.mockReturnValue(of(MAILBOX));
            const mailbox = { ...MAILBOX, backfillDepthMonths: 24 } as EmailMailboxDto;
            const section = render(mailbox, 'allowed', 'sync').componentInstance;

            expect(section.backfillChoice()).toBe('months');
            section.chooseBackfill('default');
            expect(connectionPatch(mailbox, section.draft(), '')).toEqual({ backfillDepthMonths: null });
            section.save();
            expect(email.saveMailboxSection).toHaveBeenCalledExactlyOnceWith('mb-1', { backfillDepthMonths: null }, 'v7');

            section.chooseBackfill('all');
            expect(section.draft().backfillDepthMonths).toBe(-1);
            section.chooseBackfill('none');
            expect(section.draft().backfillDepthMonths).toBe(0);
        });

        it('someone who may only read the settings is offered no test', () => {
            // The button is the pane's (the page draws it only for someone who may change the settings); the section
            // says nothing about a test either.
            const host = render(MAILBOX, 'denied').nativeElement as HTMLElement;

            expect(host.textContent).not.toContain('Test connection signs in');
        });

        it('each pane saves only its own fields, and Discard keeps the other pane\'s edits', () => {
            email.saveMailboxSection.mockReturnValue(of(MAILBOX));
            const connection = render(MAILBOX).componentInstance;
            connection.set('imapPort', 143);
            connection.set('enabled', false);
            expect(connection.patch()).toEqual({ imapPort: 143 });
            connection.save();
            expect(email.saveMailboxSection).toHaveBeenCalledExactlyOnceWith('mb-1', { imapPort: 143 }, 'v7');

            const sync = render(MAILBOX, 'allowed', 'sync').componentInstance;
            sync.set('imapPort', 143);
            sync.set('enabled', false);
            expect(sync.patch()).toEqual({ enabled: false });
            sync.discard();
            expect(sync.draft().enabled, 'its own field, discarded').toBe(true);
            expect(sync.draft().imapPort, 'the other pane\'s field, kept').toBe(143);
        });

        it('names the sign-in provider as its owner writes it: Microsoft, Google, any other capitalised, none as its provider', () => {
            const line = (provider: string | null): string => {
                const fixture = render({ ...MAILBOX, authMethod: 'oauth', oauthProvider: provider, oauthConnected: true } as EmailMailboxDto);
                const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
                return (/Signs in through ([^:]+):/.exec(text.replace(/\s+/g, ' '))?.[1] ?? '').trim();
            };

            expect(line('microsoft')).toBe('Microsoft');
            expect(line('google')).toBe('Google');
            expect(line('fastmail')).toBe('Fastmail');
            expect(line(null)).toBe('its provider');
            expect(oauthProviderName('  ')).toBeNull();
            expect(oauthProviderName('MICROSOFT')).toBe('Microsoft');
        });

        it('the sync depth appears only when the read carries it', () => {
            expect((render(MAILBOX, 'allowed', 'sync').nativeElement as HTMLElement).querySelector('[name=backfillDepthMonths]')).toBeNull();
            expect((render({ ...MAILBOX, backfillDepthMonths: 6 } as EmailMailboxDto, 'allowed', 'sync').nativeElement as HTMLElement)
                .querySelector('[name=backfillDepthMonths]')).not.toBeNull();
        });

        describe('a stopped mailbox', () => {
            const STOPPED: EmailMailboxDto = {
                ...MAILBOX, connectionKind: 'permanent', connectionErrorKind: 'auth_refused',
                connectionErrorDetail: 'Invalid credentials (Failure)', connectionErrorAt: '2026-11-05T10:00:00+00:00',
            };
            function retryButton(fixture: { nativeElement: unknown }): HTMLButtonElement | null {
                return (fixture.nativeElement as HTMLElement).querySelector('[data-test=mailbox-retry]');
            }
            function shown(mailbox: EmailMailboxDto, manage: 'allowed' | 'elevate' | 'denied') {
                const fixture = TestBed.createComponent(MailboxConnectionSectionComponent);
                fixture.componentRef.setInput('mailbox', mailbox);
                fixture.componentRef.setInput('authorizeAccess', manage);
                fixture.detectChanges();
                return fixture;
            }

            it('says what the provider said, and offers Retry to who may manage it', () => {
                const fixture = shown(STOPPED, 'allowed');
                const detail = (fixture.nativeElement as HTMLElement).querySelector('[data-test=mailbox-error-detail]');
                expect(detail?.textContent).toContain('Invalid credentials (Failure)');
                expect(detail?.textContent).toContain('5 Nov, 10:00');
                expect(retryButton(fixture)).not.toBeNull();
            });

            it('offers no Retry to who may not, and none to a mailbox that is not stopped', () => {
                expect(retryButton(shown(STOPPED, 'denied'))).toBeNull();
                expect(retryButton(shown({ ...STOPPED, connectionKind: 'ok' }, 'allowed'))).toBeNull();
            });

            it('keeps an old error to itself once the mailbox has recovered', () => {
                const fixture = shown({ ...STOPPED, connectionKind: 'ok' }, 'allowed');
                expect((fixture.nativeElement as HTMLElement).querySelector('[data-test=mailbox-error-detail]')).toBeNull();
            });

            it('Retry asks once, then reads the mailbox again', () => {
                email.retryMailbox.mockReturnValue(of({ connectionKind: 'pending_recheck', lifted: true }));
                const fixture = shown(STOPPED, 'allowed');
                const reload = vi.fn();
                fixture.componentInstance.reload.subscribe(reload);

                retryButton(fixture)?.click();

                expect(email.retryMailbox).toHaveBeenCalledExactlyOnceWith('mb-1');
                expect(reload).toHaveBeenCalledTimes(1);
                expect(fixture.componentInstance.retrying()).toBe(false);
            });

            it('a refused Retry is said, and the button comes back', () => {
                email.retryMailbox.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403 })));
                const fixture = shown(STOPPED, 'allowed');
                const reload = vi.fn();
                fixture.componentInstance.reload.subscribe(reload);

                retryButton(fixture)?.click();

                expect(toast.error).toHaveBeenCalledExactlyOnceWith('failed');
                expect(reload).not.toHaveBeenCalled();
                expect(fixture.componentInstance.retrying()).toBe(false);
            });
        });
    });
});
