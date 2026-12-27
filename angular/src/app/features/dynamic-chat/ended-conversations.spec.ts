import { TestBed } from '@angular/core/testing';
import { type Observable, of, throwError } from 'rxjs';

import { DynamicChatService, ENDED_PAGE } from './dynamic-chat.service';
import { type AgentConversationDto } from './dynamic-chat.types';
import { EndedConversations } from './ended-conversations';

describe('EndedConversations', () => {
    let ended: EndedConversations;
    let all: string[];
    let asked: number[];
    let answer: (page: number) => Observable<AgentConversationDto[]>;

    beforeEach(() => {
        all = Array.from({ length: ENDED_PAGE + 3 }, (_, i) => `c${i}`);
        asked = [];
        answer = (page) => of(all.slice((page - 1) * ENDED_PAGE, page * ENDED_PAGE).map((id) => ({ id } as AgentConversationDto)));
        TestBed.configureTestingModule({
            providers: [EndedConversations, { provide: DynamicChatService, useValue: { listEnded: (page: number) => { asked.push(page); return answer(page); } } }],
        });
        ended = TestBed.inject(EndedConversations);
    });

    it('asks nothing until it is looked at, then a page, then one more', () => {
        expect(asked).toEqual([]);
        ended.again();
        expect(asked).toEqual([1]);
        expect(ended.rows().length).toBe(ENDED_PAGE);
        expect(ended.more()).toBe(true);
        ended.next();
        expect(ended.rows().map((c) => c.id)).toEqual(all);
        expect(ended.more()).toBe(false);
    });

    it('asked again, lets go of one that was opened again and keeps the pages shown', () => {
        ended.again();
        ended.next();
        all = all.filter((id) => id !== 'c1');
        ended.again();
        expect(ended.rows().map((c) => c.id)).toEqual(all);
    });

    it('a failed answer leaves what is shown, and the next page is asked for again', () => {
        ended.again();
        const good = answer;
        answer = (page) => (page === 2 ? throwError(() => new Error('offline')) : good(page));
        ended.next();
        expect(ended.rows().length).toBe(ENDED_PAGE);
        expect(ended.more()).toBe(true);
        expect(ended.failed(), 'there are some, that is known').toBe(false);
        answer = good;
        ended.next();
        expect(ended.rows().length).toBe(all.length);
    });

    it('says that it does not know while there were only failures', () => {
        const good = answer;
        answer = () => throwError(() => new Error('offline'));
        ended.again();
        expect([ended.settled(), ended.failed()]).toEqual([true, true]);
        answer = good;
        ended.again();
        expect(ended.failed()).toBe(false);
    });
});
