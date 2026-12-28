import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Store } from '@ngxs/store';
import { NEVER, type Observable, of, Subject } from 'rxjs';
import { AppConfigState, AuthState } from '@coolms/core-angular';
import { DateTimeFormatService } from '@coolms/ui-angular';
import { MessagesLiveEventsService } from './messages-live-events.service';
import { MessagesQuickPanelComponent } from './messages-quick-panel.component';
import { MessagesService } from './messages.service';
import type { ChatConversationDto, ChatMessageDto } from './messages.types';

const person = (userId: string, displayName: string) => ({ participantId: 'p-' + userId, userId, displayName, kind: 'human', role: 'member' });
const conversation = (id: string, other = person('u-' + id, 'Person ' + id)): ChatConversationDto => ({
    id, kind: 'direct', title: null, status: 'open', lastSeq: 1, updatedAt: '2026-11-20T10:00:00+00:00', lastMessageAt: null,
    lastMessagePreview: null, viewerUnread: 0, viewerParticipantId: 'p-u1', participants: [person('u1', 'Me'), other],
}) as unknown as ChatConversationDto;
const deleted = { ...person('u-x', 'Deleted user'), accountState: 'deleted', inUse: false };
const said = (conversationId: string, seq: number, body: string): ChatMessageDto => ({
    id: 'm-' + conversationId + '-' + seq, conversationId, seq, type: 'text', body, bodyFormat: 'plain',
    senderParticipantId: 'p-u1', clientId: null, createdAt: '2026-11-20T10:00:00+00:00',
}) as unknown as ChatMessageDto;

/** What the next reply is answered with, and what the panel posted. */
let postReply: () => Observable<ChatMessageDto> = () => NEVER;
const posted: unknown[][] = [];
/** Of whom the panel asked whether they are online. */
const asked: string[][] = [];

/**
 * The quick panel keeps what is written with its conversation, as the page does: each conversation its own unsent
 * reply, a refused reply's words only in the conversation it was written in, and an answer that comes back after
 * another conversation was opened never drawn into that one.
 */
describe('MessagesQuickPanelComponent -- a reply, its draft and its refusal belong to their conversation', () => {
    let fixture: ComponentFixture<MessagesQuickPanelComponent>;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const panel = (): MessagesQuickPanelComponent => fixture.componentInstance;
    const refusal = (): string | null => el().querySelector('.mqp__err')?.textContent?.trim() ?? null;

    beforeEach(() => {
        posted.length = 0;
        asked.length = 0;
        postReply = () => NEVER;
        TestBed.configureTestingModule({
            imports: [MessagesQuickPanelComponent],
            providers: [
                provideRouter([]),
                {
                    provide: MessagesService,
                    useValue: new Proxy({
                        listConversations: () => of([conversation('d1'), conversation('d2'), conversation('x1', deleted)]),
                        listLatest: () => of([]),
                        fetchOnline: (ids: string[]) => { asked.push(ids); return of({ 'u-d1': true, 'u-d2': false }); },
                        postMessage: (...args: unknown[]) => { posted.push(args); return postReply(); },
                    } as Record<string, unknown>, { get: (known, name) => known[String(name)] ?? (() => NEVER) }),
                },
                { provide: MessagesLiveEventsService, useValue: { watchRoom: () => NEVER, watchUser: () => NEVER, isConnected: signal(false) } },
                {
                    provide: Store,
                    useValue: {
                        selectSnapshot: (sel: unknown) => (sel === AuthState.currentUser ? { id: 'u1' }
                            : sel === AppConfigState.manifest ? {} : null),
                    },
                },
                { provide: DateTimeFormatService, useValue: new Proxy({}, { get: () => () => '' }) },
            ],
        });
        fixture = TestBed.createComponent(MessagesQuickPanelComponent);
        fixture.detectChanges();
    });
    afterEach(() => fixture.destroy());

    function go(id: string): void {
        panel().open(id);
        fixture.detectChanges();
    }

    it('keeps each conversation\'s unsent reply', () => {
        go('d1');
        panel().composerText.set('for Person d1');
        go('d2');
        expect(panel().composerText(), 'another conversation opens empty').toBe('');
        panel().composerText.set('for Person d2');
        panel().back();
        go('d1');
        expect(panel().composerText()).toBe('for Person d1');
        go('d2');
        expect(panel().composerText()).toBe('for Person d2');
    });

    it('shows a refused reply in its own conversation only, and keeps what was written', () => {
        const answer = new Subject<ChatMessageDto>();
        postReply = () => answer;
        go('d1');
        panel().composerText.set('Hello');
        panel().sendReply();
        go('d2');
        answer.error(new HttpErrorResponse({ status: 503 }));
        fixture.detectChanges();
        expect(refusal(), 'not in another conversation').toBeNull();
        panel().back();
        fixture.detectChanges();
        expect(refusal(), 'nor on the list').toBeNull();
        go('d1');
        expect(refusal()).toBe('Could not send your reply.');
        expect(panel().composerText(), 'the refused reply is still there').toBe('Hello');
    });

    it('takes an answer that comes after another conversation was opened into its own conversation only', () => {
        const answer = new Subject<ChatMessageDto>();
        postReply = () => answer;
        go('d1');
        panel().composerText.set('Hello');
        panel().sendReply();
        go('d2');
        panel().composerText.set('for Person d2');
        answer.next(said('d1', 2, 'Hello'));
        answer.complete();
        fixture.detectChanges();
        expect(posted[0][0]).toBe('d1');
        expect(panel().composerText(), 'the open conversation\'s reply stays').toBe('for Person d2');
        expect(panel().threadMessages().map(m => m.conversationId), 'nothing of d1 drawn into d2').not.toContain('d1');
        go('d1');
        expect(panel().composerText(), 'the sent reply is gone from d1').toBe('');
    });

    it('reads who is online from the server, of the people in the list and not of oneself', () => {
        expect(asked.length, 'asked as soon as the list is there').toBeGreaterThan(0);
        expect([...asked[0]].sort()).toEqual(['u-d1', 'u-d2', 'u-x']);
        expect([...panel().presenceOnline()]).toEqual(['u-d1']);
    });

    it('says why in place of the reply box when the other person\'s account no longer exists', () => {
        go('x1');
        expect(el().querySelector('textarea'), 'no reply box').toBeNull();
        expect(el().querySelector('[data-test="chat-panel-closed"]')?.textContent).toContain('no longer exists');
        go('d1');
        expect(el().querySelector('textarea'), 'a conversation with someone in it keeps its reply box').not.toBeNull();
    });
});
