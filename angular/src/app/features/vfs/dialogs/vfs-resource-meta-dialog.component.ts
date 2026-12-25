import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { HttpClient } from '@angular/common/http';
import { AppConfigState } from '@coolms/core-angular';
import { VfsNodeDto } from '@coolms/ui-angular';
import { Store } from '@ngxs/store';
import { catchError, map, of } from 'rxjs';

/** The methods of a route as its node keeps them; none where the answer names none. */
function methodsOf(node: { extras?: unknown }): string[] {
    const methods = (node.extras as { http_methods?: unknown } | null | undefined)?.http_methods;

    return Array.isArray(methods) ? methods.filter((one): one is string => typeof one === 'string') : [];
}

/**
 * What a route is: its address, its description and the methods it answers. Nothing is typed here: the server writes
 * all of it from the routes themselves.
 */
@Component({
    selector: 'app-vfs-resource-meta-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="cms-dialog" style="min-width: 380px; max-width: 480px">

            <div class="cms-dialog-header">
                <i class="bi bi-link-45deg" style="color: var(--cms-text-muted)"></i>
                <span style="flex:1">{{ node.name }}</span>
                <button type="button" class="cms-dialog-close" (click)="close()" title="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>

            <div class="cms-dialog-body" style="display:flex;flex-direction:column;gap:16px">

                <div>
                    <div class="rmd-label">Path</div>
                    <div class="rmd-value rmd-mono">{{ node.path }}</div>
                </div>

                @if (node.description) {
                    <div>
                        <div class="rmd-label">Description</div>
                        <div class="rmd-value">{{ node.description }}</div>
                    </div>
                }

                @if (methods().length > 0) {
                    <div>
                        <div class="rmd-label">Methods</div>
                        <div class="rmd-chips">
                            @for (method of methods(); track method) {
                                <span class="rmd-chip">{{ method }}</span>
                            }
                        </div>
                    </div>
                }

            </div>

            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn" (click)="close()">Close</button>
            </div>
        </div>
    `,
    styles: [`
        .rmd-label {
            display: block;
            font-size: .78rem;
            font-weight: 600;
            color: var(--cms-text-muted, #4b5563);
            margin-bottom: 4px;
            text-transform: uppercase;
            letter-spacing: .04em;
        }
        .rmd-value {
            font-size: .875rem;
            color: var(--cms-text, #111827);
            overflow-wrap: anywhere;
            background: var(--cms-surface, #ffffff);
            border: 1px solid var(--cms-border, #e5e7eb);
            border-radius: var(--cms-radius, 6px);
            padding: 6px 10px;
        }
        .rmd-mono { font-family: var(--cms-font-mono, monospace); }
        .rmd-chips {
            display: flex;
            gap: 6px;
            flex-wrap: wrap;
        }
        .rmd-chip {
            display: inline-block;
            padding: 3px 10px;
            border-radius: 999px;
            background: var(--cms-border-light);
            color: var(--cms-text-secondary);
            font-size: .75rem;
            font-weight: 600;
            letter-spacing: .03em;
        }
    `],
})
export class VfsResourceMetaDialogComponent {
    readonly node = inject<{ node: VfsNodeDto }>(DIALOG_DATA).node;

    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly apiBase   = inject(Store).selectSnapshot(AppConfigState.manifest)?.apiBase ?? '';

    /** Asked of the node itself: a listing leaves them out. Without an answer the window does without them. */
    protected readonly methods = toSignal(
        inject(HttpClient)
            .get<{ extras?: unknown }>(`${this.apiBase}/vfs/files`, { params: { path: this.node.path } })
            .pipe(map(methodsOf), catchError(() => of<string[]>([]))),
        { initialValue: [] as string[] },
    );

    close(): void {
        this.dialogRef.close();
    }
}
