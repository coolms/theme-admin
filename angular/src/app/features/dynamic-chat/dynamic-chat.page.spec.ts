import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, DateTimeFormatService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { type Observable, Subject, of, throwError } from 'rxjs';

import { MessagesService } from '../messages/messages.service';
import { ConversationStateComponent } from './conversation-state.component';
import { DynamicChatLiveEventsService } from './dynamic-chat-live-events.service';
import { DynamicChatPageComponent } from './dynamic-chat.page';
import { DynamicChatService } from './dynamic-chat.service';
import { type AgentConversationDto, type ChatMessageDto, type RoomNudge } from './dynamic-chat.types';

const me = { userId: 'u-1', displayName: 'Sam Taylor' };

/** The server's side of one visitor's conversation, by the same rules: who took it, who wrote last, who read how far. */
class OneConversation {
    readonly calls: string[] = [];
    readonly changed = new Subject<void>();
    readonly nudges = new Subject<RoomNudge>();
    private readonly messages: ChatMessageDto[] = [];
    private taken = false;
    private ended = false;
    private read = 0;

    writes(from: 'visitor' | 'operator', body: string): ChatMessageDto {
        const seq = this.messages.length + 1;
        const message: ChatMessageDto = {
            id: `m${seq}`, conversationId: 'c1', seq, type: 'text', body, senderParticipantId: from, clientId: null,
            editedAt: null, deletedAt: null, createdAt: '2026-12-28T10:00:00Z',
        };
        this.messages.push(message);
        if (from === 'operator') this.read = seq;
        else this.ended = false;
        this.nudges.next({ type: 'message.posted', conversationId: 'c1', messageId: message.id, seq, messageType: 'text', senderParticipantId: from });
        this.changed.next();
        return message;
    }

    private row(): AgentConversationDto {
        const last = this.messages.at(-1);
        const said = last?.senderParticipantId === 'operator' ? 'answered' : 'waiting';
        return {
            id: 'c1', kind: 'dynamic_chat', title: 'Emma Clark', status: this.ended ? 'closed' : 'active',
            lastSeq: this.messages.length, contextType: null, contextId: null, createdAt: null,
            updatedAt: '2026-12-28T10:00:00Z', lastMessageAt: last?.createdAt ?? null,
            agents: this.taken ? [me] : [], assignedToMe: this.taken,
            agentStatus: this.ended ? 'closed' : this.taken ? said : 'new',
            unread: this.messages.some((m) => m.senderParticipantId === 'visitor' && m.seq > this.read),
        };
    }

    readonly api = {
        listQueue: () => of(this.ended ? [] : [this.row()]),
        listEnded: (page: number) => { this.calls.push(`ended ${page}`); return of(this.ended ? [this.row()] : []); },
        // Read by whoever has taken it, and by any operator once it has ended; to anybody else it is not there.
        listMessages: (_id: string, after: number) => (this.taken || this.ended
            ? of(this.messages.filter((m) => m.seq > after)) : throwError(() => new Error('404'))),
        join: (): Observable<AgentConversationDto> => {
            this.calls.push('join');
            if (this.ended) return throwError(() => new Error('409'));
            this.taken = true;
            this.changed.next();
            return of({ ...this.row(), agentParticipantId: 'operator' });
        },
        end: () => { this.calls.push('end'); this.ended = true; this.changed.next(); return of(undefined); },
        postMessage: (_id: string, body: string) => of(this.writes('operator', body)),
    };

    readonly markRead = (_id: string, seq: number): Observable<void> => { this.calls.push(`read ${seq}`); this.read = seq; return of(undefined); };
}

/** The operator's screen, from the visitor's first message to the conversation opened again after its end. */
describe('Visitor Chat, the page', () => {
    let fixture: ComponentFixture<DynamicChatPageComponent>;
    let visitor: OneConversation;
    let yes: boolean;
    const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const text = (selector: string): string => (el().querySelector(selector)?.textContent ?? '').trim().replace(/\s+/g, ' ');
    const press = (words: string): void => {
        const button = [...el().querySelectorAll('button')].find((b) => b.textContent?.trim().replace(/\s+/g, ' ').startsWith(words));
        expect(button, `a button "${words}"`).toBeDefined();
        button?.click();
        draw();
    };
    const draw = (): void => { fixture.detectChanges(); TestBed.tick(); fixture.detectChanges(); };
    /** What the row of the list says: its state, and whether it is marked as not read. */
    const row = (): string | null => {
        const item = el().querySelector('.lc-queue-item');
        if (item === null) return null;
        return `${item.querySelector('app-conversation-state')?.textContent?.trim()}${item.querySelector('.lc-unread') === null ? '' : ', unread'}`;
    };

    beforeEach(() => {
        visitor = new OneConversation();
        yes = true;
        TestBed.configureTestingModule({
            imports: [DynamicChatPageComponent],
            providers: [
                { provide: DynamicChatService, useValue: visitor.api },
                { provide: DynamicChatLiveEventsService, useValue: {
                    isConnected: signal(true), watchQueue: () => visitor.changed, watchRoom: () => visitor.nudges,
                } },
                { provide: MessagesService, useValue: { markRead: visitor.markRead } },
                { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})) } },
                { provide: Router, useValue: { navigate: () => Promise.resolve(true) } },
                { provide: ConfirmDialogService, useValue: { open: () => of(yes) } },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'refused' } },
                { provide: PageTitleService, useValue: { set: () => undefined } },
                { provide: DateTimeFormatService, useValue: {
                    row: () => 'Yesterday', dateTime: () => '27.12.2026 13:00', time: () => '13:00', dayKey: () => '2026-12-27', dayLabel: () => 'Yesterday',
                } },
            ],
        }).overrideComponent(DynamicChatPageComponent, { set: { imports: [ConversationStateComponent], schemas: [NO_ERRORS_SCHEMA] } });
        visitor.writes('visitor', 'Do you deliver to Leeds?');
        fixture = TestBed.createComponent(DynamicChatPageComponent);
        draw();
    });

    const openIt = (): void => { el().querySelector<HTMLElement>('.lc-queue-item')?.click(); draw(); };

    it('goes from New to Waiting to Answered as the operator takes it and answers, and is read once opened', () => {
        expect(row()).toBe('New, unread');
        openIt();
        expect(row()).toBe('Waiting');
        expect(visitor.calls).toEqual(['join', 'read 1']);
        fixture.componentInstance.draft.set('Yes, on Thursdays.');
        fixture.componentInstance.send();
        draw();
        expect(row()).toBe('Answered');
        expect(text('.lc-thread')).toContain('Yes, on Thursdays.');
        visitor.writes('visitor', 'Thank you.');
        draw();
        expect(row(), 'read as it comes, on the open page').toBe('Waiting');
        expect(text('.lc-thread')).toContain('Thank you.');
    });

    it("writes a row's time as the other lists do, the whole date over it", () => {
        const time = el().querySelector<HTMLElement>('.lc-queue-item__time');
        expect(time?.textContent).toBe('Yesterday');
        expect(time?.title).toBe('27.12.2026 13:00');
    });

    it('ends a conversation when the operator says yes, and leaves it alone when they do not', () => {
        openIt();
        yes = false;
        press('End conversation');
        expect(visitor.calls).not.toContain('end');
        expect(row()).toBe('Waiting');
        yes = true;
        press('End conversation');
        expect(visitor.calls).toContain('end');
        expect(row(), 'gone from the list').toBeNull();
        expect(text('.lc-thread-pane')).toContain('Select a conversation');
        press('Closed');
        expect(row()).toBe('Closed');
    });

    it('reads an ended conversation without taking it, and offers it when the visitor writes again', () => {
        openIt();
        press('End conversation');
        press('Closed');
        visitor.calls.length = 0;
        openIt();
        expect(visitor.calls, 'neither taken nor marked as read').toEqual([]);
        expect(text('.lc-thread')).toContain('Do you deliver to Leeds?');
        expect(text('.lc-ended')).toContain('This conversation has ended.');
        expect(el().querySelector('.lc-composer')).toBeNull();

        visitor.writes('visitor', 'One more question.');
        draw();
        expect(text('.lc-ended')).toContain('The visitor wrote again.');
        press('Open the conversation');
        expect(visitor.calls).toContain('join');
        expect(text('.lc-thread')).toContain('Do you deliver to Leeds?');
        expect(text('.lc-thread')).toContain('One more question.');
        expect(el().querySelector('.lc-composer')).not.toBeNull();
        expect(row()).toBe('Waiting');
    });
});
