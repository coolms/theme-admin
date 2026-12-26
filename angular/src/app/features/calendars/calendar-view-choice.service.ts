import { HttpClient, HttpContext, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type CalendarView } from '@coolms/calendar-client';
import { AppConfigState, BACKGROUND_REQUEST } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { EMPTY, Observable, Subject, catchError, concatMap, map, of, switchMap } from 'rxjs';

/** The window is narrow: Mail and Messages arrange themselves for a phone at the same width. */
const NARROW = '(max-width: 599.98px)';

/** The views the settings name and this calendar draws. */
const VIEWS: Readonly<Record<string, CalendarView>> = { day: 'timeGridDay', week: 'timeGridWeek', month: 'dayGridMonth' };

/** Read and saved on the way, not a step the person waits on: a failure opens no dialog. */
const quietly = (): HttpContext => new HttpContext().set(BACKGROUND_REQUEST, true);

/** The setting of the width the window has now: a person's wide and narrow screens keep a view each. */
export function viewSetting(): 'viewWide' | 'viewNarrow' {
    return typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches ? 'viewNarrow' : 'viewWide';
}

/**
 * The view the person last chose for a calendar, kept in their settings section `calendar` (`/auth/me/settings/calendar`,
 * keys `viewWide` and `viewNarrow`) and shared with the Workspace. Read with the section's ETag; saved as soon as it is
 * chosen, that one key alone, naming the ETag read (If-Match). A section saved since (412) is read again and the save
 * tried once more. Any other failure is no choice and no notice.
 */
@Injectable({ providedIn: 'root' })
export class CalendarViewChoiceService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly choices = new Subject<{ readonly key: string; readonly view: string }>();

    constructor() {
        this.choices.pipe(concatMap(choice => this.save(choice, true))).subscribe();
    }

    private get url(): string {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return `${base}/auth/me/settings/calendar`;
    }

    /**
     * The view chosen for this width, or null: none was, it is one only the Workspace draws (Agenda), or the settings
     * could not be read. A null is shown as the calendar's own first view and is not saved over the choice.
     */
    read(): Observable<CalendarView | null> {
        const key = viewSetting();
        return this.section().pipe(
            map(({ body }) => {
                const view = (body as Record<string, unknown> | null)?.[key];
                return typeof view === 'string' && Object.hasOwn(VIEWS, view) ? VIEWS[view] : null;
            }),
            catchError(() => of(null)),
        );
    }

    /** The person chose this view: kept for the width the window has now. */
    remember(view: CalendarView): void {
        const word = Object.keys(VIEWS).find(name => VIEWS[name] === view);
        if (word !== undefined) this.choices.next({ key: viewSetting(), view: word });
    }

    private section(): Observable<{ readonly body: unknown; readonly etag: string | null }> {
        return this.http.get<unknown>(this.url, {
            observe: 'response',
            headers: new HttpHeaders({ Accept: 'application/json' }),
            context: quietly(),
        }).pipe(map(answer => ({ body: answer.body, etag: answer.headers.get('ETag') })));
    }

    private save(choice: { readonly key: string; readonly view: string }, mayRetry: boolean): Observable<unknown> {
        return this.section().pipe(
            switchMap(({ etag }) => etag === null || etag === ''
                ? EMPTY
                : this.http.patch<unknown>(this.url, { [choice.key]: choice.view }, {
                    headers: new HttpHeaders({
                        'Content-Type': 'application/merge-patch+json',
                        Accept: 'application/json',
                        'If-Match': etag,
                    }),
                    context: quietly(),
                })),
            catchError((err: unknown) => (mayRetry && err instanceof HttpErrorResponse && err.status === 412
                ? this.save(choice, false)
                : EMPTY)),
        );
    }
}
