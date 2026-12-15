import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ModalComponent } from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';

export interface DeleteUserDialogData {
    readonly userId:       string;
    readonly accountLabel: string;
}

/** The longest reason the server keeps. */
export const DELETE_REASON_MAX = 500;

/**
 * Deleting an account asks why. The reason outlives the account, so it says why and never who: no name, address or
 * other personal data. Delete is offered once a reason is written; a refusal from the server is said under the field.
 */
@Component({
    selector: 'app-delete-user-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent],
    template: `
        <app-modal [title]="'Delete ' + data.accountLabel" [width]="520">
            <label class="cms-label" for="dud-reason">Why is the account deleted?</label>
            <textarea id="dud-reason" class="cms-input dud-reason" rows="3" data-test="delete-user-reason"
                      [attr.maxlength]="max" [value]="reason()" (input)="reason.set($any($event.target).value)"
                      aria-describedby="dud-hint"></textarea>
            <div class="cms-field-hint" id="dud-hint">
                Say why, not who: no name, address or other personal data. At most {{ max }} characters.
                <span class="dud-count">{{ reason().length }} of {{ max }}</span>
            </div>
            @if (refusal(); as words) {
                <div class="cms-field-error" role="alert" data-test="delete-user-refusal">{{ words }}</div>
            }
            <div class="dud-actions">
                <button type="button" class="cms-btn" (click)="dialogRef.close(false)">Cancel</button>
                <button type="button" class="cms-btn cms-btn-danger" data-test="delete-user-confirm"
                        [disabled]="!ready() || busy()" (click)="submit()">Delete</button>
            </div>
        </app-modal>
    `,
    styles: [`
        .dud-reason { width: 100%; resize: vertical; }
        .dud-count { float: right; }
        .dud-actions { display: flex; justify-content: flex-end; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-4, 16px); }
    `],
})
export class DeleteUserDialogComponent {
    private readonly identityApi = inject(IdentityApiService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly destroyRef  = inject(DestroyRef);
    readonly dialogRef           = inject(DialogRef<boolean>);
    readonly data                = inject<DeleteUserDialogData>(DIALOG_DATA);

    protected readonly max     = DELETE_REASON_MAX;
    protected readonly reason  = signal('');
    protected readonly busy    = signal(false);
    protected readonly refusal = signal<string | null>(null);
    protected readonly ready   = computed(() => {
        const r = this.reason().trim();
        return r !== '' && r.length <= DELETE_REASON_MAX;
    });

    protected submit(): void {
        if (!this.ready()) {
            return;
        }
        this.busy.set(true);
        this.refusal.set(null);
        this.identityApi.deleteUser(this.data.userId, this.reason().trim())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => this.dialogRef.close(true),
                error: (err: unknown) => {
                    this.busy.set(false);
                    this.refusal.set(this.errors.humanize(err));
                },
            });
    }
}
