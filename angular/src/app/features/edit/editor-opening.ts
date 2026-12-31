import { HttpClient } from '@angular/common/http';
import { Injectable, InjectionToken, inject, type Type } from '@angular/core';
import { Store } from '@ngxs/store';
import { firstValueFrom } from 'rxjs';
import { AppConfigState } from '@coolms/core-angular';
import type { EditorOpening } from '@coolms/ui-angular';

/** An editor kind as the person's settings name it, and where it opens when the person chose nothing. */
export interface EditorKind {
    readonly kind: string;
    readonly opening: EditorOpening;
}

/**
 * Each hosted editor's kind and its own default opening: a document and a workbook in the page's content area, where
 * they are worked on beside the admin; a picture, a diagram and a text file in a window over it. Filled in by the page
 * (the editors are imported there).
 */
export const EDITOR_KINDS = new InjectionToken<ReadonlyMap<Type<unknown> | (() => Promise<Type<unknown>>), EditorKind>>('EDITOR_KINDS');

/** Where an editor opens: the person's own choice for its kind, else the kind's default. */
export function openingOf(kind: EditorKind, chosen: Readonly<Record<string, unknown>>): EditorOpening {
    const own = chosen[kind.kind];
    return own === 'window' || own === 'content' ? own : kind.opening;
}

/**
 * The person's choice per editor kind, in their settings (`/auth/me/settings/editors`, key `opening`). Read once; a
 * choice is kept for the person's next opening. Where the settings cannot be read or saved, the choice holds for this
 * visit only and nothing is said: where an editor opens is no reason to stop the person's work.
 *
 * Asked for as plain JSON: in the server's own choice of form the section's keys are lost, and no choice would be found.
 */
@Injectable({ providedIn: 'root' })
export class EditorOpenings {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private chosen: Record<string, unknown> | null = null;
    private version: string | null = null;

    async read(): Promise<Readonly<Record<string, unknown>>> {
        if (this.chosen !== null) return this.chosen;
        try {
            const answer = await firstValueFrom(this.http.get<{ opening?: unknown }>(this.address(), {
                observe: 'response', headers: { Accept: 'application/json' },
            }));
            const opening = answer.body?.opening;
            this.chosen = opening !== null && typeof opening === 'object' && !Array.isArray(opening) ? { ...(opening as Record<string, unknown>) } : {};
            this.version = answer.headers.get('ETag');
        } catch {
            this.chosen = {};
        }
        return this.chosen;
    }

    async choose(kind: string, opening: EditorOpening): Promise<void> {
        const chosen = { ...(await this.read()), [kind]: opening };
        this.chosen = chosen;
        try {
            const answer = await firstValueFrom(this.http.patch<unknown>(this.address(), { opening: chosen }, {
                observe: 'response',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/merge-patch+json',
                    ...(this.version ? { 'If-Match': this.version } : {}),
                },
            }));
            this.version = answer.headers.get('ETag') ?? this.version;
        } catch {
            this.version = null;
        }
    }

    private address(): string {
        return `${this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1'}/auth/me/settings/editors`;
    }
}
