import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { NEVER, type Observable, of, throwError } from 'rxjs';
import { AppConfigState, AuthState, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import { EDITOR_MANIFEST_PROVIDER, provideCoolmsEditor } from '@coolms/editor-angular';
import { ContextMenuService, DateTimeFormatService, ToastService, type ContextMenuItem } from '@coolms/ui-angular';

import { RtcCallService } from '../rtc/rtc-call.service';
import { ChatPresenceLiveService } from './chat-presence-live.service';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesService } from './messages.service';
import type { ChatConversationDto, ChatMessageDto, ChatMessageQuoteDto } from './messages.types';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const conversation = (id: string, updatedAt: string): ChatConversationDto => ({
    id, kind: 'group', title: 'Group ' + id, status: 'open', lastSeq: 3, updatedAt, lastMessageAt: null, lastMessagePreview: null,
    viewerUnread: 0, viewerState: 'active',
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, person('u2', 'Anna Berg')],
}) as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [conversation('g1', '2026-11-20T10:00:00+00:00'), conversation('g2', '2026-11-20T08:00:00+00:00')];

const message = (id: string, seq: number, body: string, quote: ChatMessageQuoteDto | null = null): ChatMessageDto => ({
    id, conversationId: 'g1', seq, type: 'text', body, bodyFormat: 'plain', senderParticipantId: 'p-u2', clientId: null,
    createdAt: '2026-11-20T09:0' + seq + ':00+00:00', quote,
}) as unknown as ChatMessageDto;
const FEED: ChatMessageDto[] = [
    message('m1', 1, 'Let us meet at ten, by the river.'),
    message('m2', 2, 'Bring the plans for the bridge.'),
];

/** What the page posted, as postMessage's arguments: the quote is the eighth. */
const posted: unknown[][] = [];
let postReply: () => Observable<ChatMessageDto> = () => NEVER;
let feed: ChatMessageDto[] = FEED;
/** The last menu the page opened, and the pick to answer it with. */
let menuItems: ContextMenuItem[] = [];
let menuPick: ((id: string) => void) | null = null;

/**
 * Quoting in the admin chat: Quote first in More on a message's bar; words selected inside one message offered for a
 * quote; the quote waiting above the input with its conversation's draft and sent with the message; and a message's
 * quote drawn above its text: the words, marked when the original changed, or "Message deleted", a press going to the
 * original.
 */
describe('MessagesPageComponent -- quotes', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const page = (): MessagesPageComponent => fixture.componentInstance;

    beforeEach(() => {
        posted.length = 0;
        postReply = () => NEVER;
        feed = FEED;
        menuItems = [];
        menuPick = null;
        TestBed.configureTestingModule({
            imports: [MessagesPageComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: MessagesService,
                    useValue: new Proxy({
                        listConversations: () => of(ROWS),
                        listChannels: () => of([]),
                        fetchOnline: () => of({}),
                        listLatest: (id: string) => of(id === 'g1' ? feed : []),
                        postMessage: (...args: unknown[]) => { posted.push(args); return postReply(); },
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => NEVER, watchUser: () => NEVER, isConnected: signal(false) } },
                { provide: ChatPresenceLiveService, useValue: { live: signal(true), online: signal(new Set<string>()) } },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' }
                            : sel === AppConfigState.manifest ? { apiBase: '/api/v1', navi: { graphBySlug: '/api/v1/navi/trees/{slug}/graph' } } : null),
                    },
                },
                { provide: NaviGraphService, useValue: { loadTree: () => of([] as NaviGraphNode[]), isVisible: () => true, matchesShowWhen: () => true } },
                {
                    provide: ContextMenuService,
                    useValue: {
                        open: (_e: unknown, items: ContextMenuItem[], pick: (id: string) => void) => { menuItems = items; menuPick = pick; },
                        openFrom: vi.fn(), menu: () => null, close: (): void => {},
                    },
                },
                { provide: ToastService, useValue: { error: (): void => {} } },
                ...new ChatAddressFake().providers,
                { provide: DateTimeFormatService, useValue: new Proxy({}, { get: () => () => '' }) },
                provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [], allowedWidgets: [] }) } },
                { provide: RtcCallService, useValue: { activeCall: signal(null), place: (): void => {}, downloadRecording: (): void => {} } },
            ],
        });
    });
    afterEach(() => {
        document.getSelection()?.removeAllRanges();
        (fixture?.nativeElement as HTMLElement | undefined)?.remove();
        fixture?.destroy();
    });

    function open(): void {
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
    }
    function go(id: string): void {
        page().select(id);
        fixture.detectChanges();
    }
    const line = (id: string): HTMLElement => el().querySelector<HTMLElement>(`[data-mid="${id}"]`)!;
    /** Selects words inside a drawn message's text. */
    function select(id: string, words: string, toId = id, toWords = words): void {
        const textOf = (mid: string): Text => {
            const body = line(mid).querySelector('.msg__body')!;
            return document.createTreeWalker(body, NodeFilter.SHOW_TEXT).nextNode() as Text;
        };
        const from = textOf(id);
        const to = textOf(toId);
        const range = document.createRange();
        range.setStart(from, from.data.indexOf(words));
        range.setEnd(to, to.data.indexOf(toWords) + toWords.length);
        const selection = document.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        page().readSelection();
        fixture.detectChanges();
    }
    // postMessage(conversationId, body, clientId, format, attachments, threadRootId, mentions, files, quote)
    const sentQuote = (n = 0): unknown => posted[n][8];

    it('offers Quote first in More on a message\'s bar, and the quote waits above the input', () => {
        open();
        go('g1');
        line('m1').querySelector<HTMLButtonElement>('[data-bar="more"]')!.click();
        expect(menuItems.map(i => i.label)).toEqual(['Quote']);
        menuPick!('quote');
        fixture.detectChanges();
        const quoting = el().querySelector<HTMLElement>('[data-test="chat-quoting"]');
        expect(quoting?.textContent).toContain('Quoting Anna Berg');
        expect(quoting?.textContent).toContain('Let us meet at ten, by the river.');
        el().querySelector<HTMLButtonElement>('[data-test="chat-quoting-x"]')!.click();
        fixture.detectChanges();
        expect(el().querySelector('[data-test="chat-quoting"]'), 'gone once stopped').toBeNull();
    });

    it('says "Quoting yourself" for the person\'s own message', () => {
        open();
        go('g1');
        page().quoteMessage({ ...FEED[0], id: 'm7', senderParticipantId: 'p-u1' } as ChatMessageDto, null);
        fixture.detectChanges();
        expect(el().querySelector('[data-test="chat-quoting"]')?.textContent).toContain('Quoting yourself');
    });

    it('sends the quote with the message, and the input is clear again', () => {
        postReply = () => of(message('m9', 9, 'Yes', { messageId: 'm1', excerpt: 'Let us meet at ten, by the river.', state: 'ok', text: null }));
        open();
        go('g1');
        page().quoteMessage(FEED[0], null);
        page().onComposerInput('<p>Yes</p>');
        page().doSend();
        fixture.detectChanges();
        expect(sentQuote()).toEqual({ messageId: 'm1', text: null });
        expect(page().quoting()).toBeNull();
    });

    it('offers words selected inside one message for a quote, and none for a selection across two', () => {
        open();
        go('g1');
        select('m1', 'meet at ten');
        expect(page().selectedQuote()?.text).toBe('meet at ten');
        page().quoteSelection();
        fixture.detectChanges();
        expect(page().quoting()?.text).toBe('meet at ten');
        expect(el().querySelector('[data-test="chat-quoting"]')?.textContent).toContain('meet at ten');

        select('m1', 'river.', 'm2', 'Bring');
        expect(page().selectedQuote(), 'a selection across two messages').toBeNull();
    });

    it('sends the selected words as the quote\'s text', () => {
        open();
        go('g1');
        select('m2', 'plans for the bridge');
        page().quoteSelection();
        page().onComposerInput('<p>On it</p>');
        page().doSend();
        expect(sentQuote()).toEqual({ messageId: 'm2', text: 'plans for the bridge' });
    });

    it('draws a message\'s quote above its text: the words, marked when the original changed, or that it was deleted', () => {
        feed = [
            ...FEED,
            message('m3', 3, 'Agreed', { messageId: 'm1', senderParticipantId: 'p-u2', excerpt: 'Let us meet at ten', state: 'ok', text: 'at ten' }),
            message('m4', 4, 'Noted', { messageId: 'm1', senderParticipantId: 'p-u2', excerpt: 'Let us meet at eleven', state: 'edited', text: 'at ten' }),
            message('m5', 5, 'Hm', { messageId: 'mx', senderParticipantId: 'p-u2', excerpt: null, state: 'deleted', deleted: true, text: null }),
            message('m6', 6, 'Sure', { messageId: 'm2', senderParticipantId: 'p-u2', excerpt: 'Bring the plans', deleted: false }),
        ];
        open();
        go('g1');
        const quote = (id: string): HTMLButtonElement => line(id).querySelector<HTMLButtonElement>('[data-test="msg-quote"]')!;
        expect(quote('m3').textContent).toContain('Anna Berg');
        expect(quote('m3').textContent).toContain('at ten');
        expect(quote('m3').querySelector('[data-test="msg-quote-edited"]')).toBeNull();
        expect(quote('m4').querySelector('[data-test="msg-quote-edited"]')?.textContent).toContain('edited');
        expect(quote('m5').textContent).toContain('Message deleted');
        expect(quote('m5').disabled, 'a deleted original is nowhere to go').toBe(true);
        expect(quote('m6').textContent, 'an older answer, the whole message').toContain('Bring the plans');
    });

    it('goes to the original when its quote is pressed', () => {
        feed = [...FEED, message('m3', 3, 'Agreed', { messageId: 'm1', senderParticipantId: 'p-u2', excerpt: 'Let us meet', state: 'ok', text: 'at ten' })];
        open();
        go('g1');
        const scroll = vi.spyOn(page(), 'scrollToMessage');
        line('m3').querySelector<HTMLButtonElement>('[data-test="msg-quote"]')!.click();
        expect(scroll).toHaveBeenCalledWith('m1');
    });

    it('says a send was refused when the quoted words left the original, offers no Retry, and Dismiss keeps the text without the quote', () => {
        postReply = () => throwError(() => new HttpErrorResponse({
            status: 422, error: { type: '/errors/chat/quote-not-in-message', title: 'Unprocessable Content', status: 422 },
        }));
        open();
        go('g1');
        page().quoteMessage(FEED[0], 'at ten');
        page().onComposerInput('<p>See you then</p>');
        page().doSend();
        fixture.detectChanges();
        const failed = el().querySelector<HTMLElement>('[data-test="chat-send-failed"]');
        expect(failed?.textContent).toContain('Not sent. The quoted words are no longer in that message.');
        expect(el().querySelector('[data-test="chat-send-retry"]')).toBeNull();
        el().querySelector<HTMLButtonElement>('[data-test="chat-send-dismiss"]')!.click();
        fixture.detectChanges();
        expect(page().composerHtml()).toBe('<p>See you then</p>');
        expect(page().quoting()).toBeNull();
    });

    it('keeps the quote with its conversation\'s draft', () => {
        open();
        go('g1');
        page().quoteMessage(FEED[0], 'at ten');
        go('g2');
        expect(page().quoting(), 'another conversation opens without it').toBeNull();
        go('g1');
        expect(page().quoting()?.text).toBe('at ten');
    });
});
