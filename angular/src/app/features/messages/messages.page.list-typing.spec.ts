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
import { MessagesLiveEventsService, type ChatInboxNudge, type ChatInboxTyping } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesService } from './messages.service';
import type { ChatConversationDto } from './messages.types';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const group = (id: string, updatedAt: string): ChatConversationDto => ({
    id, kind: 'group', title: 'Team ' + id, status: 'open', lastSeq: 3, updatedAt, lastMessageAt: null,
    lastMessagePreview: 'Last words', viewerUnread: 0,
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, person('anna', 'Anna'), person('boris', 'Boris')],
}) as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [group('g1', '2026-11-20T10:00:00+00:00'), group('g2', '2026-11-20T09:00:00+00:00')];

/** What the person's own channel tells, and how often the list was read. */
let told = new Subject<ChatInboxNudge | ChatInboxTyping>();
let listReads = 0;
const typing = (conversationId: string, participantId: string): ChatInboxTyping => ({ type: 'typing', conversationId, participantId });

/**
 * The conversation list says who is typing in a conversation, told on the person's own channel: the row shows the
 * line in place of its last message for five seconds after the last one heard, a message in it ends the line at once,
 * and typing never reloads the list (only activity does).
 */
describe('MessagesPageComponent -- who is typing, in the conversation list', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const rowTyping = (id: string): string | null => {
        const row = [...el().querySelectorAll<HTMLElement>('.msg__row')].find(r => r.textContent?.includes('Team ' + id));
        return row?.querySelector('[data-test="row-typing"]')?.textContent?.trim() ?? null;
    };

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
        told = new Subject();
        listReads = 0;
        TestBed.configureTestingModule({
            imports: [MessagesPageComponent],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: MessagesService,
                    useValue: new Proxy({
                        listConversations: () => { listReads += 1; return of(ROWS); },
                        listChannels: () => of([]),
                        fetchOnline: () => of({}),
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => NEVER, watchUser: () => told, isConnected: signal(true) } },
                { provide: ChatPresenceLiveService, useValue: { live: signal(true), online: signal(new Set<string>()) } },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' }
                            : sel === AppConfigState.manifest ? { navi: { graphBySlug: '/api/v1/navi/trees/{slug}/graph' } } : null),
                    },
                },
                { provide: NaviGraphService, useValue: { loadTree: () => of([] as NaviGraphNode[]), isVisible: () => true, matchesShowWhen: () => true } },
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
    });
    afterEach(() => {
        el().remove();
        fixture.destroy();
        vi.useRealTimers();
    });
    function hear(...nudges: Array<ChatInboxNudge | ChatInboxTyping>): void {
        nudges.forEach(n => told.next(n));
        fixture.detectChanges();
    }

    it('shows who is typing in a conversation\'s row, in place of its last message, for five seconds', () => {
        hear(typing('g2', 'p-anna'));
        expect(rowTyping('g2')).toBe('Anna is typing');
        expect(rowTyping('g1'), 'another conversation\'s row').toBeNull();
        hear(typing('g2', 'p-boris'));
        expect(rowTyping('g2')).toBe('Anna and Boris are typing');
        vi.advanceTimersByTime(5100);
        fixture.detectChanges();
        expect(rowTyping('g2'), 'five seconds after the last one heard').toBeNull();
    });

    it('ends the line at once when a message arrives in that conversation', () => {
        hear(typing('g2', 'p-anna'));
        expect(rowTyping('g2')).toBe('Anna is typing');
        hear({ type: 'inbox.activity', conversationId: 'g2' });
        expect(rowTyping('g2')).toBeNull();
    });

    it('never reloads the list for typing; activity does, once for a burst', () => {
        const before = listReads;
        hear(typing('g1', 'p-anna'), typing('g2', 'p-boris'), typing('g1', 'p-anna'));
        vi.advanceTimersByTime(1000);
        expect(listReads, 'typing reads nothing').toBe(before);
        hear({ type: 'inbox.activity', conversationId: 'g1' }, { type: 'inbox.activity', conversationId: 'g2' });
        vi.advanceTimersByTime(500);
        expect(listReads, 'one read for the burst').toBe(before + 1);
    });
});
