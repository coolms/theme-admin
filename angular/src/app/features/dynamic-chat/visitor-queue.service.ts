import { Injectable, computed, inject, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, catchError, distinctUntilChanged, filter, finalize, map, merge, of, share, switchMap, tap, timer } from 'rxjs';

import { MessagesService } from '../messages/messages.service';
import { countWaitingForMe, withRead } from './agent-queue.util';
import { DynamicChatLiveEventsService } from './dynamic-chat-live-events.service';
import { DynamicChatService } from './dynamic-chat.service';
import { type AgentConversationDto } from './dynamic-chat.types';

/** How often the list is asked for while the live connection is down; while it is up, a change is told. */
const POLL_MS = 15_000;

/**
 * The open conversations with visitors, one list for the page, the panel of the top bar and the number on its button:
 * what is read or taken in one of them is so in the others at once. The list is kept fresh while anybody watches it
 * ({@link watch}) and forgotten with the last one, so it never reaches the next person who signs in.
 */
@Injectable({ providedIn: 'root' })
export class VisitorQueueService {
    private readonly api = inject(DynamicChatService);
    private readonly live = inject(DynamicChatLiveEventsService);
    private readonly chat = inject(MessagesService);

    private readonly connected$ = toObservable(this.live.isConnected);
    private readonly ask$ = new Subject<void>();
    private readonly answered = signal<readonly AgentConversationDto[]>([]);
    /** What was read here, by conversation: an answer that set out before the reading does not bring its mark back. */
    private readonly readUpTo = signal<ReadonlyMap<string, number>>(new Map());

    private readonly _settled = signal(false);
    /** The list was asked for at least once, and an answer or a failure came. */
    readonly settled = this._settled.asReadonly();
    private known = false;
    private readonly _failed = signal(false);
    /** Only failures so far: whether there is a conversation is not known. */
    readonly failed = this._failed.asReadonly();
    readonly conversations = computed(() => withRead(this.answered(), this.readUpTo()));
    /** Conversations nobody has, and the person's own where the visitor wrote something they have not opened. */
    readonly waitingForMe = computed(() => countWaitingForMe(this.conversations()));

    /**
     * Asked on the first look, on every change the server tells, when the live connection comes (back), on
     * {@link refresh}, and by the clock only while that connection is down. A failed answer leaves the last list.
     */
    private readonly kept$: Observable<boolean> = merge(
        timer(0, POLL_MS).pipe(filter(() => !this.live.isConnected())),
        this.ask$,
        this.live.watchQueue().pipe(catchError(() => EMPTY)),
        this.connected$.pipe(distinctUntilChanged(), filter((connected) => connected)),
    ).pipe(
        switchMap(() => this.api.listQueue().pipe(catchError(() => of(null)))),
        tap((list) => {
            if (list !== null) this.answered.set(list);
            this.known ||= list !== null;
            this._failed.set(!this.known);
            this._settled.set(true);
        }),
        map((list) => list !== null),
        finalize(() => {
            this.answered.set([]);
            this.readUpTo.set(new Map());
            this._settled.set(false);
            this._failed.set(false);
            this.known = false;
        }),
        share(),
    );

    /** Keeps the list fresh as long as it is subscribed to; says each time it was asked for whether an answer came. */
    watch(): Observable<boolean> {
        return this.kept$;
    }

    /** Asks for the list now; nothing while nobody watches it. */
    refresh(): void {
        this.ask$.next();
    }

    /** The list as an action's own answer changed it, until the server says it. */
    replace(entries: readonly AgentConversationDto[]): void {
        this.answered.set(entries);
    }

    /**
     * The person has this conversation open and its messages up to this number before them: its mark goes at once, and
     * the server is told. One it could not be told keeps its mark.
     */
    read(id: string, upToSeq: number): void {
        const before = this.readUpTo().get(id) ?? 0;
        if (upToSeq <= before) {
            return;
        }
        this.keep(id, upToSeq);
        this.chat.markRead(id, upToSeq).subscribe({ error: () => this.keep(id, before) });
    }

    private keep(id: string, upToSeq: number): void {
        this.readUpTo.update((all) => new Map(all).set(id, upToSeq));
    }
}
