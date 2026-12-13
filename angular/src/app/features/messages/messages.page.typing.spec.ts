import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { NEVER, of, Subject } from 'rxjs';
import { AppConfigState, AuthState, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import { EDITOR_MANIFEST_PROVIDER, provideCoolmsEditor } from '@coolms/editor-angular';
import { ContextMenuService, DateTimeFormatService, ToastService } from '@coolms/ui-angular';

import { RtcCallService } from '../rtc/rtc-call.service';
import { ChatPresenceLiveService } from './chat-presence-live.service';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesService } from './messages.service';
import type { ChatConversationDto, ChatMessageDto } from './messages.types';
import type { ChatRoomNudge } from './messages-live-events.service';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const group = (id: string, people: Array<[string, string | null]>): ChatConversationDto => ({
    id, kind: 'group', title: 'Team ' + id, status: 'open', lastSeq: 3, updatedAt: '2026-11-20T10:00:00+00:00',
    lastMessageAt: null, lastMessagePreview: null, viewerUnread: 0,
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, ...people.map(([u, name]) => person(u, name as string))],
}) as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [
    group('g1', [['anna', 'Anna'], ['boris', 'Boris'], ['clara', 'Clara'], ['nameless', null]]),
];
const node = (path: string, sortOrder: number, meta: Record<string, unknown>): NaviGraphNode => ({
    id: 'n' + path, path, title: String(meta['label'] ?? ''), parentId: null, sortOrder, isActive: true, isVisible: true, children: [], meta,
}) as unknown as NaviGraphNode;
/** navi.toolbar.chat.list as the server serves it. */
const TREE: NaviGraphNode[] = [
    node('/title', 10, { label: 'Chat', action: 'title' }),
    node('/new-conversation', 20, { icon: 'pencil-square', label: 'New chat', action: 'new-conversation', position: 'header', primary: true }),
    node('/filter-all', 30, { label: 'All', action: 'filter', value: 'all', default: true }),
    node('/filter-direct', 40, { label: 'Direct', action: 'filter', value: 'direct' }),
    node('/filter-groups', 50, { label: 'Groups', action: 'filter', value: 'group' }),
    node('/filter-unread', 60, { label: 'Unread', action: 'filter', value: 'unread', showWhen: { field: '_anyUnread', op: 'eq', value: true } }),
];

/** The `eq` conditions the tree uses, as the graph service reads them. */
const holds = (when: unknown, ctx: Record<string, unknown>): boolean => {
    if (when === undefined || when === null) return true;
    const w = when as { field: string; value: unknown };
    return ctx[w.field] === w.value;
};

/** The open room's nudges, and what a catch-up reads. */
let room = new Subject<ChatRoomNudge>();
let arrived: ChatMessageDto[] = [];
const typingOf = (participantId: string): ChatRoomNudge => ({ type: 'typing', conversationId: 'g1', participantId });
const wrote = (participantId: string, seq: number): ChatMessageDto => ({
    id: 'm-' + seq, conversationId: 'g1', seq, type: 'text', body: '<p>Hi</p>', bodyFormat: 'html',
    senderParticipantId: participantId, clientId: null, createdAt: '2026-11-20T10:00:00+00:00',
}) as unknown as ChatMessageDto;

/**
 * Who is typing, as the shared typing core decides it: one name, two names, or several people, Someone for a person
 * shown without a name; five seconds after a person was last heard, or until their message arrives; never oneself.
 */
describe('MessagesPageComponent -- who is typing', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const line = (): string | null => el().querySelector('[data-test="chat-typing"]')?.textContent?.trim() ?? null;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
        room = new Subject<ChatRoomNudge>();
        arrived = [];
        TestBed.configureTestingModule({
            imports: [MessagesPageComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: MessagesService,
                    useValue: new Proxy({
                        listConversations: () => of(ROWS),
                        listMessages: () => of(arrived),
                        listChannels: () => of([]),
                        fetchOnline: () => of({}),
                        postMessage: () => NEVER,
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => room, watchUser: () => NEVER, isConnected: signal(false) } },
                { provide: ChatPresenceLiveService, useValue: { live: signal(true), online: signal(new Set<string>()) } },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' }
                            : sel === AppConfigState.manifest ? { navi: { graphBySlug: '/api/v1/navi/trees/{slug}/graph' } } : null),
                    },
                },
                {
                    provide: NaviGraphService,
                    useValue: {
                        loadTree: () => of(TREE),
                        isVisible: (n: NaviGraphNode, ctx: Record<string, unknown>) => holds(n.meta['showWhen'], ctx),
                        matchesShowWhen: (when: unknown, ctx: Record<string, unknown>) => holds(when, ctx),
                    },
                },
                { provide: ContextMenuService, useValue: { openFrom: vi.fn(), menu: () => null, close: (): void => {} } },
                { provide: ToastService, useValue: { error: (): void => {} } },
                ...new ChatAddressFake().providers,
                { provide: DateTimeFormatService, useValue: new Proxy({}, { get: () => () => '' }) },
                provideCoolmsEditor(),
                { provide: EDITOR_MANIFEST_PROVIDER, useValue: { getProfile: () => ({ contributors: [], allowedWidgets: [] }) } },
                { provide: RtcCallService, useValue: { activeCall: signal(null), place: (): void => {}, downloadRecording: (): void => {} } },
            ],
        });
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
        fixture.componentInstance.select('g1');
        fixture.detectChanges();
    });
    afterEach(() => {
        el().remove();
        fixture.destroy();
        vi.useRealTimers();
    });
    function hear(...nudges: ChatRoomNudge[]): void {
        nudges.forEach(n => room.next(n));
        fixture.detectChanges();
    }

    it('names one, two, says several for three or more, and never shows oneself', () => {
        hear(typingOf('p-u1'));
        expect(line(), 'one\'s own typing is not shown').toBeNull();
        hear(typingOf('p-anna'));
        expect(line()).toBe('Anna is typing');
        hear(typingOf('p-boris'));
        expect(line()).toBe('Anna and Boris are typing');
        hear(typingOf('p-clara'));
        expect(line()).toBe('Several people are typing');
    });

    it('says Someone for a person shown without a name', () => {
        hear(typingOf('p-nameless'));
        expect(line()).toBe('Someone is typing');
    });

    it('lets a person go five seconds after they were last heard', () => {
        hear(typingOf('p-anna'));
        vi.advanceTimersByTime(4000);
        hear(typingOf('p-boris'));
        expect(line()).toBe('Anna and Boris are typing');
        vi.advanceTimersByTime(1000);
        fixture.detectChanges();
        expect(line(), 'Anna lapsed').toBe('Boris is typing');
        vi.advanceTimersByTime(4000);
        fixture.detectChanges();
        expect(line(), 'Boris lapsed').toBeNull();
    });

    it('lets a person go when their message arrives', () => {
        hear(typingOf('p-anna'), typingOf('p-boris'));
        arrived = [wrote('p-anna', 4)];
        hear({ type: 'message.posted', conversationId: 'g1', messageId: 'm-4', seq: 4 } as ChatRoomNudge);
        vi.advanceTimersByTime(300);
        fixture.detectChanges();
        expect(line()).toBe('Boris is typing');
    });
});
