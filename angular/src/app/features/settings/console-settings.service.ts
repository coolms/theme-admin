import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AppConfigState, SidebarStateService } from '@coolms/core-angular';
import { type ExplorerViewMode, UserCalendarPreferencesService, type VfsViewMode } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { catchError, map, type Observable, of, tap, timeout, TimeoutError } from 'rxjs';

/** Rows per request when the section cannot be read; what the lists asked for before it was declared. */
const FALLBACK_PAGE_SIZE = 50;

/** How long entering the console, or the next sidebar save, waits on a call that does not answer. */
const NO_ANSWER_MS = 5000;

interface ConsoleKey {
    readonly key: string;
    readonly value: unknown;
    readonly own: unknown;
    readonly locked: boolean;
}

/** The person's choice of a time zone that follows the device. */
const AUTOMATIC_ZONE = 'automatic';

interface DeclaredSection {
    readonly section: string;
    readonly version: string | null;
    readonly keys: ReadonlyArray<ConsoleKey>;
}

/** The zone this device is set to now. */
function deviceZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function versionOf(etag: string | null): string | null {
    const v = (etag ?? '').replace(/^W\//, '').replace(/"/g, '').trim();
    return v === '' ? null : v;
}

/**
 * The person's `console` settings, which theme-admin's theme.yaml declares, read once on entering the console.
 *
 * A page reads `pageSize()` and the view modes as it is built, so the layout route resolves {@link load} first; a read
 * that fails or does not answer leaves the pages as they would be with nothing chosen. What an earlier read held is
 * forgotten first: it may have been another person's.
 *
 * The sidebar's state also stays on the device, so a reload draws it at once. A value the server holds wins over the
 * device's; with none held, the device's differing state is saved once as the first value. A locked key is applied
 * and never written.
 *
 * The time zone: an installation's lock wins, then the person's own choice of a zone; with neither (no choice, or
 * "automatic") the dates here are shown in this device's zone and the server is told it, on entering the console and
 * again when the device's zone has changed by the time the page is shown again. The installation's zone never
 * applies here: it is the server's answer for a person it knows nothing about.
 */
@Injectable({ providedIn: 'root' })
export class ConsoleSettingsService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly sidebar = inject(SidebarStateService);
    private readonly calendarPrefs = inject(UserCalendarPreferencesService);

    private readonly keys = signal<ReadonlyArray<ConsoleKey>>([]);
    private readonly saving = signal(false);
    private version: string | null = null;
    /** Whether the person follows the device's zone (no lock to a zone, no zone of their own). */
    private followsDevice = false;
    /** The zone the server last took for this device; null until one report is answered. */
    private reportedZone: string | null = null;

    constructor() {
        const doc = inject(DOCUMENT);
        const shown = (): void => {
            if ('visible' === doc.visibilityState && this.followsDevice && this.reportedZone !== deviceZone()) {
                this.reportDeviceZone();
            }
        };
        doc.addEventListener('visibilitychange', shown);
        inject(DestroyRef).onDestroy(() => doc.removeEventListener('visibilitychange', shown));
        effect(() => {
            const collapsed = this.sidebar.collapsed();
            const key = this.keys().find(k => 'sidebarCollapsed' === k.key);
            if (undefined === key || key.locked || this.saving() || collapsed === key.value) {
                return;
            }
            untracked(() => this.saveSidebar(collapsed));
        });
    }

    /** Rows per request on a list that pages from the server. */
    pageSize(): number {
        const value = this.valueOf('pageSize');
        return 'number' === typeof value ? value : FALLBACK_PAGE_SIZE;
    }

    /** The person's default on an explorer page; null leaves it to the page's own. */
    explorerView(): ExplorerViewMode | null {
        const value = this.valueOf('viewMode');
        return 'list' === value ? 'details' : 'tiles' === value ? 'large' : null;
    }

    /** The person's default in the file manager; null leaves it to the page's own. */
    vfsView(): VfsViewMode | null {
        const value = this.valueOf('viewMode');
        return 'list' === value ? 'list' : 'tiles' === value ? 'grid' : null;
    }

    /** Never fails: a route waits on it, and a console with no settings still opens. */
    load(): Observable<void> {
        this.keys.set([]);
        this.version = null;
        return this.http.get<ReadonlyArray<DeclaredSection>>(`${this.base}/declared?host=console`, {
            headers: new HttpHeaders({ Accept: 'application/json' }),
        }).pipe(
            timeout(NO_ANSWER_MS),
            tap(sections => {
                this.adopt(sections.find(s => 'console' === s.section));
                this.followDeviceZone(sections.find(s => 'region' === s.section));
            }),
            map(() => undefined),
            catchError(() => of(undefined)),
        );
    }

    private get base(): string {
        const api = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return `${api}/auth/me/settings`;
    }

    private valueOf(key: string): unknown {
        return this.keys().find(k => key === k.key)?.value;
    }

    private adopt(section: DeclaredSection | undefined): void {
        this.version = section?.version ?? null;
        const keys = section?.keys ?? [];
        const key = keys.find(k => 'sidebarCollapsed' === k.key);
        const serverWins = undefined !== key && (key.locked || null !== key.own);
        if (serverWins && this.sidebar.collapsed() !== key.value) {
            this.sidebar.toggle();
        }
        this.keys.set(keys);
    }

    private followDeviceZone(region: DeclaredSection | undefined): void {
        // No time zone setting at all: nothing is known about the person, so the device's.
        const key = region?.keys.find(k => 'timezone' === k.key);
        this.followsDevice = undefined === key || (key.locked
            ? AUTOMATIC_ZONE === key.value
            : null === key.own || AUTOMATIC_ZONE === key.own);
        this.reportedZone = null;
        if (!this.followsDevice) {
            this.calendarPrefs.followDeviceZone(null);
            return;
        }
        this.reportDeviceZone();
    }

    private reportDeviceZone(): void {
        const zone = deviceZone();
        this.calendarPrefs.followDeviceZone(zone);
        // Taken only once answered: a report that failed is sent again the next time the page is shown.
        this.http.put<void>(`${this.base.replace(/\/settings$/, '')}/device-timezone`, { timezone: zone }, {
            headers: new HttpHeaders({ Accept: 'application/json' }),
        }).pipe(timeout(NO_ANSWER_MS), map(() => true), catchError(() => of(false))).subscribe(taken => {
            if (taken && this.followsDevice) {
                this.reportedZone = zone;
            }
        });
    }

    private saveSidebar(collapsed: boolean): void {
        if (null === this.version) {
            this.heldOnThisDevice(collapsed);
            return;
        }
        this.saving.set(true);
        this.http.patch<unknown>(`${this.base}/console`, { sidebarCollapsed: collapsed }, {
            observe: 'response',
            headers: new HttpHeaders({
                'Content-Type': 'application/merge-patch+json',
                Accept: 'application/json',
                'If-Match': `"${this.version}"`,
            }),
        }).pipe(timeout(NO_ANSWER_MS)).subscribe({
            next: response => {
                this.version = versionOf(response.headers.get('ETag'));
                this.heldOnThisDevice(collapsed);
                this.saving.set(false);
            },
            error: (err: unknown) => {
                if (err instanceof TimeoutError || (err instanceof HttpErrorResponse && 412 === err.status)) {
                    // Saved on another device since this one read it, or this save may have gone through unanswered:
                    // what the server holds stands.
                    this.load().subscribe(() => this.saving.set(false));
                    return;
                }
                this.heldOnThisDevice(collapsed);
                this.saving.set(false);
            },
        });
    }

    /** What the next comparison is made against: a save that failed is not tried again until the next change. */
    private heldOnThisDevice(collapsed: boolean): void {
        this.keys.update(keys => keys.map(k => 'sidebarCollapsed' === k.key ? { ...k, value: collapsed } : k));
    }
}
