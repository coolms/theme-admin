import { HttpErrorResponse } from '@angular/common/http';
import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, type Observable, type Subscription, Subject, of, throwError } from 'rxjs';

import { MessagesService } from '../messages/messages.service';
import { DynamicChatLiveEventsService } from './dynamic-chat-live-events.service';
import { DynamicChatService } from './dynamic-chat.service';
import { type AgentConversationDto } from './dynamic-chat.types';
import { VisitorQueueService } from './visitor-queue.service';

const me = { userId: 'u-1', displayName: 'Sam Taylor' };
const row = (id: string, over: Partial<AgentConversationDto> = {}): AgentConversationDto => ({
    id, kind: 'dynamic_chat', title: `Visitor ${id}`, status: 'active', lastSeq: 1, contextType: null, contextId: null,
    createdAt: null, updatedAt: null, agents: [], assignedToMe: false, agentStatus: 'new', unread: true, ...over,
});

describe('VisitorQueueService', () => {
    let queue: VisitorQueueService;
    let connected: WritableSignal<boolean>;
    let changed: Subject<void>;
    let answer: () => Observable<AgentConversationDto[]>;
    let asked: number;
    let count: () => Observable<number>;
    let countAsked: number;
    let told: string[];
    let telling: Observable<void>;
    const looks: Subscription[] = [];

    beforeEach(() => {
        connected = signal(true);
        changed = new Subject<void>();
        answer = () => of([row('a'), row('b', { agents: [me], assignedToMe: true, agentStatus: 'waiting', lastSeq: 4 })]);
        asked = 0;
        count = () => of(2);
        countAsked = 0;
        told = [];
        telling = of(undefined);
        TestBed.configureTestingModule({
            providers: [
                { provide: DynamicChatService, useValue: { listQueue: () => { asked++; return answer(); }, countWaiting: () => { countAsked++; return count(); } } },
                { provide: DynamicChatLiveEventsService, useValue: { isConnected: connected, watchQueue: () => changed } },
                { provide: MessagesService, useValue: { markRead: (id: string, seq: number) => { told.push(`${id}:${seq}`); return telling; } } },
            ],
        });
        queue = TestBed.inject(VisitorQueueService);
    });
    afterEach(() => looks.splice(0).forEach((one) => one.unsubscribe()));

    const look = (): Subscription => {
        const one = queue.watch().subscribe();
        looks.push(one);
        TestBed.tick();
        return one;
    };
    const unread = (): (boolean | undefined)[] => queue.conversations().map((c) => c.unread);

    it('asks nothing while nobody looks, and once for everybody who does', () => {
        TestBed.tick();
        queue.refresh();
        expect(asked).toBe(0);
        expect(queue.settled()).toBe(false);
        look();
        look();
        expect(asked).toBe(1);
        expect(queue.settled()).toBe(true);
        expect(queue.conversations().map((c) => c.id)).toEqual(['a', 'b']);
    });

    it('goes on hearing changes for the others when one of them stops looking', () => {
        const page = look();
        look();
        page.unsubscribe();
        answer = () => of([row('c')]);
        changed.next();
        expect(queue.conversations().map((c) => c.id)).toEqual(['c']);
    });

    it('takes the mark off a conversation as it is read', () => {
        look();
        queue.read('b', 4);
        expect(told).toEqual(['b:4']);
        expect(unread()).toEqual([true, false]);
    });

    it('has the number the server counted, asks for it again on every change, and asks for no list for it', () => {
        looks.push(queue.watchWaiting().subscribe());
        TestBed.tick();
        expect([queue.waitingForMe(), countAsked, asked]).toEqual([2, 1, 0]);
        count = () => of(7);
        changed.next();
        expect([queue.waitingForMe(), countAsked, asked]).toEqual([7, 2, 0]);
    });

    it('keeps the last number when an answer fails, and has none for a person who is refused', () => {
        looks.push(queue.watchWaiting().subscribe());
        TestBed.tick();
        count = () => throwError(() => new HttpErrorResponse({ status: 500 }));
        changed.next();
        expect(queue.waitingForMe()).toBe(2);
        count = () => throwError(() => new HttpErrorResponse({ status: 403 }));
        changed.next();
        expect(queue.waitingForMe()).toBe(0);
        count = () => of(1);
        changed.next();
        expect(queue.waitingForMe(), 'and goes on after it').toBe(1);
    });

    it('forgets the number with the last one who watches it', () => {
        const one = queue.watchWaiting().subscribe();
        TestBed.tick();
        expect(queue.waitingForMe()).toBe(2);
        one.unsubscribe();
        expect(queue.waitingForMe()).toBe(0);
    });

    it('does not bring the mark back with an answer from before the reading, and does with a new message', () => {
        look();
        queue.read('b', 4);
        changed.next();
        expect(unread()).toEqual([true, false]);
        answer = () => of([row('a'), row('b', { agents: [me], assignedToMe: true, agentStatus: 'waiting', lastSeq: 5 })]);
        changed.next();
        expect(unread()).toEqual([true, true]);
    });

    it('tells the server of a reading once, and keeps the mark where it could not be told', () => {
        look();
        queue.read('b', 4);
        queue.read('b', 4);
        queue.read('b', 3);
        expect(told).toEqual(['b:4']);
        telling = throwError(() => new Error('offline'));
        queue.read('a', 1);
        expect(unread()).toEqual([true, false]);
    });

    it('keeps the last list when an answer fails', () => {
        look();
        answer = () => throwError(() => new Error('offline'));
        changed.next();
        expect(queue.conversations().length).toBe(2);
        answer = () => of([row('c')]);
        changed.next();
        expect(queue.conversations().map((c) => c.id), 'and goes on after it').toEqual(['c']);
    });

    it('says whether an answer came, and that it does not know the list while there were only failures', () => {
        const said: boolean[] = [];
        const good = answer;
        answer = () => throwError(() => new Error('offline'));
        looks.push(queue.watch().subscribe((came) => said.push(came)));
        TestBed.tick();
        expect([queue.settled(), queue.failed()]).toEqual([true, true]);
        answer = good;
        changed.next();
        expect(queue.failed()).toBe(false);
        answer = () => throwError(() => new Error('offline'));
        changed.next();
        expect(queue.failed(), 'the last list is still known').toBe(false);
        expect(said).toEqual([false, true, false]);
    });

    it('is empty again when the last one stops looking: nothing of it is there for the next person', () => {
        const one = look();
        queue.read('b', 4);
        one.unsubscribe();
        expect(queue.conversations()).toEqual([]);
        expect(queue.settled()).toBe(false);
        look();
        expect(unread(), 'what the person before read is no reading of this one').toEqual([true, true]);
    });

    it('asks when the live connection comes', () => {
        connected.set(false);
        answer = () => NEVER;
        look();
        const before = asked;
        connected.set(true);
        TestBed.tick();
        expect(asked).toBe(before + 1);
    });
});
