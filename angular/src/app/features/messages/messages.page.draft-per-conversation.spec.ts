import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { NEVER, type Observable, of, Subject, throwError } from 'rxjs';
import { AppConfigState, AuthState, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import { EDITOR_MANIFEST_PROVIDER, provideCoolmsEditor } from '@coolms/editor-angular';
import { ContextMenuService, DateTimeFormatService, ToastService } from '@coolms/ui-angular';

import { RtcCallService } from '../rtc/rtc-call.service';
import { ChatPresenceLiveService } from './chat-presence-live.service';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesQuickPanelComponent } from './messages-quick-panel.component';
import { MessagesService } from './messages.service';
import type { ChatAttachmentDto, ChatConversationDto, ChatMessageDto } from './messages.types';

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
/** What the page posted, as postMessage's arguments. */
const posted: unknown[][] = [];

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

/** What the next send is answered with, and what the next upload is. */
let postReply: () => Observable<ChatMessageDto> = () => NEVER;
let addReply: () => Observable<ChatConversationDto> = () => NEVER;
let uploadReply: Observable<ChatAttachmentDto> = NEVER;
/** The files the page sent to the upload. */
const uploaded: File[] = [];

const sentIn = (conversationId: string, seq: number): ChatMessageDto => ({
    id: 'm-' + conversationId + '-' + seq, conversationId, seq, type: 'text', body: '<p>Hello</p>', bodyFormat: 'html',
    senderParticipantId: 'p-u1', clientId: null, createdAt: '2026-11-20T10:00:00+00:00',
}) as unknown as ChatMessageDto;

/**
 * What is written belongs to its conversation, so nothing reaches the wrong person: each conversation keeps its own
 * draft, a refused send stays in the conversation it was sent in, an answer that comes after another conversation was
 * opened goes to its own, and a file picked in one conversation joins that one's draft.
 */
describe('MessagesPageComponent -- the draft and the send error belong to their conversation', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const page = (): MessagesPageComponent => fixture.componentInstance;

    beforeEach(() => {
        posted.length = 0;
        uploaded.length = 0;
        postReply = () => NEVER;
        addReply = () => NEVER;
        uploadReply = NEVER;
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
                        postMessage: (...args: unknown[]) => { posted.push(args); return postReply(); },
                        uploadAttachment: (file: File) => { uploaded.push(file); return uploadReply; },
                        addParticipants: () => addReply(),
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

    function open(): void {
        fixture = TestBed.createComponent(MessagesPageComponent);
        document.body.appendChild(el());
        fixture.detectChanges();
    }
    function go(id: string): void {
        page().select(id);
        fixture.detectChanges();
    }

    it('keeps each conversation\'s draft: switching shows that conversation\'s draft or an empty input', () => {
        open();
        go('d1');
        page().onComposerInput('<p>for Person d1</p>');
        go('d2');
        expect(page().composerHtml(), 'another conversation opens empty').toBe('');
        page().doSend();
        expect(posted.length, 'nothing written here, nothing sent').toBe(0);
        page().onComposerInput('<p>for Person d2</p>');
        go('d1');
        expect(page().composerHtml()).toBe('<p>for Person d1</p>');
        go('d2');
        expect(page().composerHtml()).toBe('<p>for Person d2</p>');
    });

    it('shows a refused send only in its conversation, beside the message, until it is retried', () => {
        postReply = () => throwError(() => new HttpErrorResponse({ status: 503 }));
        open();
        go('d1');
        page().onComposerInput('<p>Hello</p>');
        page().doSend();
        fixture.detectChanges();
        const failed = (): HTMLElement | null => el().querySelector('[data-test="chat-send-failed"]');
        expect(failed()?.textContent).toContain('Hello');
        expect(failed()?.textContent).toContain('Could not send the message.');
        expect(el().querySelector('.msg__err')?.textContent ?? '', 'not on the page at large').not.toContain('Could not send');

        go('d2');
        expect(failed(), 'another conversation').toBeNull();
        expect(el().textContent).not.toContain('Could not send the message.');

        go('d1');
        expect(failed(), 'back where it happened').not.toBeNull();
        postReply = () => of(sentIn('d1', 4));
        el().querySelector<HTMLButtonElement>('[data-test="chat-send-retry"]')!.click();
        fixture.detectChanges();
        expect(posted.length).toBe(2);
        expect(posted[1][0], 'sent again into its own conversation').toBe('d1');
        expect(posted[1][2], 'as the same message').toBe(posted[0][2]);
        expect(failed(), 'gone once sent').toBeNull();
    });

    it('takes an answer that comes after another conversation was opened into its own conversation', () => {
        const answer = new Subject<ChatMessageDto>();
        postReply = () => answer;
        open();
        go('d1');
        page().onComposerInput('<p>Hello</p>');
        page().doSend();
        go('d2');
        page().onComposerInput('<p>for Person d2</p>');
        answer.next(sentIn('d1', 4));
        answer.complete();
        fixture.detectChanges();
        expect(page().composerHtml(), 'the open conversation\'s draft stays').toBe('<p>for Person d2</p>');
        expect(page().messages().map(m => m.conversationId), 'nothing of d1 in d2\'s feed').not.toContain('d1');
        go('d1');
        expect(page().composerHtml(), 'the sent draft is gone').toBe('');
    });

    it('puts a file picked in one conversation into that conversation\'s draft, even after another was opened', () => {
        const upload = new Subject<ChatAttachmentDto>();
        uploadReply = upload;
        open();
        go('d1');
        const input = { files: [new File(['x'], 'brief.pdf')], value: '' };
        page().onFilesPicked({ target: input } as unknown as Event);
        go('d2');
        upload.next({ vfsNodeId: 'f1', filename: 'brief.pdf', kind: 'file' } as unknown as ChatAttachmentDto);
        upload.complete();
        fixture.detectChanges();
        expect(page().pending(), 'not in the open conversation').toEqual([]);
        go('d1');
        expect(page().pending().map(p => p.filename)).toEqual(['brief.pdf']);
    });

    it('closes the thread panel when another conversation opens, and keeps its reply for that thread', () => {
        const root = sentIn('d1', 2);
        open();
        go('d1');
        page().openThread(root);
        page().threadReply.set('about the brief');
        go('d2');
        expect(page().openThreadRoot(), 'd1\'s thread does not stay open over d2').toBeNull();
        expect(page().threadReply(), 'nor its reply').toBe('');
        go('d1');
        page().openThread(root);
        expect(page().threadReply(), 'the reply is back with its thread').toBe('about the brief');
    });

    it('shows a thread reply refused after another conversation was opened only in its own conversation', () => {
        const answer = new Subject<ChatMessageDto>();
        postReply = () => answer;
        const root = sentIn('d1', 2);
        open();
        go('d1');
        page().openThread(root);
        page().threadReply.set('about the brief');
        page().sendThreadReply();
        expect(posted[0][0], 'into its own thread\'s conversation').toBe('d1');
        go('d2');
        answer.error(new HttpErrorResponse({ status: 503 }));
        fixture.detectChanges();
        expect(el().querySelector('.msg__err'), 'not in d2').toBeNull();
        go('d1');
        fixture.detectChanges();
        expect(el().querySelector('.msg__err')?.textContent).toContain('Could not post the reply.');
        page().openThread(root);
        expect(page().threadReply(), 'the refused reply is kept').toBe('about the brief');
    });

    it('keeps a refusal of something done in one conversation in that conversation', () => {
        addReply = () => throwError(() => new HttpErrorResponse({ status: 403 }));
        open();
        go('g1');
        page().onMemberPicked('u9');
        fixture.detectChanges();
        const words = (): string => el().querySelector('.msg__err')?.textContent?.trim() ?? '';
        const said = words();
        expect(said, 'the refusal is shown where it happened').not.toBe('');
        go('d1');
        fixture.detectChanges();
        expect(el().querySelector('.msg__err'), 'not in another conversation').toBeNull();
        go('g1');
        fixture.detectChanges();
        expect(words(), 'back where it happened').toBe(said);
    });

    it('attaches an image pasted into the message through the same upload, into that conversation\'s draft', () => {
        uploadReply = of({ vfsNodeId: 'f-shot', filename: 'image.png', kind: 'image' } as unknown as ChatAttachmentDto);
        open();
        go('d1');
        const shot = new File(['png'], 'image.png', { type: 'image/png' });
        const clipboard = new DataTransfer();
        clipboard.items.add(shot);
        const paste = new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true });
        // Pasted where a person pastes: inside the editor, which must never get it.
        const editor = el().querySelector('.msg__composer-shell coolms-editor') ?? el().querySelector('.msg__composer-shell')!;
        let reachedEditor = false;
        editor.addEventListener('paste', () => { reachedEditor = true; });
        editor.dispatchEvent(paste);
        fixture.detectChanges();

        expect(uploaded.map(f => f.name), 'sent to the upload').toEqual(['image.png']);
        expect(paste.defaultPrevented, 'the paste is taken over').toBe(true);
        expect(reachedEditor, 'the editor never sees it').toBe(false);
        expect(page().pending().map(a => a.filename)).toEqual(['image.png']);
    });

    it('leaves a paste of text to the editor', () => {
        open();
        go('d1');
        const clipboard = new DataTransfer();
        clipboard.setData('text/plain', 'Hello');
        const paste = new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true });
        el().querySelector('.msg__composer-shell')!.dispatchEvent(paste);

        expect(uploaded).toEqual([]);
        expect(paste.defaultPrevented).toBe(false);
    });

    it('shows an image going with the message as a thumbnail, its name on hover, and a file as a row with its size', () => {
        open();
        go('d1');
        page().pending.set([
            { vfsNodeId: 'f-a', filename: 'shot.png', mimeType: 'image/png', sizeBytes: 2048, kind: 'image' },
            { vfsNodeId: 'f-b', filename: 'photo.jpg', mimeType: 'image/jpeg', sizeBytes: 4096 },
            { vfsNodeId: 'f-c', filename: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 25000000, kind: 'file' },
        ] as ChatAttachmentDto[]);
        fixture.detectChanges();

        const thumbs = [...el().querySelectorAll<HTMLElement>('[data-test="chat-pending-images"] .msg__thumb')];
        expect(thumbs.map(t => t.getAttribute('title')), 'a row of thumbnails, the name on hover').toEqual(['shot.png', 'photo.jpg']);
        expect(thumbs[0].textContent?.trim(), 'no name drawn on the tile').toBe('');
        expect(thumbs[0].querySelector('button')?.getAttribute('aria-label')).toBe('Remove shot.png');
        const files = [...el().querySelectorAll<HTMLElement>('[data-test="chat-pending-file"]')];
        expect(files.length).toBe(1);
        expect(files[0].textContent).toContain('brief.pdf');
        expect(files[0].querySelector('.msg__file-size')?.textContent?.trim()).toBe('25 MB');

        thumbs[0].querySelector<HTMLButtonElement>('button')!.click();
        fixture.detectChanges();
        expect(page().pending().map(a => a.filename)).toEqual(['photo.jpg', 'brief.pdf']);
    });

    it('lets the input grow to eight lines on a desktop before it scrolls inside', () => {
        open();
        go('d1');
        const field = el().querySelector<HTMLElement>('.msg__composer .cms-editor__mount, .msg__composer .cms-editor__source');
        expect(field, 'the input').not.toBeNull();
        const style = getComputedStyle(field!);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
        expect(parseFloat(style.maxHeight)).toBeCloseTo(8 * line + 20, 0);
    });

    it('writes with the server\'s chat profile', () => {
        open();
        go('d1');
        expect(el().querySelector('.msg__composer-shell coolms-editor')?.getAttribute('profile')).toBe('chat');
    });
});
