import { NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, type ParamMap, Router, convertToParamMap } from '@angular/router';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, DateTimeFormatService, PageTitleService, ToastService } from '@coolms/ui-angular';
import { BehaviorSubject, type Observable, Subject, of, throwError } from 'rxjs';

import { MessagesService } from '../messages/messages.service';
import { ConversationStateComponent } from './conversation-state.component';
import { DynamicChatLiveEventsService } from './dynamic-chat-live-events.service';
import { DynamicChatPageComponent } from './dynamic-chat.page';
import { DynamicChatService } from './dynamic-chat.service';
import { type AgentConversationDto, type ChatAttachmentDto, type ChatMessageDto, type RoomNudge } from './dynamic-chat.types';

const me = { userId: 'u-1', displayName: 'Sam Taylor' };

/** The server's side of one visitor's conversation, by the same rules: who took it, who wrote last, who read how far. */
class OneConversation {
    readonly calls: string[] = [];
    readonly changed = new Subject<void>();
    readonly nudges = new Subject<RoomNudge | 'live'>();
    /** The live channels that were asked for, and whether one was refused. */
    readonly rooms: string[] = [];
    private readonly messages: ChatMessageDto[] = [];
    private taken = false;
    private ended = false;
    /** It ended and its visitor wrote again: it waits for an answer, also where nobody had taken it before. */
    private reopened = false;
    private read = 0;
    /** The list cannot be asked for now. */
    offline = false;
    /** The server says who of the senders the visitor is; an older one does not. */
    saysWhoTheVisitorIs = true;
    uploads = new Subject<ChatAttachmentDto>();

    writes(from: 'visitor' | 'operator' | 'colleague', body: string, heard = true): ChatMessageDto {
        const seq = this.messages.length + 1;
        const message: ChatMessageDto = {
            id: `m${seq}`, conversationId: 'c1', seq, type: 'text', body, senderParticipantId: from, clientId: null,
            editedAt: null, deletedAt: null, createdAt: '2026-12-28T10:00:00Z',
        };
        this.messages.push(message);
        if (from === 'operator') this.read = seq;
        else if (from === 'visitor') {
            this.reopened = this.reopened || this.ended;
            this.ended = false;
        }
        if (heard) this.nudges.next({ type: 'message.posted', conversationId: 'c1', messageId: message.id, seq, messageType: 'text', senderParticipantId: from });
        this.changed.next();
        return message;
    }

    /** Another operator ends it. */
    endedElsewhere(): void {
        this.ended = true;
        this.changed.next();
    }

    private row(): AgentConversationDto {
        const last = this.messages.at(-1);
        const said = last?.senderParticipantId === 'visitor' ? 'waiting' : 'answered';
        return {
            id: 'c1', kind: 'dynamic_chat', title: 'Emma Clark', status: this.ended ? 'closed' : 'active',
            lastSeq: this.messages.length, contextType: null, contextId: null, createdAt: null,
            updatedAt: '2026-12-28T10:00:00Z', lastMessageAt: last?.createdAt ?? null,
            agents: this.taken ? [me] : [], assignedToMe: this.taken,
            agentStatus: this.ended ? 'closed' : this.taken || this.reopened ? said : 'new',
            unread: this.messages.some((m) => m.senderParticipantId === 'visitor' && m.seq > this.read),
            ...(this.saysWhoTheVisitorIs ? { visitorParticipantId: 'visitor' } : {}),
        };
    }

    readonly api = {
        listQueue: () => (this.offline ? throwError(() => new Error('offline')) : of(this.ended ? [] : [this.row()])),
        listEnded: (page: number) => {
            this.calls.push(`ended ${page}`);
            return this.offline ? throwError(() => new Error('offline')) : of(this.ended ? [this.row()] : []);
        },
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
        release: () => { this.calls.push('release'); this.taken = false; this.changed.next(); return of(undefined); },
        uploadAttachment: () => this.uploads,
        postMessage: (_id: string, body: string) => of(this.writes('operator', body)),
    };

    /** The live channel of the conversation: asked for by somebody who does not take part in it, it is refused. */
    readonly room = (id: string): Observable<RoomNudge | 'live'> => {
        this.rooms.push(this.taken ? id : `${id} refused`);
        return this.nudges;
    };

    readonly markRead = (_id: string, seq: number): Observable<void> => { this.calls.push(`read ${seq}`); this.read = seq; return of(undefined); };
}

/** The operator's screen, from the visitor's first message to the conversation opened again after its end. */
describe('Visitor Chat, the page', () => {
    let fixture: ComponentFixture<DynamicChatPageComponent>;
    let visitor: OneConversation;
    let yes: boolean;
    let asked: string[];
    /** What stands behind the address's question mark. */
    let address: BehaviorSubject<ParamMap>;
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
        asked = [];
        address = new BehaviorSubject(convertToParamMap({}));
        TestBed.configureTestingModule({
            imports: [DynamicChatPageComponent],
            providers: [
                { provide: DynamicChatService, useValue: visitor.api },
                { provide: DynamicChatLiveEventsService, useValue: {
                    isConnected: signal(true), watchQueue: () => visitor.changed, watchRoom: (id: string) => visitor.room(id),
                } },
                { provide: MessagesService, useValue: { markRead: visitor.markRead } },
                { provide: ActivatedRoute, useValue: { queryParamMap: address } },
                { provide: Router, useValue: { navigate: (_to: unknown, how: { queryParams: object }) => {
                    expect(how.queryParams).toEqual({ c: null });
                    address.next(convertToParamMap({}));
                    return Promise.resolve(true);
                } } },
                { provide: ConfirmDialogService, useValue: { open: (question: { message: string }) => { asked.push(question.message); return of(yes); } } },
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
    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    /** What waits for the next turn of the browser is done: the address's change, the focus. */
    const settle = async (): Promise<void> => { await new Promise((resolve) => setTimeout(resolve)); draw(); };
    const type = (words: string): void => { fixture.componentInstance.draft.set(words); draw(); };
    const buttons = (): string[] => [...el().querySelectorAll('.lc-thread-head__actions button')].map((b) => (b.textContent ?? '').trim());
    const openIt = (): void => { el().querySelector<HTMLElement>('.lc-queue-item')?.click(); draw(); };
    /** Whose side each message stands on, from the first to the last. */
    const sides = (): string[] => [...el().querySelectorAll('.lc-msg')].map((m) => (m.classList.contains('lc-msg--mine') ? 'ours' : 'theirs'));

    it('goes from New to Waiting to Answered as the operator takes it and answers, and is read once opened', () => {
        expect(row()).toBe('New, unread');
        openIt();
        expect(row()).toBe('Waiting');
        expect(visitor.calls).toEqual(['join', 'read 1']);
        expect(visitor.rooms, 'the live channel is asked for once it is taken').toEqual(['c1']);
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

    it('shows what was written before the live channel stood, once and in its place', () => {
        openIt();
        visitor.writes('visitor', 'Are you there?', false);
        draw();
        expect(text('.lc-thread')).not.toContain('Are you there?');
        visitor.nudges.next('live');
        visitor.nudges.next('live');
        draw();
        const shown = [...el().querySelectorAll('.lc-msg')].map((m) => m.textContent ?? '');
        expect(shown).toHaveLength(2);
        expect(shown[1]).toContain('Are you there?');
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
        visitor.rooms.length = 0;
        openIt();
        expect(visitor.calls, 'neither taken nor marked as read').toEqual([]);
        expect(visitor.rooms, 'and no live channel is asked for').toEqual([]);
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

    it('opens a conversation read under Closed by its row too, once the visitor has written again', () => {
        openIt();
        press('End conversation');
        press('Closed');
        openIt();
        visitor.writes('visitor', 'One more question.');
        draw();
        press('All');
        visitor.calls.length = 0;
        openIt();
        expect(visitor.calls).toContain('join');
        expect(text('.lc-thread')).toContain('One more question.');
        expect(el().querySelector('.lc-composer')).not.toBeNull();
        visitor.calls.length = 0;
        openIt();
        expect(visitor.calls, 'open already: a second press asks nothing').toEqual([]);
    });

    it('shows what any operator wrote on our side, in an open conversation and under Closed', () => {
        openIt();
        visitor.writes('operator', 'We do, on Thursdays.');
        visitor.writes('colleague', 'And on Fridays from May.');
        draw();
        expect(sides()).toEqual(['theirs', 'ours', 'ours']);
        press('End conversation');
        press('Closed');
        openIt();
        expect(sides(), 'read without being taken').toEqual(['theirs', 'ours', 'ours']);
    });

    it('knows at least its own messages where the server does not say who the visitor is', () => {
        visitor.saysWhoTheVisitorIs = false;
        visitor.changed.next();
        draw();
        openIt();
        visitor.writes('operator', 'We do, on Thursdays.');
        draw();
        expect(sides()).toEqual(['theirs', 'ours']);
    });

    it('keeps a conversation another operator ends on the screen, with what was typed, and goes on when the visitor writes', () => {
        openIt();
        type('Yes, on Thurs');
        visitor.endedElsewhere();
        draw();
        expect(row(), 'gone from the list').toBeNull();
        expect(text('.lc-thread')).toContain('Do you deliver to Leeds?');
        expect(text('.lc-ended')).toContain('This conversation has ended.');
        expect(text('.lc-thread-head app-conversation-state')).toBe('Closed');
        expect(buttons(), 'nothing to release or to end').toEqual([]);
        expect(el().querySelector('.lc-composer')).toBeNull();
        const unsent = el().querySelector<HTMLTextAreaElement>('.lc-unsent textarea');
        expect([unsent?.value, unsent?.readOnly]).toEqual(['Yes, on Thurs', true]);

        visitor.writes('visitor', 'Are you there?');
        draw();
        expect(text('.lc-thread')).toContain('Are you there?');
        expect(el().querySelector<HTMLTextAreaElement>('.lc-composer textarea')?.value).toBe('Yes, on Thurs');
        expect(el().querySelector('.lc-unsent')).toBeNull();
        expect(visitor.calls.filter((c) => c === 'join').length, 'it is still theirs').toBe(1);
    });

    it('says in the question that an unsent reply will be lost, and only then', () => {
        openIt();
        yes = false;
        press('End conversation');
        expect(asked.at(-1)).not.toContain('will be lost');
        type('Yes, on Thurs');
        press('End conversation');
        expect(asked.at(-1)).toContain('The reply you have not sent will be lost.');
    });

    it('puts an unsent reply aside with its conversation, also a file that arrives after it was left', async () => {
        openIt();
        type('Here is the price list');
        const files = new DataTransfer();
        files.items.add(new File(['x'], 'prices.pdf'));
        fixture.componentInstance.onDrop(new DragEvent('drop', { dataTransfer: files }));
        el().querySelector<HTMLElement>('[data-test="back-to-list"]')?.click();
        await settle();
        expect(fixture.componentInstance.draft()).toBe('');
        visitor.uploads.next({ vfsNodeId: 'n1', filename: 'prices.pdf', mimeType: 'application/pdf', sizeBytes: 1, kind: 'file' } as ChatAttachmentDto);
        draw();
        expect(fixture.componentInstance.pendingAttachments(), 'not in what is open now').toEqual([]);
        openIt();
        expect(fixture.componentInstance.draft()).toBe('Here is the price list');
        expect(text('.lc-pending')).toContain('prices.pdf');
    });

    it('opens the conversation of a link once: neither a later answer nor the address opens it again', async () => {
        address.next(convertToParamMap({ c: 'c1' }));
        await settle();
        expect(visitor.calls).toContain('join');
        expect(address.value.get('c'), 'gone from the address').toBeNull();
        press('Release');
        visitor.calls.length = 0;
        visitor.writes('visitor', 'Hello?');
        await settle();
        expect(visitor.calls, 'taken by nobody on its own').toEqual([]);
    });

    it('lets go of a link whose conversation is not in the list, so it is not taken when its visitor writes later', async () => {
        visitor.endedElsewhere();
        address.next(convertToParamMap({ c: 'c1' }));
        await settle();
        expect(address.value.get('c')).toBeNull();
        visitor.writes('visitor', 'One more question.');
        await settle();
        expect(row()).toBe('Waiting, unread');
        expect(visitor.calls).toEqual([]);
        expect(text('.lc-thread-pane')).toContain('Select a conversation');
    });

    it('keeps a link while the list cannot be read, and opens it with the first answer', async () => {
        visitor.endedElsewhere();
        visitor.offline = true;
        address.next(convertToParamMap({ c: 'c1' }));
        await settle();
        expect(address.value.get('c')).toBe('c1');
        visitor.offline = false;
        visitor.writes('visitor', 'One more question.');
        await settle();
        expect(visitor.calls).toContain('join');
        expect(address.value.get('c')).toBeNull();
    });

    it('marks nothing as unread under Closed, and does not say that none has ended when that is not known', () => {
        visitor.endedElsewhere();
        press('Closed');
        expect(row()).toBe('Closed');
        fixture.componentInstance.tab.set('all');
        visitor.offline = true;
        const other = TestBed.createComponent(DynamicChatPageComponent);
        other.componentInstance.showEnded();
        other.detectChanges();
        expect((other.nativeElement as HTMLElement).querySelector('.lc-queue-list')?.textContent).toContain('The conversations could not be loaded');
        other.destroy();
    });

    describe('at a width', () => {
        const shown = (selector: string): boolean => {
            const node = el().querySelector<HTMLElement>(selector);
            return node !== null && getComputedStyle(node).display !== 'none' && node.offsetWidth > 0;
        };
        const wide = (px: number): void => {
            el().style.cssText = `width: ${px}px; height: 700px`;
            document.body.appendChild(el());
            draw();
        };
        /** Every button of the conversation's header stands inside the page. */
        const reachable = (): boolean => [...el().querySelectorAll('.lc-thread-head button')].filter((b) => (b as HTMLElement).offsetWidth > 0)
            .every((b) => b.getBoundingClientRect().right <= el().getBoundingClientRect().right + 0.5);

        it.each([320, 390])('of %i px one pane fills the page, every action in reach, and Back leads to the row', async (px) => {
            wide(px);
            expect([shown('.lc-queue'), shown('.lc-thread-pane')]).toEqual([true, false]);
            expect(el().querySelector<HTMLElement>('.lc-queue')?.offsetWidth).toBe(px);
            openIt();
            expect([shown('.lc-queue'), shown('.lc-thread-pane')]).toEqual([false, true]);
            expect(el().querySelector<HTMLElement>('.lc-thread-pane')?.offsetWidth).toBe(px);
            expect(buttons()).toEqual(['Release', 'End conversation']);
            expect(reachable()).toBe(true);
            el().querySelector<HTMLElement>('[data-test="back-to-list"]')?.click();
            draw(); // as the page does after a press, before the next turn of the browser
            await settle();
            expect([shown('.lc-queue'), shown('.lc-thread-pane')]).toEqual([true, false]);
            expect(document.activeElement?.getAttribute('data-conversation')).toBe('c1');
            expect(visitor.calls, 'it stays theirs').not.toContain('release');
        });

        it.each([640, 1200])('of %i px both panes stand side by side, every action in reach, with no Back', (px) => {
            wide(px);
            openIt();
            expect([shown('.lc-queue'), shown('.lc-thread-pane'), shown('.lc-back')]).toEqual([true, true, false]);
            expect(reachable()).toBe(true);
        });
    });
});
