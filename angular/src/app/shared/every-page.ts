import { EMPTY, Observable, defer } from 'rxjs';
import { expand, map, reduce } from 'rxjs/operators';

/** The most rows the server puts on one page of a list: a larger number is answered with this many. */
export const FULL_PAGE = 200;

/**
 * A list read to its end, page by page, for a screen that needs all of it: a picker, a tree, names by their id. A list
 * asked for without a limit answers its first 20 rows only, and says nothing about the rest.
 *
 * `read` asks for one page of `limit` rows, the first being 1. A page that is not full is the last one. Where one page
 * cannot be read the whole fails: part of a list would pass for all of it.
 */
export function everyPage<T>(read: (page: number, limit: number) => Observable<readonly T[]>): Observable<T[]> {
    const page = (number: number) => read(number, FULL_PAGE).pipe(map(rows => ({ rows, number })));

    return defer(() => page(1)).pipe(
        expand(({ rows, number }) => (rows.length < FULL_PAGE ? EMPTY : page(number + 1))),
        reduce((all, { rows }) => [...all, ...rows], [] as T[]),
    );
}
