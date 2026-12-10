import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';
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
    toolbarNode('/sign-in-again', { icon: 'arrow-clockwise', label: 'Sign in again', action: 'reconnect', surface: 'both' }),
];

/**
 * A right-click on a mailbox in the mailbox list opens that mailbox's menu and never switches the open mailbox: only
 * a left click does. The menu's actions act on the mailbox right-clicked.
 */
describe('EmailMailboxPageComponent -- a mailbox menu keeps the open mailbox', () => {
    let menus: Array<{ context: Record<string, unknown>; act: (a: string) => void; actions: string[] }>;
    let opened: string[];

    beforeEach(() => {
        menus = [];
        opened = [];
    });

    function render(nodes: NaviGraphNode[]): EmailMailboxPageComponent {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [EmailMailboxPageComponent],
            providers: [
                {
                    provide: EmailService,
                    useValue: {
                        listMailboxes: () => of([{ id: 'mb1', label: 'Work' }, { id: 'mb2', label: 'Sales', connectionNeedsSignIn: true }] as EmailMailboxDto[]),
                        listFolders: () => of([]),
                        folderTree: () => of({ folders: [], canCreateTop: false, held: false }),
                        listMessages: () => of([]),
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
                { provide: ErrorHandlerService, useValue: {} },
                { provide: EmailLiveEventsService, useValue: { watch: () => NEVER } },
                { provide: ContextMenuService, useValue: { menu: () => null, openFromNodes: (_e: MouseEvent, n: NaviGraphNode[], context: Record<string, unknown>, act: (a: string) => void) => { menus.push({ context, act, actions: n.map(x => String(x.meta['action'])) }); } } },
                { provide: CrumbNamesService, useValue: { setTail: (): void => {} } },
            ],
        });
        TestBed.overrideComponent(EmailMailboxPageComponent, {
            set: { providers: [{ provide: MailboxSettingsModal, useValue: { attach: (): void => {}, open: (id: string) => opened.push(id) } }] },
        });
        const fixture = TestBed.createComponent(EmailMailboxPageComponent);
        fixture.detectChanges();
        fixture.detectChanges();

        return fixture.componentInstance;
    }


    it('keeps the open mailbox open: a right-click on another one opens its menu, and does not switch', () => {
        const page = render(NODES);
        page.selectedMailboxId.set('mb1');

        page.onMailboxContextMenu(new MouseEvent('contextmenu'), 'mb2');

        expect(page.selectedMailboxId()).withContext('the open mailbox').toBe('mb1');
        expect(menus.length).toBe(1);
        expect(menus[0].context['_mailboxNeedsReconnect']).withContext('read of the right-clicked mailbox').toBeTrue();
    });

    it('offers on another mailbox only the actions told their mailbox; on the open one, all of the bar\'s', () => {
        const page = render(NODES);
        page.selectedMailboxId.set('mb1');

        page.onMailboxContextMenu(new MouseEvent('contextmenu'), 'mb2');
        page.onMailboxContextMenu(new MouseEvent('contextmenu'), 'mb1');

        expect(menus[0].actions).toEqual(['mailbox-settings']);
        expect(menus[1].actions).toEqual(['mailbox-settings', 'reconnect']);
    });

    it('acts on the right-clicked mailbox: its Settings opens the settings of that mailbox', () => {
        const page = render(NODES);
        page.selectedMailboxId.set('mb1');

        page.onMailboxContextMenu(new MouseEvent('contextmenu'), 'mb2');
        menus[0].act('mailbox-settings');

        expect(opened).toEqual(['mb2']);
        expect(page.selectedMailboxId()).toBe('mb1');
    });
});
