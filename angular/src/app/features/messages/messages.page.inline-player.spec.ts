import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { NEVER, of } from 'rxjs';
import { AppConfigState, AuthState, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import { EDITOR_MANIFEST_PROVIDER, provideCoolmsEditor } from '@coolms/editor-angular';
import { ViewerLoaderService } from '@coolms/document-viewer-angular';
import { ContextMenuService, DateTimeFormatService, ToastService } from '@coolms/ui-angular';

import { RtcCallService } from '../rtc/rtc-call.service';
import { ChatPresenceLiveService } from './chat-presence-live.service';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesService } from './messages.service';
import type { ChatAttachmentDto, ChatConversationDto, ChatMessageDto } from './messages.types';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const ROWS: ChatConversationDto[] = [{
    id: 'g1', kind: 'group', title: 'Group', status: 'open', lastSeq: 3, updatedAt: '2026-11-20T10:00:00+00:00', lastMessageAt: null,
    lastMessagePreview: null, viewerUnread: 0, viewerState: 'active',
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, person('u2', 'Anna Berg')],
} as unknown as ChatConversationDto];

const attachment = (vfsNodeId: string, mimeType: string, shownAs: 'video' | 'audio' | 'file'): ChatAttachmentDto => ({
    vfsNodeId, filename: vfsNodeId + '.bin', mimeType, sizeBytes: 1000, kind: 'file', shownAs,
});
const withAttachment = (id: string, seq: number, a: ChatAttachmentDto): ChatMessageDto => ({
    id, conversationId: 'g1', seq, type: 'text', body: '', bodyFormat: 'plain', senderParticipantId: 'p-u2', clientId: null,
    createdAt: '2026-11-20T09:0' + seq + ':00+00:00', attachments: [a],
}) as unknown as ChatMessageDto;
const FEED: ChatMessageDto[] = [
    withAttachment('m1', 1, attachment('clip', 'video/mp4', 'video')),
    withAttachment('m2', 2, attachment('note', 'audio/mpeg', 'audio')),
    withAttachment('m3', 3, attachment('fake', 'video/mp4', 'file')),
];
/** The Player module's viewer, as its viewer definition is served when it is installed. */
const PLAYER_VIEWERS = {
    viewers: { media: { component: 'app-media-player', mimeTypes: ['video/mp4', 'audio/mpeg'], profiles: { default: { config: {} }, inline: { config: {} } } } },
};
let viewers: unknown = PLAYER_VIEWERS;
/** The attachments the page asked how to play. */
const asked: string[] = [];

/**
 * A video or an audio attachment plays in its message when the server says it is shown so and the Player module is
 * installed; otherwise, and for a file the server shows as a file, it stays a file row with its download.
 */
describe('MessagesPageComponent -- a video or an audio attachment plays inline', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

    beforeEach(() => {
        asked.length = 0;
        viewers = PLAYER_VIEWERS;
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
                        listLatest: () => of(FEED),
                        playAttachment: (id: string) => {
                            asked.push(id);
                            return of({ shownAs: 'video', mimeType: 'video/mp4', playUrl: '/never-loaded.mp4', playUrlExpiresAt: null });
                        },
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: ViewerLoaderService, useValue: { loadMediaPlayer: () => Promise.resolve() } },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => NEVER, watchUser: () => NEVER, isConnected: signal(false) } },
                { provide: ChatPresenceLiveService, useValue: { live: signal(true), online: signal(new Set<string>()) } },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' }
                            : sel === AppConfigState.viewers ? viewers
                            : sel === AppConfigState.manifest ? { apiBase: '/api/v1', navi: { graphBySlug: '/api/v1/navi/trees/{slug}/graph' } } : null),
                    },
                },
                { provide: NaviGraphService, useValue: { loadTree: () => of([] as NaviGraphNode[]), isVisible: () => true, matchesShowWhen: () => true } },
                { provide: ContextMenuService, useValue: { open: vi.fn(), openFrom: vi.fn(), menu: () => null, close: (): void => {} } },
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

    function open(): void {
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
        fixture.componentInstance.select('g1');
        fixture.detectChanges();
    }
    const line = (id: string): HTMLElement => el().querySelector<HTMLElement>(`[data-mid="${id}"]`)!;

    it('plays a video and an audio attachment in the message when the Player is installed, asking the chat how to play each', async () => {
        open();
        expect(line('m1').querySelector('[data-test="msg-att-media"]')).not.toBeNull();
        expect(line('m2').querySelector('[data-test="msg-att-media"]')).not.toBeNull();
        expect(line('m1').querySelector('.msg__att-file')).toBeNull();
        await vi.waitFor(() => expect(asked).toEqual(expect.arrayContaining(['clip', 'note'])));
    });

    it('keeps an attachment the server shows as a file as a file row with its download', () => {
        open();
        expect(line('m3').querySelector('[data-test="msg-att-media"]')).toBeNull();
        expect(line('m3').querySelector('.msg__att-file')?.textContent).toContain('fake.bin');
    });

    it('draws every attachment as a file row when the Player is not installed', () => {
        viewers = { viewers: {} };
        open();
        for (const id of ['m1', 'm2', 'm3']) {
            expect(line(id).querySelector('[data-test="msg-att-media"]'), id).toBeNull();
            expect(line(id).querySelector('.msg__att-file'), id).not.toBeNull();
        }
        expect(asked).toEqual([]);
    });
});
