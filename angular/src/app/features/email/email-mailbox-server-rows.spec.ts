import { vi } from 'vitest';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, type Observable, Subject, of } from 'rxjs';
import { AuthState, ErrorHandlerService, NaviGraphService } from '@coolms/core-angular';
import {
    ConfirmDialogService,
    ContextMenuService,
    DateTimeFormatService,
    ToastService,
} from '@coolms/ui-angular';
import { ContactsService } from '../contacts/contacts.service';
import { CrumbNamesService } from '../../shell/crumb-names.service';
import { EmailLiveEventsService } from './email-live-events.service';
import { EmailMailboxPageComponent } from './email-mailbox.page';
import { EmailService, listOrderOf } from './email.service';
import {
    type EmailFolderTreeNodeDto, type EmailMailboxDto, type EmailMessageDetailDto, type EmailMessageDto, type EmailMessageList,
    type ServerMessageOpenedDto,
    type ServerSearchHitDto,
} from './email.types';
import { MAIL_PREFERENCE_DEFAULTS, MailPreferencesService } from './mail-preferences.service';
import { type MailMessagesChangedEvent, readMessagesChanged } from './mail-messages-changed';
import { MailboxSettingsModal } from './mailbox-settings-modal.service';
import { folderListedFromServer, listedFromServer } from './mail-server-rows';

const FOLDER = 'NPM';

/** A row the folder stores: an id, fromServer false. */
const stored = (id: string, subject: string, extra: Partial<EmailMessageDto> = {}): EmailMessageDto => ({
    id, mailboxId: 'mb1', folder: FOLDER, subject, fromAddress: 'a@example.test', seen: true, flagged: false,
    fromServer: false, ref: null, ...extra,
});

/** A row only the mail server lists: fromServer, a ref, and no id key at all -- as the server answers it. */
const server = (ref: string, subject: string, extra: Record<string, unknown> = {}): EmailMessageDto => ({
    mailboxId: 'mb1', folder: FOLDER, uid: 7, subject, fromAddress: 'b@example.test', seen: false, flagged: false,
    fromServer: true, ref, ...extra,
}) as unknown as EmailMessageDto;

/** One answer of the list, with the headers it came with. */
const page = (rows: EmailMessageDto[], next: string | null = null, serverPages: string | null = null): EmailMessageList =>
    Object.assign([...rows], { next, serverPages });

const problem = (status: number, reason: string, retryAfter?: string): HttpErrorResponse => new HttpErrorResponse({
    status,
    error: { type: `/errors/email/server-search/${reason}` },
    headers: retryAfter === undefined ? new HttpHeaders() : new HttpHeaders({ 'Retry-After': retryAfter }),
});

/** The mixed first page, in the server's order: newest first, stored and server rows as they came. */
const MIXED = [
    server('r-9', 'Package published'),
    stored('m-8', 'Weekly digest'),
    server('r-7', 'Security advisory'),
    stored('m-6', 'Token created'),
];

/**
 * A folder the platform has not fully synced is listed from the mail server: rows only the server lists (fromServer,
 * a ref, no id) sit beside the stored ones in the server's order, keyed by their ref; they offer Open only; the list
 * pages by the X-Next-Cursor header; a stale cursor starts again, an unreachable server or a rate limit is said at the
 * list's end; a realtime change reads the first page only; and no Older section is offered, in any folder.
 */
describe('EmailMailboxPageComponent -- server rows in a folder not fully synced', () => {
    let fixture: ComponentFixture<EmailMailboxPageComponent>;
    let asked: Array<{ folder: string; page: number; cursor: string | null }>;
    let answers: Array<Subject<EmailMessageList>>;
    let opens: Array<{ ref: string; reply: Subject<ServerMessageOpenedDto> }>;
    let detailsAsked: string[];
    let seenAsked: Array<{ id: string; seen: boolean }>;
    let menus: number;
    let olderAsked: number;
    let live: Subject<unknown>;

    beforeEach(() => {
        asked = [];
        answers = [];
        opens = [];
        detailsAsked = [];
        seenAsked = [];
        menus = 0;
        olderAsked = 0;
        live = new Subject<unknown>();
        TestBed.configureTestingModule({
            imports: [EmailMailboxPageComponent],
            providers: [
                {
                    provide: EmailService,
                    useValue: {
                        listMailboxes: () => of([{ id: 'mb1', label: 'Work' } as EmailMailboxDto]),
                        // The opened message's quick reply asks for its reply prefill; not answered here.
                        composePrefill: () => NEVER,
                        draftsAnswering: () => NEVER,
                        listFolders: () => of([]),
                        folderTree: () => of({ folders: [], canCreateTop: false, held: false }),
                        listMessages: (_id: string, folder: string, n: number, cursor: string | null = null): Observable<EmailMessageList> => {
                            asked.push({ folder, page: n, cursor });
                            const answer = new Subject<EmailMessageList>();
                            answers.push(answer);
                            return answer;
                        },
                        openServerMessage: (_id: string, hit: ServerSearchHitDto): Observable<ServerMessageOpenedDto> => {
                            const reply = new Subject<ServerMessageOpenedDto>();
                            opens.push({ ref: hit.ref, reply });
                            return reply;
                        },
                        olderMessages: () => {
                            olderAsked++;
                            return NEVER;
                        },
                        getMessage: (id: string): Observable<EmailMessageDetailDto> => {
                            detailsAsked.push(id);
                            return of({ ...stored(id, 'Security advisory'), seen: false } as EmailMessageDetailDto);
                        },
                        listThread: () => of([]),
                        markSeen: (id: string, seen: boolean) => {
                            seenAsked.push({ id, seen });
                            return of({ ids: [id] });
                        },
                        listInboundWorkflowOptions: () => of([]),
                        listOAuthProviders: () => of([]),
                    },
                },
                { provide: MailPreferencesService, useValue: { readOrDefaults: () => of(MAIL_PREFERENCE_DEFAULTS), current: () => MAIL_PREFERENCE_DEFAULTS } },
                { provide: ToastService, useValue: { error: (): void => {}, success: (): void => {}, info: (): void => {} } },
                { provide: Router, useValue: { events: NEVER, navigate: () => Promise.resolve(true) } },
                {
                    provide: ActivatedRoute,
                    useValue: { queryParamMap: NEVER, snapshot: { paramMap: convertToParamMap({}), queryParamMap: convertToParamMap({}) } },
                },
                { provide: Store, useValue: { selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' } : null) } },
                { provide: NaviGraphService, useValue: { loadTree: () => of([]), isVisible: () => true, matchesShowWhen: () => false } },
                { provide: ConfirmDialogService, useValue: {} },
                { provide: ContactsService, useValue: {} },
                { provide: DateTimeFormatService, useValue: { row: () => '', auto: () => '', date: () => '', time: () => '', dateTime: () => '' } },
                { provide: ErrorHandlerService, useValue: {} },
                { provide: EmailLiveEventsService, useValue: { watch: () => live } },
                { provide: ContextMenuService, useValue: { openFromNodes: () => { menus++; } } },
                { provide: CrumbNamesService, useValue: { setTail: (): void => {} } },
            ],
        });
        TestBed.overrideComponent(EmailMailboxPageComponent, {
            set: { providers: [{ provide: MailboxSettingsModal, useValue: { attach: (): void => {} } }] },
        });
        fixture = TestBed.createComponent(EmailMailboxPageComponent);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        // The list's region a little shorter than four rows: real layout, and a first page that does not read on.
        const region = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-test="list-scroll"]')!;
        region.style.height = '100px';
        region.style.flex = 'none';
        fixture.componentInstance.selectFolder(FOLDER);
        fixture.detectChanges();
    });
    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    const pageOf = (): EmailMailboxPageComponent => fixture.componentInstance;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const rows = (): HTMLElement[] => Array.from(el().querySelectorAll<HTMLElement>('[data-test="list-scroll"] .mbx__row'));
    const subjects = (): string[] => rows().map(r => r.querySelector('.mbx__row-subject')?.textContent?.trim() ?? '');
    const rowOf = (subject: string): HTMLElement => rows().find(r => r.querySelector('.mbx__row-subject')?.textContent?.trim() === subject)!;
    const last = (): Subject<EmailMessageList> => answers[answers.length - 1];
    /** Lets the virtual viewport draw the rows: its own steps run after a microtask and a render. */
    const draw = async (): Promise<void> => {
        for (let i = 0; i < 3; i++) {
            fixture.detectChanges();
            await vi.advanceTimersByTimeAsync(20);
        }
        fixture.detectChanges();
    };
    const answer = async (list: EmailMessageList): Promise<void> => {
        last().next(list);
        await draw();
    };
    const click = async (target: HTMLElement, init: MouseEventInit = {}): Promise<void> => {
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
        await draw();
    };
    const endLine = (): HTMLElement | null => el().querySelector<HTMLElement>('[data-test="list-end"]');
    const scrollToEnd = async (): Promise<void> => {
        const region = el().querySelector<HTMLElement>('[data-test="list-scroll"]')!;
        region.scrollTop = region.scrollHeight;
        region.dispatchEvent(new Event('scroll'));
        await draw();
    };

    it('a folder kept in the mail server\'s order says so; one in date order, or one that does not say, says nothing', async () => {
        vi.useFakeTimers();
        const note = (): string | null => el().querySelector('[data-test="list-order-server"]')?.textContent?.trim() ?? null;
        await answer(Object.assign(page(MIXED, 'c-2'), { order: 'server' as const }));
        expect(note()).toBe('This folder holds too many messages to sort them by date, so they are not in date order.');

        // A later page says nothing of its own: the first page's word stands.
        await scrollToEnd();
        await answer(page([stored('m-1', 'Oldest')]));
        expect(note()).not.toBeNull();

        pageOf().selectFolder(FOLDER);
        await draw();
        await answer(Object.assign(page(MIXED), { order: 'date' as const }));
        expect(note()).toBeNull();

        pageOf().selectFolder(FOLDER);
        await draw();
        await answer(page(MIXED));
        expect(note(), 'an older server that does not say').toBeNull();
    });

    it('reads the list order from its header: date or server, anything else as not said', () => {
        expect(listOrderOf('server')).toBe('server');
        expect(listOrderOf(' date ')).toBe('date');
        expect(listOrderOf('uid')).toBeNull();
        expect(listOrderOf(null)).toBeNull();
    });

    it('shows a mixed page as the server ordered it, a server row keyed by its ref with no id key', async () => {
        vi.useFakeTimers();
        expect(asked.at(-1)).toEqual({ folder: FOLDER, page: 1, cursor: null });
        await answer(page(MIXED, 'c-2'));

        expect(subjects(), 'the server\'s order, never sorted').toEqual(
            ['Package published', 'Weekly digest', 'Security advisory', 'Token created']);
        const serverRows = pageOf().messages().filter(m => m.fromServer === true);
        expect(serverRows.length).toBe(2);
        expect(serverRows.every(m => !('id' in m)), 'no id key on a server row').toBe(true);
        expect(pageOf().messages().map(m => pageOf().rowKeyOf(m)))
            .toEqual(['ref:r-9', 'id:m-8', 'ref:r-7', 'id:m-6']);
        expect(rowOf('Package published').getAttribute('data-ref')).toBe('r-9');
        expect(rowOf('Weekly digest').getAttribute('data-ref')).toBeNull();
    });

    it('a server row has no checkbox and no star, and no row menu, bar or select-all reaches it', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));

        expect(rowOf('Package published').querySelector('input[type="checkbox"]'), 'no checkbox').toBeNull();
        expect(rowOf('Package published').querySelector('button.mbx__row-star'), 'no star').toBeNull();
        expect(rowOf('Weekly digest').querySelector('input[type="checkbox"]'), 'a stored row has one').not.toBeNull();

        rowOf('Package published').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        expect(menus, 'the row menu leaves a server row out').toBe(0);
        rowOf('Weekly digest').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        expect(menus, 'a stored row has its menu').toBe(1);

        await click(rowOf('Package published').querySelector<HTMLElement>('.mbx__row-main')!, { ctrlKey: true });
        expect(pageOf().selectedIds().size, 'Ctrl on a server row checks nothing').toBe(0);

        pageOf().selectAllLoaded();
        await draw();
        expect([...pageOf().selectedIds()], 'select all checks the stored rows only').toEqual(['m-8', 'm-6']);
        expect(pageOf().selectedCount()).toBe(2);
    });

    it('a row with no sender says the server\'s sender text, stored and server rows alike', async () => {
        vi.useFakeTimers();
        await answer(page([
            server('r-7', 'No sender on the server', { fromName: null, fromAddress: null, senderText: '(no sender)' }),
            stored('m-6', 'No sender here', { fromName: null, fromAddress: undefined, senderText: '(no sender)' }),
        ]));
        await draw();

        for (const subject of ['No sender on the server', 'No sender here']) {
            expect(rowOf(subject).querySelector('.mbx__row-from')?.textContent?.trim(), subject).toBe('(no sender)');
        }
    });

    it('a server row keeps the checkbox\'s and the star\'s room empty: its sender, subject and date line up with a stored row\'s', async () => {
        vi.useFakeTimers();
        await answer(page([
            server('r-9', 'Package published', { sentAt: '2026-11-11T09:00:00+00:00' }),
            stored('m-8', 'Weekly digest', { sentAt: '2026-11-11T08:00:00+00:00' }),
        ]));
        const serverRow = rowOf('Package published');
        const storedRow = rowOf('Weekly digest');
        const box = (row: HTMLElement, selector: string): DOMRect => row.querySelector<HTMLElement>(selector)!.getBoundingClientRect();

        expect(box(storedRow, '.mbx__row-from').width, 'the list is laid out').toBeGreaterThan(0);
        expect(box(serverRow, '.mbx__row-from').left, 'the sender').toBe(box(storedRow, '.mbx__row-from').left);
        expect(box(serverRow, '.mbx__row-subject').left, 'the subject').toBe(box(storedRow, '.mbx__row-subject').left);
        expect(box(serverRow, '.mbx__row-date').right, 'the date').toBe(box(storedRow, '.mbx__row-date').right);

        // The room is empty and hidden from assistive technology, and nothing in it can take focus.
        const room = Array.from(serverRow.querySelectorAll<HTMLElement>('.mbx__row-check, .mbx__row-star'));
        expect(room.length).toBe(2);
        for (const part of room) {
            expect(part.getAttribute('aria-hidden')).toBe('true');
            expect(part.tagName).toBe('SPAN');
            expect(part.querySelector('input, button, a, [tabindex]')).toBeNull();
            expect(part.textContent?.trim()).toBe('');
        }
    });

    it('opening a server row: the opener by its ref, then the stored message by its id, then the usual seen request', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));

        await click(rowOf('Security advisory').querySelector<HTMLElement>('.mbx__row-main')!);
        expect(opens.map(o => o.ref)).toEqual(['r-7']);
        expect(detailsAsked, 'nothing opened before the opener answers').toEqual([]);

        opens[0].reply.next({ id: 'm-7', folder: FOLDER });
        await draw();

        expect(detailsAsked).toEqual(['m-7']);
        expect(seenAsked, 'the host marks it read, as on any open').toEqual([{ id: 'm-7', seen: true }]);
        expect(pageOf().selectedMessage()?.id).toBe('m-7');
        expect(subjects(), 'in its place').toEqual(
            ['Package published', 'Weekly digest', 'Security advisory', 'Token created']);
        const opened = rowOf('Security advisory');
        expect(opened.getAttribute('data-ref')).toBeNull();
        expect(opened.querySelector('input[type="checkbox"]'), 'now an ordinary row').not.toBeNull();
        expect(opened.classList.contains('mbx__row--active')).toBe(true);
        expect(rowOf('Package published').classList.contains('mbx__row--active'), 'a server row is never the open one').toBe(false);
    });

    it('a ref the server no longer has takes the row out, saying it was deleted in the person\'s mailbox', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));

        await click(rowOf('Package published').querySelector<HTMLElement>('.mbx__row-main')!);
        opens[0].reply.error(problem(404, 'gone'));
        await draw();

        expect(subjects()).toEqual(['Weekly digest', 'Security advisory', 'Token created']);
        expect(el().querySelector('[data-test="server-row-gone"]')?.textContent?.trim())
            .toBe('This message was deleted in your mailbox.');
        expect(pageOf().openFailure()?.text).toBe('This message was deleted in your mailbox.');
        expect(detailsAsked).toEqual([]);

        // The mailbox carries its provider: the note names it.
        pageOf().mailboxes.update(list => list.map(m => ({ ...m, oauthProvider: 'google' })));
        await draw();
        expect(el().querySelector('[data-test="server-row-gone"]')?.textContent?.trim())
            .toBe('This message was deleted in your Gmail mailbox.');
    });

    it('reads the next page by the X-Next-Cursor header as the list is scrolled to its end, without a page number', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));

        await scrollToEnd();
        expect(asked.at(-1)).toEqual({ folder: FOLDER, page: 1, cursor: 'c-2' });
        await answer(page([server('r-5', 'Older notice'), stored('m-4', 'Old receipt')]));

        expect(subjects()).toEqual(
            ['Package published', 'Weekly digest', 'Security advisory', 'Token created', 'Older notice', 'Old receipt']);
        expect(pageOf().hasMore(), 'no cursor: the last page').toBe(false);
        const count = asked.length;
        await scrollToEnd();
        expect(asked.length, 'nothing past the last page').toBe(count);
    });

    it('a stale cursor (409) starts the list again from the top, keeping nothing of the old pages', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));
        await scrollToEnd();
        last().error(problem(409, 'stale-cursor'));
        await draw();

        expect(asked.at(-1)).toEqual({ folder: FOLDER, page: 1, cursor: null });
        expect(pageOf().messages(), 'nothing of the old pages is kept').toEqual([]);

        await answer(page([server('r-10', 'Brand new'), stored('m-8', 'Weekly digest')], 'c-3'));
        expect(subjects()).toEqual(['Brand new', 'Weekly digest']);
    });

    it('a server that could not be read keeps the rows shown and says older mail couldn\'t be loaded at the list\'s end, with Retry', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));
        await scrollToEnd();
        await answer(page([], null, 'unavailable'));

        expect(subjects().length, 'the rows shown stay').toBe(4);
        expect(endLine()?.textContent).toContain('Older mail couldn\'t be loaded.');
        const retry = el().querySelector<HTMLElement>('[data-test="list-end-retry"]')!;
        expect(retry.textContent?.trim()).toBe('Retry');

        await click(retry);
        expect(asked.at(-1), 'the same page asked again').toEqual({ folder: FOLDER, page: 1, cursor: 'c-2' });
        await answer(page([stored('m-4', 'Old receipt')]));
        expect(endLine()).toBeNull();
        expect(subjects().at(-1)).toBe('Old receipt');
    });

    it('a rate limit (429) says how long to wait, then offers Retry', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));
        await scrollToEnd();
        last().error(problem(429, 'rate-limited', '3'));
        await draw();

        expect(subjects().length, 'the rows shown stay').toBe(4);
        expect(endLine()?.textContent).toContain('Retry in 3 s');
        expect(el().querySelector('[data-test="list-end-retry"]'), 'not before the wait ends').toBeNull();

        await vi.advanceTimersByTimeAsync(3000);
        fixture.detectChanges();
        const retry = el().querySelector<HTMLElement>('[data-test="list-end-retry"]');
        expect(retry, 'Retry once the wait ends').not.toBeNull();
        await click(retry!);
        expect(asked.at(-1)).toEqual({ folder: FOLDER, page: 1, cursor: 'c-2' });
        vi.clearAllTimers();
        await vi.runAllTimersAsync();
    });

    it('a realtime change reads the first page only, and the rows of later pages stay as they are', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED, 'c-2'));
        await scrollToEnd();
        await answer(page([server('r-5', 'Older notice'), stored('m-4', 'Old receipt')], 'c-3'));
        const count = asked.length;

        // A message moved into the folder from another device: the list is read again once the burst settles.
        live.next(readMessagesChanged({
            type: 'mail.messages.changed', mailboxId: 'mb1', origin: 'action', seq: 5,
            changes: [{ id: 'm-11', threadId: null, folder: 'INBOX', movedTo: FOLDER, seen: true, flagged: false }],
            counts: {}, mailboxUnseen: 0,
        }) as MailMessagesChangedEvent);
        await vi.advanceTimersByTimeAsync(400);
        await draw();

        expect(asked.length, 'one read').toBe(count + 1);
        expect(asked.at(-1), 'the first page only').toEqual({ folder: FOLDER, page: 1, cursor: null });
        await answer(page([stored('m-11', 'Moved in'), ...MIXED.slice(0, 3)], 'c-2b'));

        expect(subjects()).toEqual(
            ['Moved in', 'Package published', 'Weekly digest', 'Security advisory', 'Older notice', 'Old receipt']);
        await scrollToEnd();
        expect(asked.at(-1)?.cursor, 'the later pages\' cursor is kept').toBe('c-3');
        await vi.runAllTimersAsync();
    });

    it('offers no Older on the mail server section for such a folder', async () => {
        vi.useFakeTimers();
        await answer(page(MIXED));

        expect(pageOf().hasMore()).toBe(false);
        expect(el().querySelector('[data-test="load-older"]')).toBeNull();
        expect(olderAsked).toBe(0);
    });

    it('a folder paged by number reads nothing more past its own pages: its cursor carries any older mail', async () => {
        vi.useFakeTimers();
        await answer(page([stored('m-1', 'Hello')]));

        expect(el().querySelector('[data-test="load-older"]')).toBeNull();
        const count = asked.length;
        await scrollToEnd();
        expect(asked.length).toBe(count);
        expect(olderAsked).toBe(0);
        expect(el().querySelector('app-mail-server-search')).toBeNull();
    });

    /**
     * Whether a folder is listed from the mail server is the server's word, as the folder tree and the folder list
     * carry it (`listedFromServer`); the first answer is read only when neither carries the field. Neither kind reads
     * older mail of its own on scrolling past its pages: the cursor carries it.
     */
    describe('whether the folder is listed from the mail server', () => {
        const node = (folder: string, extra: Partial<EmailFolderTreeNodeDto> = {}): EmailFolderTreeNodeDto => ({
            folder, name: folder, selectable: true, total: 0, unseen: 0, children: [], ...extra,
        });

        it('the tree node\'s word, found at any level, before the list entry\'s; null when neither says', () => {
            const tree = [node('Projects', { selectable: false, children: [node(FOLDER, { listedFromServer: true })] })];
            expect(folderListedFromServer(FOLDER, tree, [{ folder: FOLDER, total: 0, unseen: 0, listedFromServer: false }])).toBe(true);
            expect(folderListedFromServer(FOLDER, [node(FOLDER)], [{ folder: FOLDER, total: 0, unseen: 0, listedFromServer: false }])).toBe(false);
            expect(folderListedFromServer(FOLDER, null, [{ folder: FOLDER, total: 0, unseen: 0, listedFromServer: true }])).toBe(true);
            expect(folderListedFromServer(FOLDER, [node(FOLDER)], [{ folder: FOLDER, total: 0, unseen: 0 }])).toBeNull();
            expect(folderListedFromServer(FOLDER, null, [])).toBeNull();
        });

        it('the tree says listed from the server: an answer with no server sign is still paged by cursor, and reads no older mail', async () => {
            vi.useFakeTimers();
            pageOf().folderTree.set([node(FOLDER, { listedFromServer: true })]);
            await answer(page([stored('m-2', 'Weekly digest'), stored('m-1', 'Hello')]));

            expect(pageOf().serverListed()).toBe(true);
            expect(pageOf().hasMore(), 'no cursor: nothing more').toBe(false);
            await scrollToEnd();
            expect(olderAsked).toBe(0);
        });

        it('the tree says it is not: an answer that looks like one is a stored folder, its server rows still server rows', async () => {
            vi.useFakeTimers();
            pageOf().folderTree.set([node(FOLDER, { listedFromServer: false })]);
            await answer(page(MIXED));

            expect(pageOf().serverListed()).toBe(false);
            expect(rowOf('Package published').getAttribute('data-ref')).toBe('r-9');
            expect(rowOf('Package published').querySelector('input[type="checkbox"]')).toBeNull();
            await scrollToEnd();
            expect(olderAsked).toBe(0);
        });

        it('the folder list says it when the tree does not', async () => {
            vi.useFakeTimers();
            pageOf().folderTree.set([node(FOLDER)]);
            pageOf().folders.set([{ folder: FOLDER, total: 0, unseen: 0, listedFromServer: true }]);
            await answer(page([stored('m-1', 'Hello')]));

            expect(pageOf().serverListed()).toBe(true);
        });

        it('neither carries the field: the first answer decides, as before', async () => {
            vi.useFakeTimers();
            pageOf().folderTree.set([node(FOLDER)]);
            pageOf().folders.set([{ folder: FOLDER, total: 0, unseen: 0 }]);
            await answer(page(MIXED, 'c-2'));
            expect(pageOf().serverListed(), 'server rows and a cursor').toBe(true);

            pageOf().selectFolder('INBOX');
            await draw();
            pageOf().selectFolder(FOLDER);
            await draw();
            await answer(page([stored('m-1', 'Hello')]));
            expect(pageOf().serverListed(), 'stored rows only').toBe(false);
            vi.clearAllTimers();
        });

        it('guessed from a server row or the server-pages word only, never from a cursor', () => {
            expect(listedFromServer(page([stored('m-1', 'Hello')], 'c-2')), 'stored rows and a cursor').toBe(false);
            expect(listedFromServer(page([stored('m-1', 'Hello')])), 'stored rows only').toBe(false);
            expect(listedFromServer(page([stored('m-1', 'Hello'), server('r-1', 'Notice')])), 'a server row').toBe(true);
            expect(listedFromServer(page([stored('m-1', 'Hello')], null, 'more')), 'the server-pages word').toBe(true);
        });

        it('neither carries the field: a stored folder whose page carries a cursor is not guessed as listed from the server', async () => {
            vi.useFakeTimers();
            pageOf().folderTree.set([node(FOLDER)]);
            pageOf().folders.set([{ folder: FOLDER, total: 0, unseen: 0 }]);
            await answer(page([stored('m-2', 'Weekly digest'), stored('m-1', 'Hello')], 'c-2'));

            expect(pageOf().serverListed()).toBe(false);
            expect(pageOf().hasMore(), 'the cursor still reads on').toBe(true);
            vi.clearAllTimers();
        });

        it('the tree\'s word still wins over a stored page with a cursor', async () => {
            vi.useFakeTimers();
            pageOf().folderTree.set([node(FOLDER, { listedFromServer: true })]);
            await answer(page([stored('m-1', 'Hello')], 'c-2'));

            expect(pageOf().serverListed()).toBe(true);
            vi.clearAllTimers();
        });
    });
});
