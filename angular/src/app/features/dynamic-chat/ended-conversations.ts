import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, forkJoin, map, of, switchMap } from 'rxjs';

import { DynamicChatService, ENDED_PAGE } from './dynamic-chat.service';
import { type AgentConversationDto } from './dynamic-chat.types';

/**
 * The conversations that have ended, the last ended first, a page at a time. Asked for only where a person looks at
 * them; asked again, it reads as many pages as are shown, so one that was opened again leaves its place. A failed
 * answer leaves what is shown.
 */
@Injectable()
export class EndedConversations {
    private readonly api = inject(DynamicChatService);
    private readonly ask$ = new Subject<number>();
    private pages = 1;
    private known = false;

    readonly rows = signal<readonly AgentConversationDto[]>([]);
    readonly more = signal(false);
    readonly settled = signal(false);
    /** Only failures so far: whether any conversation has ended is not known. */
    readonly failed = signal(false);

    constructor() {
        this.ask$.pipe(
            switchMap((pages) => forkJoin(Array.from({ length: pages }, (_, i) => this.api.listEnded(i + 1))).pipe(
                map((answers) => ({ pages, answers })),
                catchError(() => of(null)),
            )),
            takeUntilDestroyed(),
        ).subscribe((answer) => {
            this.settled.set(true);
            this.known ||= answer !== null;
            this.failed.set(!this.known);
            if (answer === null) return;
            this.pages = answer.pages;
            // One that ended between two answers moves the others on by a place: it is in both.
            this.rows.set([...new Map(answer.answers.flat().map((row) => [row.id, row])).values()]);
            this.more.set((answer.answers.at(-1)?.length ?? 0) >= ENDED_PAGE);
        });
    }

    /** The pages shown, asked for anew. */
    again(): void {
        this.ask$.next(this.pages);
    }

    /** One page more. */
    next(): void {
        this.ask$.next(this.pages + 1);
    }
}
