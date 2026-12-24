import {
    ChangeDetectionStrategy,
    Component,
    inject,
    signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastService, VfsNodeDto } from '@coolms/ui-angular';
import { failureWords } from '../../../shared/failure-words';
import { HttpClient } from '@angular/common/http';
import { DialogRef, DIALOG_DATA } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { AppConfigState, CmsLoaderComponent, ElevationService } from '@coolms/core-angular';
import { keepsWhatIsTyped } from '../../../shared/keeps-what-is-typed';

const HTTP_METHODS = ['GET', 'POST', 'PATCH', 'DELETE'] as const;

@Component({
    selector: 'app-vfs-resource-meta-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CmsLoaderComponent, FormsModule],
    template: `
        <div class="cms-dialog" style="min-width: 380px; max-width: 480px">

            <div class="cms-dialog-header">
                <i class="bi bi-link-45deg" style="color: var(--cms-text-muted)"></i>
                <span style="flex:1">{{ node.name }}</span>
                <button type="button" class="cms-dialog-close" (click)="cancel()" title="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>

            <div class="cms-dialog-body" style="display:flex;flex-direction:column;gap:16px">

                <div>
                    <label class="rmd-label" for="rmd-path">Path</label>
                    <div class="rmd-readonly-value">{{ node.path }}</div>
                </div>

                <div>
                    <label class="rmd-label" for="rmd-description">Description</label>
                    <textarea id="rmd-description"
                              class="rmd-textarea cms-field"
                              rows="3"
                              placeholder="Brief description of this resource endpoint…"
                              [(ngModel)]="description"></textarea>
                </div>

                <div>
                    <div class="rmd-label">Supported methods <span class="rmd-hint">(informational)</span></div>
                    <div class="rmd-chips">
                        @for (m of httpMethods; track m) {
                            <span class="rmd-chip">{{ m }}</span>
                        }
                    </div>
                </div>

            </div>

            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn" (click)="cancel()" [disabled]="saving()">Cancel</button>
                <!-- Not disabled on the write flag (the client keeps no decider): a flag
                     that says no makes Save ask for elevation, not go dead. -->
                <button type="button" class="cms-btn cms-btn-primary" (click)="save()" [disabled]="saving()"
                        [title]="node.permissions.write ? '' : 'Read-only for you: Save asks for your password first'">
                    @if (saving()) {
                        <cms-loader [inline]="true" />
                    }
                    Save
                </button>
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
        .rmd-hint {
            font-weight: 400;
            text-transform: none;
            letter-spacing: 0;
        }
        .rmd-readonly-value {
            font-size: .875rem;
            color: var(--cms-text, #111827);
            font-family: var(--cms-font-mono, monospace);
            background: var(--cms-surface, #ffffff);
            border: 1px solid var(--cms-border, #e5e7eb);
            border-radius: var(--cms-radius, 6px);
            padding: 6px 10px;
        }
        .rmd-textarea {
            width: 100%;
            border: 1px solid var(--cms-border, #e5e7eb);
            border-radius: var(--cms-radius, 6px);
            padding: 8px 10px;
            font-size: .875rem;
            color: var(--cms-text, #111827);
            resize: vertical;
            outline: none;
            box-sizing: border-box;
        }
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
    readonly dialogRef = keepsWhatIsTyped(inject<DialogRef<void>>(DialogRef));
    readonly node      = inject<{ node: VfsNodeDto }>(DIALOG_DATA).node;

    private readonly http      = inject(HttpClient);
    private readonly store     = inject(Store);
    private readonly elevation = inject(ElevationService);
    private readonly toast     = inject(ToastService);

    readonly httpMethods = HTTP_METHODS;

    description = this.node.description ?? '';
    saving      = signal(false);

    save(): void {
        if (this.saving()) return;

        // The flag said read-only: offer elevation rather than a dead button
        // (the control stays live). The flag is the server's reading at listing
        // time; on a grant the PATCH asks the server again, which decides.
        if (!this.node.permissions.write) {
            this.elevation.offerFor().subscribe(granted => { if (granted) this.write(); });
            return;
        }

        this.write();
    }

    private write(): void {
        this.saving.set(true);

        const baseUrl = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '';
        // `/vfs/nodes/description` is an API-Platform `Patch` op, so it accepts
        // ONLY `application/merge-patch+json` (the global config sets no
        // `patch_formats`); a plain `application/json` body is rejected 415.
        this.http.patch(`${baseUrl}/vfs/nodes/description`, {
            path:        this.node.path,
            description: this.description,
        }, {
            headers: { 'Content-Type': 'application/merge-patch+json' },
        }).subscribe({
            next:  () => { this.saving.set(false); this.dialogRef.close(); },
            error: (err: unknown) => { this.saving.set(false); this.toast.error(failureWords(err)); },
        });
    }

    cancel(): void {
        this.dialogRef.close();
    }
}
