import { computed, inject, Injectable } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Store } from '@ngxs/store';
import { AppConfigState, ElevationService } from '@coolms/core-angular';
import { catchError, distinctUntilChanged, EMPTY, map, Observable, of, shareReplay, switchMap } from 'rxjs';

/**
 * The standing realtime channels the server hands this person a subscription for right now
 * (`GET /api/v1/centrifugo/channels`, sorted names): the console subscribes to exactly these, and to no other standing
 * channel (its mail, its notifications, the broadcasts, its calls). The list is read again when the person elevates or
 * drops elevation, which can change it (an administrator's mail channel comes with elevation). A channel of one thing
 * (a chat room, a folder, a call) is not on it: the page that opens that thing asks for it, as before.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeChannelsService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly elevation = inject(ElevationService);

    private readonly elevated = computed(() => this.elevation.elevated());

    /**
     * The names, or null on a server without the route (404): every standing channel is then subscribed as before.
     * Any other failure gives an empty list: no standing channel, rather than one the server did not hand.
     */
    private readonly given$: Observable<ReadonlySet<string> | null> = toObservable(this.elevated).pipe(
        distinctUntilChanged(),
        switchMap(() => this.read()),
        shareReplay({ bufferSize: 1, refCount: false }),
    );

    /** Whether a standing channel is given now; it answers again each time the list is read. */
    allows(channel: string): Observable<boolean> {
        return this.given$.pipe(map(given => given === null || given.has(channel)), distinctUntilChanged());
    }

    /** `open` while the channel is given, closed while it is not: a watcher subscribes to no channel it was not handed. */
    gate<T>(channel: string, open: Observable<T>): Observable<T> {
        return this.allows(channel).pipe(switchMap(ok => (ok ? open : EMPTY)));
    }

    private read(): Observable<ReadonlySet<string> | null> {
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return this.http.get<{ channels?: unknown }>(`${apiBase}/centrifugo/channels`).pipe(
            map(r => new Set(Array.isArray(r?.channels) ? r.channels.filter((c): c is string => typeof c === 'string') : [])),
            catchError((err: unknown) => of(err instanceof HttpErrorResponse && err.status === 404 ? null : new Set<string>())),
        );
    }
}
