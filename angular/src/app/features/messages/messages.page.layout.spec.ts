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
const conversation = (id: string, kind: string): ChatConversationDto => ({
    id, kind, title: null, status: 'open', lastSeq: 3, updatedAt: '2026-12-01T09:00:00+00:00', lastMessageAt: null, lastMessagePreview: null, viewerUnread: 0,
    participants: [{ ...person('u1', 'Anna Me'), presenceStatus: 'online' }, person('u2', 'Boris Other')],
}) as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [conversation('d1', 'direct'), conversation('v1', 'dynamic_chat')];

const message = (id: string, conversationId: string, sender: string, createdAt: string): ChatMessageDto => ({
    id, conversationId, seq: 1, type: 'text', body: 'Text of ' + id, bodyFormat: 'plain', senderParticipantId: sender, clientId: null, createdAt,
}) as unknown as ChatMessageDto;

/** The whole time is "9:51 AM" here, on a 12-hour clock. */
const TIMES = new Proxy({ time: () => '9:51 AM', dayKey: () => '2026-12-01', dayLabel: () => 'Today' } as Record<string, unknown>,
    { get: (known, name) => known[String(name)] ?? (() => '') });

/** A team conversation reads as flat rows, a visitor conversation as bubbles: the kind the server declares decides. */
describe('MessagesPageComponent -- rows and bubbles', () => {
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
                { provide: NaviGraphService, useValue: { loadTree: () => of([] as NaviGraphNode[]), isVisible: () => true, matchesShowWhen: () => true } },
                { provide: ContextMenuService, useValue: { openFrom: jasmine.createSpy('openFrom'), menu: () => null, close: (): void => {} } },
                { provide: ToastService, useValue: { error: (): void => {} } },
                ...new ChatAddressFake().providers,
                { provide: DateTimeFormatService, useValue: TIMES },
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

    function show(conversationId: string, ...messages: ChatMessageDto[]): void {
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
        fixture.componentInstance.selectedId.set(conversationId);
        fixture.componentInstance.messages.set(messages);
        fixture.detectChanges();
    }
    const line = (id: string): HTMLElement => el().querySelector<HTMLElement>(`.msg__line[data-mid="${id}"]`)!;

    it('a direct conversation: rows, one\'s own message on the left with a name and time over it like anyone\'s', () => {
        show('d1', message('m1', 'd1', 'p-u2', '2026-12-01T09:51:00Z'), message('m2', 'd1', 'p-u1', '2026-12-01T09:52:00Z'));
        for (const id of ['m1', 'm2']) {
            expect(line(id).classList).withContext(id).toContain('msg__line--rows');
            expect(line(id).classList).withContext(id).not.toContain('msg__line--me');
            expect(line(id).querySelector('.msg__bubble--me')).withContext(id).toBeNull();
            expect(line(id).querySelector('app-user-avatar')).withContext(id).not.toBeNull();
        }
        expect(line('m1').querySelector('[data-test="row-head"]')?.textContent).toContain('Boris Other');
        expect(line('m2').querySelector('[data-test="row-head"]')?.textContent).toContain('Anna Me');
        expect(line('m2').querySelector('[data-test="row-head"]')?.textContent).toContain('9:51 AM');
    });

    it('a follow-up within five minutes: no avatar or name, its compact time beside it and the whole time as its tooltip', () => {
        show('d1', message('m1', 'd1', 'p-u2', '2026-12-01T09:51:00Z'), message('m2', 'd1', 'p-u2', '2026-12-01T09:53:00Z'));
        const follow = line('m2');
        expect(follow.querySelector('app-user-avatar')).toBeNull();
        expect(follow.querySelector('[data-test="row-head"]')).toBeNull();
        const time = follow.querySelector<HTMLElement>('[data-test="gutter-time"]')!;
        expect(time.textContent?.trim()).toBe('9:51');
        expect(time.title).toBe('9:51 AM');
    });

    it('the same person more than five minutes later starts a new run', () => {
        show('d1', message('m1', 'd1', 'p-u2', '2026-12-01T09:51:00Z'), message('m2', 'd1', 'p-u2', '2026-12-01T09:57:00Z'));
        expect(line('m2').querySelector('[data-test="row-head"]')).not.toBeNull();
        expect(line('m2').querySelector('[data-test="gutter-time"]')).toBeNull();
    });

    it('a visitor conversation: bubbles, the agent\'s own on the right', () => {
        show('v1', message('m1', 'v1', 'p-u2', '2026-12-01T09:51:00Z'), message('m2', 'v1', 'p-u1', '2026-12-01T09:52:00Z'));
        expect(el().querySelector('.msg__line--rows')).toBeNull();
        expect(line('m2').classList).toContain('msg__line--me');
        expect(line('m2').querySelector('.msg__bubble--me')).not.toBeNull();
        expect(line('m1').querySelector('.msg__bubble--me')).toBeNull();
        expect(line('m1').querySelector('[data-test="row-head"]')).toBeNull();
    });
});
