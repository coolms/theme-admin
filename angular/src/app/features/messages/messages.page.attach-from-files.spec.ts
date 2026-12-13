import { vi } from 'vitest';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { firstValueFrom, NEVER, type Observable, of, throwError } from 'rxjs';
import { AppConfigState, AuthState, NaviGraphService, type NaviGraphNode } from '@coolms/core-angular';
import { EDITOR_MANIFEST_PROVIDER, provideCoolmsEditor } from '@coolms/editor-angular';
import {
    CmsFilesPickerService,
    ContextMenuService,
    DateTimeFormatService,
    ToastService,
    VfsTreeService,
    type FilesPickerChoice,
    type FilesPickerOptions,
    type FilesPickerPage,
} from '@coolms/ui-angular';

import { RtcCallService } from '../rtc/rtc-call.service';
import { ChatPresenceLiveService } from './chat-presence-live.service';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { ChatAddressFake } from './chat-address.fake';
import { MessagesPageComponent } from './messages.page';
import { MessagesService } from './messages.service';
import type { ChosenFile } from './chat-files';
import type { ChatConversationDto, ChatMessageDto } from './messages.types';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const conversation = (id: string, kind: string, title: string | null, updatedAt: string): ChatConversationDto => ({
    id, kind, title, status: 'open', lastSeq: 3, updatedAt, lastMessageAt: null, lastMessagePreview: null, viewerUnread: 0,
    participants: [{ ...person('u1', 'Me'), presenceStatus: 'online' }, person('u-' + id, 'Person ' + id)],
}) as unknown as ChatConversationDto;
const ROWS: ChatConversationDto[] = [
    conversation('d1', 'direct', null, '2026-11-20T10:00:00+00:00'),
    conversation('d2', 'direct', null, '2026-11-20T08:00:00+00:00'),
];

/** What the page posted, as postMessage's arguments: the files from Files are the eighth. */
const posted: unknown[][] = [];
let postReply: () => Observable<ChatMessageDto> = () => NEVER;
/** What the Files picker was opened with, and what it answers. */
let pickerOptions: FilesPickerOptions | null = null;
let pickReply: FilesPickerChoice[] | null = null;
/** The folder the picker's listing reads. */
let folderRows: unknown[] = [];

const choice = (name: string, space: string, path: string, size: number, mimeType: string): FilesPickerChoice => ({
    id: 'n-' + name, name, label: null, kind: 'file', size, mimeType, space, path,
});
const sentIn = (conversationId: string, seq: number): ChatMessageDto => ({
    id: 'm-' + conversationId + '-' + seq, conversationId, seq, type: 'text', body: '', bodyFormat: 'html',
    senderParticipantId: 'p-u1', clientId: null, createdAt: '2026-11-20T10:00:00+00:00',
}) as unknown as ChatMessageDto;
const filesRefused = (refused: { index: number; reason: string }[]): HttpErrorResponse => new HttpErrorResponse({
    status: 422,
    error: { type: '/errors/chat/files-refused', title: 'Unprocessable Content', status: 422, refused },
});

/**
 * "Attach from files" in the admin chat: the Files picker Mail uses; the chosen files go with the next
 * message named only by their path, and the server copies each one in at send or refuses the send. An image shows as
 * a thumbnail, another file as a row; a refused send says why file by file and offers no Retry; the chosen files
 * belong to their conversation's draft.
 */
describe('MessagesPageComponent -- attach from Files', () => {
    let fixture: ComponentFixture<MessagesPageComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const page = (): MessagesPageComponent => fixture.componentInstance;

    beforeEach(() => {
        posted.length = 0;
        postReply = () => NEVER;
        pickerOptions = null;
        pickReply = null;
        folderRows = [];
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
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                {
                    provide: CmsFilesPickerService,
                    useValue: { open: (options: FilesPickerOptions) => { pickerOptions = options; return Promise.resolve(pickReply); } },
                },
                {
                    provide: VfsTreeService,
                    useValue: { listChildren: () => of({ member: folderRows, hasMore: false, nextCursor: null }) },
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
                {
                    provide: NaviGraphService,
                    useValue: { loadTree: () => of([] as NaviGraphNode[]), isVisible: () => true, matchesShowWhen: () => true },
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
    async function attach(choices: FilesPickerChoice[]): Promise<void> {
        pickReply = choices;
        el().querySelector<HTMLButtonElement>('[data-test="chat-attach-from-files"]')!.click();
        await vi.waitFor(() => expect(pickerOptions).not.toBeNull());
        // The picker's answer is taken on the next turn (a thumbnail's fetch stays open, so nothing waits for the page to settle).
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
    const sentFiles = (n = 0): readonly ChosenFile[] => posted[n][7] as readonly ChosenFile[];

    it('opens the Files picker as Mail does, and the chosen files join the input: an image as a thumbnail, another file as a row', async () => {
        open();
        go('d1');
        await attach([
            choice('plan.png', 'all', 'Shared/Design', 120_000, 'image/png'),
            choice('brief.pdf', 'home', 'Docs', 2_400_000, 'application/pdf'),
        ]);
        expect(pickerOptions!.title).toBe('Attach from files');
        expect(pickerOptions!.spaces.map(s => s.name)).toEqual(['My files', 'All files']);
        expect(pickerOptions!.confirmLabel!(2)).toBe('Attach 2 files');

        const thumb = el().querySelector<HTMLElement>('[data-test="chat-chosen-image"]');
        expect(thumb?.getAttribute('title')).toBe('plan.png');
        expect(el().querySelector('[data-test="chat-chosen-image"] img')).not.toBeNull();
        const row = el().querySelector<HTMLElement>('[data-test="chat-chosen-file"]');
        expect(row?.textContent).toContain('brief.pdf');
        expect(page().canSend(), 'files alone may be sent').toBe(true);
    });

    it('names each chosen file by its path and nothing more when it sends', async () => {
        postReply = () => of(sentIn('d1', 4));
        open();
        go('d1');
        await attach([
            choice('plan.png', 'all', 'Shared/Design', 120_000, 'image/png'),
            choice('brief.pdf', 'home', 'Docs', 2_400_000, 'application/pdf'),
            choice('notes.txt', 'home', '', 10, 'text/plain'),
        ]);
        page().doSend();
        fixture.detectChanges();
        expect(posted.length).toBe(1);
        expect(posted[0][0]).toBe('d1');
        expect(sentFiles().map(f => f.path)).toEqual(['/Shared/Design/plan.png', '/home/u1/Docs/brief.pdf', '/home/u1/notes.txt']);
        expect(page().chosenFiles(), 'gone from the input once sent').toEqual([]);
    });

    it('says why a send refused for its files was not sent, file by file, offers no Retry, and Dismiss puts it back without the refused ones', async () => {
        postReply = () => throwError(() => filesRefused([{ index: 0, reason: 'unreadable' }, { index: 2, reason: 'type' }]));
        open();
        go('d1');
        await attach([
            choice('gone.pdf', 'home', '', 1_000, 'application/pdf'),
            choice('brief.pdf', 'home', '', 1_000, 'application/pdf'),
            choice('tool.exe', 'home', '', 1_000, 'application/octet-stream'),
        ]);
        page().onComposerInput('<p>Here they are</p>');
        page().doSend();
        fixture.detectChanges();
        const failed = el().querySelector<HTMLElement>('[data-test="chat-send-failed"]');
        expect(failed?.textContent).toContain('Not sent.');
        expect(failed?.textContent).toContain('gone.pdf cannot be read, or is no longer in Files.');
        expect(failed?.textContent).toContain('tool.exe is a kind of file chat does not carry.');
        expect(failed?.textContent).not.toContain('brief.pdf cannot');
        expect(el().querySelector('[data-test="chat-send-retry"]'), 'sending it again as it was would be refused again').toBeNull();

        el().querySelector<HTMLButtonElement>('[data-test="chat-send-dismiss"]')!.click();
        fixture.detectChanges();
        expect(page().composerHtml()).toBe('<p>Here they are</p>');
        expect(page().chosenFiles().map(f => f.name), 'only the file the server took').toEqual(['brief.pdf']);
    });

    it('keeps another refusal as before: Retry offered, the files sent again with it', async () => {
        postReply = () => throwError(() => new HttpErrorResponse({ status: 503 }));
        open();
        go('d1');
        await attach([choice('brief.pdf', 'home', '', 1_000, 'application/pdf')]);
        page().doSend();
        fixture.detectChanges();
        expect(el().querySelector('[data-test="chat-send-failed"]')?.textContent).toContain('Could not send the message.');
        postReply = () => of(sentIn('d1', 4));
        el().querySelector<HTMLButtonElement>('[data-test="chat-send-retry"]')!.click();
        fixture.detectChanges();
        expect(posted.length).toBe(2);
        expect(sentFiles(1).map(f => f.path)).toEqual(['/home/u1/brief.pdf']);
    });

    it('keeps the chosen files with their conversation\'s draft, even with nothing written', async () => {
        open();
        go('d1');
        await attach([choice('brief.pdf', 'home', '', 1_000, 'application/pdf')]);
        go('d2');
        expect(page().chosenFiles(), 'another conversation opens without them').toEqual([]);
        expect(el().querySelector('[data-test="chat-chosen-file"]')).toBeNull();
        go('d1');
        expect(page().chosenFiles().map(f => f.path)).toEqual(['/home/u1/brief.pdf']);
    });

    it('takes at most ten files from Files into one message, each once, and says how many were left out', async () => {
        open();
        go('d1');
        const twelve = Array.from({ length: 12 }, (_, i) => choice(`f${i}.pdf`, 'home', '', 100, 'application/pdf'));
        await attach([twelve[0], twelve[0]]);
        expect(page().chosenFiles().length, 'the same file once').toBe(1);
        // Twelve different files in all, the first already in: eleven new ones for nine places.
        page().addChosen(twelve);
        fixture.detectChanges();
        expect(page().chosenFiles().length).toBe(10);
        expect(el().querySelector('[data-test="chat-files-note"]')?.textContent)
            .toContain('At most 10 files from Files go in one message: 2 were left out.');
    });

    it('lists the person\'s folders and says why a file cannot go with a message: one they may not read, one over 25 MB', async () => {
        folderRows = [
            { id: 'a', name: 'ok.pdf', title: null, isContainer: false, size: 1_000, mimeType: 'application/pdf', permissions: { read: true } },
            { id: 'b', name: 'secret.pdf', title: null, isContainer: false, size: 1_000, mimeType: 'application/pdf', permissions: { read: false } },
            { id: 'c', name: 'film.mov', title: null, isContainer: false, size: 30 * 1024 * 1024, mimeType: 'video/quicktime', permissions: { read: true } },
            { id: 'd', name: 'Docs', title: null, isContainer: true, size: 0, mimeType: null, permissions: { read: true } },
        ];
        open();
        go('d1');
        await attach([]);
        const listed = pickerOptions!.list('home', '');
        const page1: FilesPickerPage = listed instanceof Promise ? await listed : await firstValueFrom(listed);
        expect(page1.entries.map(e => e.name), 'folders first').toEqual(['Docs', 'ok.pdf', 'secret.pdf', 'film.mov']);
        const reason = (id: string) => pickerOptions!.disabledReason!(page1.entries.find(e => e.id === id)!);
        expect(reason('a')).toBeNull();
        expect(reason('b')).toBe('You may not read this file.');
        expect(reason('c')).toBe('Larger than 25 MB, the most a chat file can be.');
    });
});
