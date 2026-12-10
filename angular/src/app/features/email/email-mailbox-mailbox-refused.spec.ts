import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { AppConfigState, ErrorHandlerService, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import {
    ConfirmDialogService,
    ContextMenuService,
    DateTimeFormatService,
    DraftStoreService,
    ToastService,
} from '@coolms/ui-angular';
import { ContactsService } from '../contacts/contacts.service';
import { CrumbNamesService } from '../../shell/crumb-names.service';
import { EmailLiveEventsService } from './email-live-events.service';
import { EmailMailboxPageComponent } from './email-mailbox.page';
import { EmailService } from './email.service';
import { type EmailMailboxDto } from './email.types';
import { MAIL_PREFERENCE_DEFAULTS, MailPreferencesService } from './mail-preferences.service';
import { MailboxSettingsModal } from './mailbox-settings-modal.service';

function toolbarNode(path: string, meta: Record<string, unknown>): NaviGraphNode {
    return { id: path, path, title: path, parentId: null, sortOrder: 0, isActive: true, isVisible: true, meta, children: [] };
}

/** The page's toolbar tree as the server serves it: page actions in the header, the mailbox's settings in the bar. */
const NODES: NaviGraphNode[] = [
    toolbarNode('/compose', { icon: 'pencil-square', label: 'Compose', action: 'compose', position: 'header' }),
    toolbarNode('/mailbox-settings', { icon: 'gear', label: 'Settings', action: 'mailbox-settings', surface: 'both' }),
];

/**
 * A mailbox whose folders the person may not read (403): the list says its mail cannot be read, with the server's
 * sentence, never "This folder is empty", and no message is asked for.
 */
describe('EmailMailboxPageComponent -- a mailbox whose mail cannot be read', () => {
    let messageReads: number;

    beforeEach(() => { messageReads = 0; });

    function render(nodes: NaviGraphNode[]): HTMLElement {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [EmailMailboxPageComponent],
            providers: [
                {
                    provide: EmailService,
                    useValue: {
                        listMailboxes: () => of([{ id: 'mb1', label: 'Work' } as EmailMailboxDto]),
                        listFolders: () => throwError(() => new HttpErrorResponse({ status: 403 })),
                        folderTree: () => throwError(() => new HttpErrorResponse({ status: 403, error: { detail: 'You may not read this mailbox.' } })),
                        listMessages: () => { messageReads++; return of([]); },
                        listInboundWorkflowOptions: () => of([]),
                        listOAuthProviders: () => of([]),
                    },
                },
                { provide: MailPreferencesService, useValue: { readOrDefaults: () => of(MAIL_PREFERENCE_DEFAULTS) } },
                { provide: ToastService, useValue: { error: (): void => {}, success: (): void => {}, info: (): void => {} } },
                { provide: Router, useValue: { events: NEVER, navigate: () => Promise.resolve(true) } },
                {
                    provide: ActivatedRoute,
                    useValue: { queryParamMap: NEVER, snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } },
                },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (selector: unknown) => selector === AppConfigState.manifest
                            ? { navi: { graphBySlug: '/navi/{slug}' } }
                            : null,
                    },
                },
                { provide: NaviGraphService, useValue: { loadTree: () => of(nodes), isVisible: () => true } },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: DraftStoreService, useValue: {} },
                { provide: ContactsService, useValue: {} },
                { provide: DateTimeFormatService, useValue: {} },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'You may not read this mailbox.' } },
                { provide: EmailLiveEventsService, useValue: { watch: () => NEVER } },
                { provide: ContextMenuService, useValue: { menu: () => null } },
                { provide: CrumbNamesService, useValue: { setTail: (): void => {} } },
            ],
        });
        TestBed.overrideComponent(EmailMailboxPageComponent, {
            set: { providers: [{ provide: MailboxSettingsModal, useValue: { attach: (): void => {} } }] },
        });
        const fixture = TestBed.createComponent(EmailMailboxPageComponent);
        fixture.detectChanges();
        fixture.detectChanges();

        return fixture.nativeElement as HTMLElement;
    }

    it('says the mailbox cannot be read, and reads no message', () => {
        const el = render(NODES);

        expect(el.querySelector('[data-test="mailbox-refused"]')).not.toBeNull();
        expect(el.textContent).not.toContain('This folder is empty.');
        expect(messageReads).toBe(0);
    });
});
