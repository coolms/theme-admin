import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';
import { AppConfigState, BACKGROUND_REQUEST } from '@coolms/core-angular';
import { CHAT_FORMAT_BAR_SETTING } from '@coolms/editor-client/chat-input';

/** The person settings section and key of the setting, as @coolms/editor-client names it ("chat.formatBar"). */
const SECTION = CHAT_FORMAT_BAR_SETTING.slice(0, CHAT_FORMAT_BAR_SETTING.indexOf('.'));
const KEY = CHAT_FORMAT_BAR_SETTING.slice(SECTION.length + 1);

/** Read and saved on the way, not a step the person waits on: a failure opens no dialog. */
const quietly = (): HttpContext => new HttpContext().set(BACKGROUND_REQUEST, true);

/** Whether a read of the section says the bar is open: only `true` opens it. */
export function formatBarOpen(body: unknown): boolean {
    return (body as Record<string, unknown> | null | undefined)?.[KEY] === true;
}

/**
 * Whether the chat's formatting bar (Aa) is open, kept once per person for every client in their settings
 * (`/auth/me/settings/chat`, key `formatBar`). Closed until read. Where the setting cannot be read or saved, the choice
 * holds for this visit only and nothing is said: the bar is no reason to stop the person writing.
 */
@Injectable({ providedIn: 'root' })
export class ChatFormatBar {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private version: string | null = null;
    private reading: Promise<boolean> | null = null;

    /** Whether the bar is open now. */
    readonly open = signal(false);

    /** Reads the person's setting once; later calls answer the same read. */
    read(): Promise<boolean> {
        this.reading ??= (async () => {
            try {
                const answer = await firstValueFrom(this.http.get<unknown>(this.address(), { observe: 'response', context: quietly() }));
                this.version = answer.headers.get('ETag');
                this.open.set(formatBarOpen(answer.body));
            } catch {
                // Not served or not readable: closed, as for a person who never opened it.
            }
            return this.open();
        })();
        return this.reading;
    }

    /** Opens a closed bar and closes an open one, then keeps the choice for the person's other clients. */
    async toggle(): Promise<void> {
        const next = !this.open();
        this.open.set(next);
        try {
            const answer = await firstValueFrom(this.http.patch<unknown>(this.address(), { [KEY]: next }, {
                observe: 'response',
                headers: { 'Content-Type': 'application/merge-patch+json', ...(this.version ? { 'If-Match': this.version } : {}) },
                context: quietly(),
            }));
            this.version = answer.headers.get('ETag') ?? this.version;
        } catch {
            // Kept for this visit only.
        }
    }

    private address(): string {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return `${base}/auth/me/settings/${SECTION}`;
    }
}
