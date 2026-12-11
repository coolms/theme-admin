import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';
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

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const conversation = (id: string, kind: string, title: string | null, updatedAt: string, viewerUnread = 0): ChatConversationDto => ({
    id, kind, title, status: 'open', lastSeq: 3, updatedAt, lastMessageAt: null, lastMessagePreview: null, viewerUnread,
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, person('u-' + id, 'Person ' + id)],
}) as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [
    conversation('d1', 'direct', null, '2026-11-20T10:00:00+00:00', 2),
    // Its last item is a call I placed, missed by the other side: the row says the call, not "You: ...".
    { ...conversation('g1', 'group', 'Design team', '2026-11-20T09:00:00+00:00'), lastMessageAt: '2026-11-20T09:00:00+00:00',
        lastMessagePreview: '📞 Missed call', lastMessageMine: true,
        lastMessageNotice: { type: 'call', state: 'missed', video: false, durationSeconds: null, callerId: 'u1' } } as unknown as ChatConversationDto,
    conversation('d2', 'direct', null, '2026-11-20T08:00:00+00:00'),
    conversation('n1', 'self_notes', null, '2026-11-20T07:00:00+00:00'),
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

const message = (id: string, body: string, bodyFormat: string): ChatMessageDto => ({
    id, conversationId: 'd1', seq: 1, type: 'text', body, bodyFormat, senderParticipantId: 'p-u-d1', clientId: null, createdAt: '2026-11-20T10:00:00+00:00',
}) as unknown as ChatMessageDto;

/** A call event draws from its notice: its own icon, red only when the call went wrong; without one, the server's text. */
describe('MessagesPageComponent -- a call line', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

    beforeEach(() => {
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
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => NEVER, watchUser: () => NEVER, isConnected: signal(false) } },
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
    });
    afterEach(() => {
        (fixture?.nativeElement as HTMLElement | undefined)?.remove();
        fixture?.destroy();
    });

    function show(...messages: ChatMessageDto[]): void {
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
        fixture.componentInstance.selectedId.set('d1');
        fixture.componentInstance.messages.set(messages);
        fixture.detectChanges();
    }
    const event = (id: string, body: string, notice: unknown): ChatMessageDto =>
        ({ ...message(id, body, 'plain'), type: 'system', senderParticipantId: null, notice }) as unknown as ChatMessageDto;
    const line = (): Array<[string, boolean]> => Array.from(el().querySelectorAll<HTMLElement>('.msg__sys > span'))
        .map(s => [s.textContent!.trim(), s.querySelector('.msg__call-icon--wrong') !== null]);

    it('draws an ended call neutral and a missed one red, in the decided words, and keeps the server text without a notice', () => {
        show(
            event('e1', 'fallback one', { type: 'call', state: 'ended', video: false, durationSeconds: 185, callerId: 'u1' }),
            event('e2', 'fallback two', { type: 'call', state: 'missed', video: true, durationSeconds: null, callerId: 'u1' }),
            event('e3', '📞 Call cancelled', null),
            event('e4', 'kept as written', { type: 'call', state: 'ringing' }),
        );
        expect(line()).toEqual([
            ['Call ended · 3 min 5 s', false],
            ['Missed video call', true],
            ['📞 Call cancelled', false],
            ['kept as written', false],
        ]);
        expect(el().querySelectorAll('.msg__sys .bi-camera-video').length).toBe(1);
    });

    it('a conversation whose last item is a call: its row says the call in the same words and icon, with no "You:"', () => {
        show();
        const row = Array.from(el().querySelectorAll<HTMLElement>('.msg__row-preview')).find(p => p.querySelector('.msg__call-icon') !== null);
        expect(row?.textContent?.trim()).toBe('Missed call');
        expect(row?.querySelector('.bi-telephone.msg__call-icon--wrong')).not.toBeNull();
    });
});
