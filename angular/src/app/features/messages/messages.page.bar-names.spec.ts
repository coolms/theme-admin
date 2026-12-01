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
    conversation('g1', 'group', 'Design team', '2026-11-20T09:00:00+00:00'),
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

/**
 * The bar's buttons keep one accessible name whether their label shows or has collapsed in a narrow pane: the name is
 * the button's own, the visible label is hidden from assistive technology, and the tooltip says the same as the name,
 * so nothing is announced twice.
 */
describe('MessagesPageComponent -- the bar\'s names', () => {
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
                { provide: ContextMenuService, useValue: { openFrom: jasmine.createSpy('openFrom'), menu: () => null, close: (): void => {} } },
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
    const NAMES = ['Reply in thread', 'Add reaction', 'Pin message'];
    function bar(paneWidth: number): HTMLButtonElement[] {
        const pane = el().querySelector<HTMLElement>('.msg__scroll')!;
        pane.style.flex = 'none';
        pane.style.width = paneWidth + 'px';
        return Array.from(el().querySelectorAll<HTMLButtonElement>('.msg__line .msg__threadbar button'));
    }
    it('the first visible row under the header has no room above it: its bar drops inside the row; a row lower down keeps it above', () => {
        show(...Array.from({ length: 12 }, (_, i) => message('m' + i, 'Line ' + i, 'plain')));
        const pane = el().querySelector<HTMLElement>('.msg__scroll')!;
        pane.style.flex = 'none';
        pane.style.height = '200px';
        const lines = Array.from(el().querySelectorAll<HTMLElement>('.msg__scroll .msg__line'));
        const top = (e: HTMLElement): number => e.getBoundingClientRect().top - pane.getBoundingClientRect().top;
        // Scroll so a row sits right under the pane's top edge, as the first row under the header does.
        pane.scrollTop += top(lines[4]!) - 2;
        lines[4]!.dispatchEvent(new MouseEvent('mouseenter'));
        expect(lines[4]!.hasAttribute('data-bar-inside')).withContext('the first visible row').toBe(true);
        const bar = lines[4]!.querySelector<HTMLElement>('.msg__threadbar')!;
        expect(getComputedStyle(bar).transform).withContext('inside the row, not lifted above it').toBe('none');
        const lower = lines.find((l) => top(l) > 80)!;
        lower.dispatchEvent(new MouseEvent('mouseenter'));
        expect(lower.hasAttribute('data-bar-inside')).withContext('a row lower down').toBe(false);
    });

    for (const [state, width, collapsed] of [['labels shown', 900, false], ['labels collapsed', 300, true]] as const) {
        it(`each button keeps its name and tooltip: ${state}`, () => {
            show(message('m1', 'Hello', 'plain'));
            const buttons = bar(width);
            expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual(NAMES);
            expect(buttons.map(b => b.title)).withContext('the tooltip says the name').toEqual(NAMES);
            for (const b of buttons) {
                const label = b.querySelector<HTMLElement>('.msg__bar-label')!;
                expect(label.getAttribute('aria-hidden')).withContext(b.title + ' label hidden from assistive technology').toBe('true');
                expect(label.textContent?.trim().length).withContext(b.title + ' label words kept').toBeGreaterThan(0);
                expect(getComputedStyle(label).maxWidth === '0px').withContext(b.title + ' label collapsed').toBe(collapsed);
                expect(b.querySelector('i.bi')).withContext(b.title + ' icon').not.toBeNull();
            }
        });
    }
});
