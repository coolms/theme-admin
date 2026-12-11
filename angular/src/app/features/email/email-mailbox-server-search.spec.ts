import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, Observable, Subject, of } from 'rxjs';
import { NaviGraphService } from '@coolms/core-angular';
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
import type { EmailMailboxDto, ServerSearchAnswerDto } from './email.types';
import { MAIL_PREFERENCE_DEFAULTS, MailPreferencesService } from './mail-preferences.service';
import { MailboxSettingsModal } from './mailbox-settings-modal.service';

/**
 * The mail page's search box: the stored messages and the open mailbox's server are searched once typing pauses for
 * 600 ms or at Enter, never per key; the other mailboxes' servers only when their row is pressed. The page is built
 * directly, not rendered.
 */
describe('EmailMailboxPageComponent -- hybrid search', () => {
    const MAILBOXES: EmailMailboxDto[] = [
        { id: 'mb1', label: 'Work', serverSearch: { state: 'supported' } },
        { id: 'mb2', label: 'Home', serverSearch: { state: 'unknown' } },
        { id: 'mb3', label: 'Old', serverSearch: { state: 'supported' } },
    ];

    let serverAsked: Array<{ mailboxId: string; q: string }>;
    let serverReplies: Map<string, Subject<ServerSearchAnswerDto>>;
    let localAsked: string[];

    function build(): EmailMailboxPageComponent {
        serverAsked = [];
        serverReplies = new Map();
        localAsked = [];
        const noop = (): void => undefined;
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: EmailService,
                    useValue: {
                        listMailboxes: () => of(MAILBOXES),
                        listFolders: () => of([]),
                        folderTree: () => of({ folders: [], canCreateTop: false, held: false }),
                        listMessages: () => of([]),
                        searchMessages: (query: { q: string }) => {
                            localAsked.push(query.q);
                            return of([]);
                        },
                        serverSearch: (mailboxId: string, q: string): Observable<ServerSearchAnswerDto> => {
                            serverAsked.push({ mailboxId, q });
                            const reply = new Subject<ServerSearchAnswerDto>();
                            serverReplies.set(mailboxId, reply);
                            return reply;
                        },
                        openServerMessage: () => null,
                    },
                },
                { provide: MailPreferencesService, useValue: { readOrDefaults: () => of(MAIL_PREFERENCE_DEFAULTS) } },
                { provide: ToastService, useValue: { error: noop, success: noop, info: noop } },
                { provide: Router, useValue: { events: NEVER } },
                { provide: ActivatedRoute, useValue: { queryParamMap: NEVER } },
                { provide: Store, useValue: { selectSnapshot: () => null } },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: DraftStoreService, useValue: {} },
                { provide: ContactsService, useValue: {} },
                { provide: DateTimeFormatService, useValue: {} },
                { provide: EmailLiveEventsService, useValue: { watch: () => NEVER } },
                { provide: NaviGraphService, useValue: {} },
                { provide: ContextMenuService, useValue: {} },
                { provide: CrumbNamesService, useValue: { setTail: noop } },
                { provide: MailboxSettingsModal, useValue: {} },
            ],
        });
        const page = TestBed.runInInjectionContext(() => new EmailMailboxPageComponent());
        page.mailboxes.set(MAILBOXES);
        page.selectedMailboxId.set('mb1');

        return page;
    }

    /** Types into the box as the template's two-way binding does. */
    const type = (page: EmailMailboxPageComponent, text: string): void => {
        page.searchQuery = text;
        page.onSearchTyped(text);
    };

    it('no server search while typing; one 600 ms after typing pauses; the stored messages with it', async () => {
        vi.useFakeTimers();
        const page = build();
        for (const text of ['i', 'in', 'inv', 'invo', 'invoice']) {
            type(page, text);
            await vi.advanceTimersByTimeAsync(200);
        }
        expect(serverAsked, 'nothing per key').toEqual([]);

        await vi.advanceTimersByTimeAsync(399);
        expect(serverAsked, '599 ms after the last key').toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        expect(serverAsked, 'one, for the open mailbox').toEqual([{ mailboxId: 'mb1', q: 'invoice' }]);
        expect(localAsked).toEqual(['invoice']);

        await vi.advanceTimersByTimeAsync(3000);
        expect(serverAsked.length, 'one search for one pause').toBe(1);
        page.clearSearch();
    });

    it('Enter searches at once, and the pause it ended asks nothing more', async () => {
        vi.useFakeTimers();
        const page = build();
        type(page, 'report');
        await vi.advanceTimersByTimeAsync(100);
        page.onSearchEnter();

        expect(serverAsked, 'Enter does not wait').toEqual([{ mailboxId: 'mb1', q: 'report' }]);

        await vi.advanceTimersByTimeAsync(2000);
        expect(serverAsked.length).toBe(1);
        page.clearSearch();
    });

    it('a pause on the query already shown asks nothing; Enter on it asks again', async () => {
        vi.useFakeTimers();
        const page = build();
        type(page, 'report');
        await vi.advanceTimersByTimeAsync(600);
        type(page, 'report ');
        await vi.advanceTimersByTimeAsync(600);
        expect(serverAsked.length, 'the same trimmed query, after a pause').toBe(1);

        page.onSearchEnter();
        expect(serverAsked.length, 'Enter is asked for').toBe(2);
        page.clearSearch();
    });

    it('what was typed before the first mailbox opened is kept and searched; switching mailboxes ends it', async () => {
        vi.useFakeTimers();
        const page = build();
        page.selectedMailboxId.set(null);
        type(page, 'invoice');
        await vi.advanceTimersByTimeAsync(600);
        expect(serverAsked, 'no mailbox open yet').toEqual([]);

        page.selectMailbox('mb1');

        expect(page.searchQuery, 'the first open keeps the box').toBe('invoice');
        expect(page.searchActive()).toBe(true);
        expect(serverAsked, 'and searches the mailbox it opened').toEqual([{ mailboxId: 'mb1', q: 'invoice' }]);
        expect(localAsked).toEqual(['invoice']);

        page.selectMailbox('mb1');
        expect(page.searchQuery, 'the same mailbox again is no switch').toBe('invoice');

        page.selectMailbox('mb2');
        expect(page.searchQuery, 'a switch clears the box').toBe('');
        expect(page.searchActive()).toBe(false);
        await vi.advanceTimersByTimeAsync(3000);
        expect(serverAsked.length, 'nothing more asked').toBe(1);
    });

    it('a pause still pending when the first mailbox opens asks nothing twice', async () => {
        vi.useFakeTimers();
        const page = build();
        page.selectedMailboxId.set(null);
        type(page, 'invoice');
        await vi.advanceTimersByTimeAsync(100);
        page.selectMailbox('mb1');
        await vi.advanceTimersByTimeAsync(1000);

        expect(serverAsked).toEqual([{ mailboxId: 'mb1', q: 'invoice' }]);
        page.clearSearch();
    });

    it('the other mailboxes are searched only on the press, one after another', async () => {
        vi.useFakeTimers();
        const page = build();
        type(page, 'report');
        await vi.advanceTimersByTimeAsync(600);
        serverReplies.get('mb1')?.next({ q: 'report', state: 'supported', hits: [], next: null, capped: false });
        await vi.advanceTimersByTimeAsync(5000);
        expect(serverAsked.map(a => a.mailboxId), 'the open mailbox only, until pressed').toEqual(['mb1']);

        page.searchOtherMailboxes();
        expect(serverAsked.map(a => a.mailboxId), 'the first other mailbox').toEqual(['mb1', 'mb2']);
        expect(page.otherServerSearches.sections().map(s => s.title)).toEqual(['Home', 'Old']);

        serverReplies.get('mb2')?.next({ q: 'report', state: 'supported', hits: [], next: null, capped: false });
        expect(serverAsked.map(a => a.mailboxId), 'the next once the first answered').toEqual(['mb1', 'mb2', 'mb3']);
        expect(serverAsked.every(a => a.q === 'report')).toBe(true);

        type(page, 'other');
        await vi.advanceTimersByTimeAsync(600);
        expect(page.otherServerSearches.sections(), 'a new query drops them until pressed again').toEqual([]);
        page.clearSearch();
    });
});
