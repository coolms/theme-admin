import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { Observable, of, throwError } from 'rxjs';

import { CalendarsApiService } from '../features/calendars/calendars-api.service';
import { IdentityApiService } from '../features/identity/identity-api.service';
import { FULL_PAGE, everyPage } from './every-page';

const numbers = (count: number): number[] => Array.from({ length: count }, (_, at) => at);

describe('a list read to its end', () => {
    /** A server that holds so many rows, and the pages that were asked of it. */
    const server = (count: number) => {
        const asked: number[] = [];
        const read = (page: number, limit: number): Observable<number[]> => {
            asked.push(page);
            return of(numbers(count).slice((page - 1) * limit, page * limit));
        };
        return { asked, read };
    };

    it.each([
        [0, [1]],
        [7, [1]],
        [FULL_PAGE, [1, 2]],
        [2 * FULL_PAGE + 3, [1, 2, 3]],
    ])('of %i rows has them all, in their order, once', (count, pages) => {
        const { asked, read } = server(count);
        const seen: number[][] = [];
        everyPage(read).subscribe(rows => seen.push(rows));

        expect(seen).toEqual([numbers(count)]);
        expect(asked).toEqual(pages);
    });

    it('is no list where a later page cannot be read', () => {
        const { read } = server(FULL_PAGE + 1);
        const seen: unknown[] = [];
        everyPage((page, limit) => (page === 2 ? throwError(() => 'refused') : read(page, limit)))
            .subscribe({ next: rows => seen.push(rows), error: (why: unknown) => seen.push(why) });

        expect(seen).toEqual(['refused']);
    });

    it('is read anew for each subscriber', () => {
        const { asked, read } = server(3);
        const list = everyPage(read);
        list.subscribe();
        list.subscribe();

        expect(asked).toEqual([1, 1]);
    });
});

describe('the lists that are read to their end', () => {
    const manifest = { apiBase: '/api/v1', identity: { groupsUrl: '/api/v1/auth/groups' } };

    const setUp = (): HttpTestingController => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => manifest } },
            ],
        });
        return TestBed.inject(HttpTestingController);
    };

    /** Answers the page that was asked for, and tells what its address was. */
    const answer = (http: HttpTestingController, count: number): string => {
        const [request] = http.match(() => true);
        request.flush({ member: numbers(count).map(id => ({ id: `row-${id}` })) });
        return request.request.urlWithParams;
    };

    it('the calendars a page chooses from', () => {
        const http = setUp();
        let all: readonly unknown[] = [];
        TestBed.inject(CalendarsApiService).listCalendars().subscribe(rows => (all = rows));

        expect(answer(http, FULL_PAGE)).toBe('/api/v1/calendar?page=1&limit=200');
        expect(answer(http, 5)).toBe('/api/v1/calendar?page=2&limit=200');
        expect(all.length).toBe(205);
        http.verify();
    });

    it('the groups, with the filters and the sort of the grid on every page', () => {
        const http = setUp();
        let all: readonly unknown[] = [];
        TestBed.inject(IdentityApiService).listGroups({ filters: ['name cn "a"'], sort: '-name' })
            .subscribe(rows => (all = rows));
        const asked = [answer(http, FULL_PAGE), answer(http, 1)].map(url => new URL(url, 'http://localhost').searchParams);

        expect(asked.map(of => of.get('page'))).toEqual(['1', '2']);
        for (const of of asked) {
            expect([of.get('limit'), of.get('sort'), of.get('filter')]).toEqual(['200', '-name', 'name cn "a"']);
        }
        expect(all.length).toBe(201);
        http.verify();
    });
});
