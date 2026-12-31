import { HttpClient, HttpContext, HttpErrorResponse, type HttpResponse } from '@angular/common/http';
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
 *
 * Asked for as plain JSON: in the server's own choice of form the section's keys are lost, and the bar would read as closed.
 * The same section keeps the conversation opened last, so it is often saved between the read and the choice: a save that
 * names a version gone by (412) reads the new one and is tried once more, with what the bar is by then.
 */
@Injectable({ providedIn: 'root' })
export class ChatFormatBar {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private version: string | null = null;
    private reading: Promise<boolean> | null = null;
    private pressed = false;

    /** Whether the bar is open now. */
    readonly open = signal(false);

    /** Reads the person's setting once; later calls answer the same read. A bar pressed before the answer stays as pressed. */
    read(): Promise<boolean> {
        this.reading ??= (async () => {
            try {
                const answer = await this.section();
                this.version = answer.headers.get('ETag');
                if (!this.pressed) this.open.set(formatBarOpen(answer.body));
            } catch {
                // Not served or not readable: closed, as for a person who never opened it.
            }
            return this.open();
        })();
        return this.reading;
    }

    /** Opens a closed bar and closes an open one, then keeps the choice for the person's other clients. */
    async toggle(): Promise<void> {
        this.pressed = true;
        this.open.update(open => !open);
        await this.reading;
        try {
            await this.save();
        } catch (refused) {
            if (!(refused instanceof HttpErrorResponse) || refused.status !== 412) return;
            try {
                this.version = (await this.section()).headers.get('ETag');
                await this.save();
            } catch {
                // Kept for this visit only.
            }
        }
    }

    private async save(): Promise<void> {
        const answer = await firstValueFrom(this.http.patch<unknown>(this.address(), { [KEY]: this.open() }, {
            observe: 'response',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/merge-patch+json',
                ...(this.version ? { 'If-Match': this.version } : {}),
            },
            context: quietly(),
        }));
        this.version = answer.headers.get('ETag') ?? this.version;
    }

    private section(): Promise<HttpResponse<unknown>> {
        return firstValueFrom(this.http.get<unknown>(this.address(), {
            observe: 'response', headers: { Accept: 'application/json' }, context: quietly(),
        }));
    }

    private address(): string {
        const base = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return `${base}/auth/me/settings/${SECTION}`;
    }
}
