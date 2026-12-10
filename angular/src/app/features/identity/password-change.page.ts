import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Store } from '@ngxs/store';
import { AppConfigState, ErrorHandlerService, PASSWORD_CHANGE_FORM, PasswordChangeGate, safeNext } from '@coolms/core-angular';
import { DynamicFormComponent } from '@coolms/ui-angular';

import { SignOutService } from '../../shell/sign-out.service';

/** One violation as the server's validation problem gives it. */
interface Violation {
    readonly propertyPath?: unknown;
    readonly message?: unknown;
}

/**
 * The password change: the server's declared form (identity.password_change) drawn in the admin's sign-in look, with
 * the policy hint and every error in the server's words. Reached when the account must change its password first (the
 * sign-in's answer, or the declared refusal of any call), or by a signed-in person changing their own. On success the
 * same sign-in is whole again, so the person goes on to the page they were going to (`next`, a path inside the admin).
 */
@Component({
    selector: 'app-password-change-page',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DynamicFormComponent],
    template: `
        <div class="pwc">
            <div class="card shadow-sm pwc__card">
                <div class="card-body p-4">
                    <!-- Every word of the form is the server's: its group's name and description, the fields, the
                         policy hint, the submit button (its declared actions). -->
                    @if (notice(); as said) {
                        <div class="alert alert-danger py-2 small" role="alert">{{ said }}</div>
                    }
                    <app-dynamic-form #form [formId]="formId" [declaredActions]="true" [submitDisabled]="form.saving()"
                                      (submitted)="change($event)" />
                    @if (required()) {
                        <button type="button" class="cms-btn cms-btn-link pwc__aside" data-test="sign-out" (click)="leave()">Sign out</button>
                    } @else {
                        <button type="button" class="cms-btn cms-btn-link pwc__aside" data-test="back" (click)="leave()">Cancel</button>
                    }
                </div>
            </div>
        </div>
    `,
    styles: [`
        :host { display: block; }
        .pwc {
            display: flex; align-items: center; justify-content: center; min-height: 100vh;
            padding: 16px; background: var(--cms-surface-alt, var(--cms-surface));
        }
        .pwc__card { width: 100%; max-width: 400px; }
        .pwc__aside { margin-top: 8px; padding-left: 0; }
    `],
})
export class PasswordChangePage {
    @ViewChild('form') form?: DynamicFormComponent;

    private readonly gate = inject(PasswordChangeGate);
    private readonly cdr = inject(ChangeDetectorRef);
    /** Whether the change is still required: the only way out is then to sign out. */
    protected readonly required = computed(() => this.gate.required());
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly router = inject(Router);
    private readonly errors = inject(ErrorHandlerService);
    private readonly signOut = inject(SignOutService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly next = safeNext(inject(ActivatedRoute).snapshot.queryParamMap.get('next'));

    readonly formId = PASSWORD_CHANGE_FORM;
    /** What the server said that belongs to no field (too many tries, a fault), in its words. */
    readonly notice = signal<string | null>(null);

    change(value: Record<string, unknown>): void {
        this.notice.set(null);
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        const body = { currentPassword: value['currentPassword'] ?? '', newPassword: value['newPassword'] ?? '' };
        this.http.post<{ passwordChangeRequired?: boolean }>(`${apiBase}/auth/password-change`, body)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.form?.resetSaving();
                    this.gate.clear();
                    this.cdr.markForCheck();
                    void this.router.navigateByUrl(this.next);
                },
                error: (err: unknown) => this.refused(err),
            });
    }

    /** While the change is required there is nowhere else to go: signing out is the way out. Otherwise, back. */
    leave(): void {
        if (this.gate.required()) {
            this.signOut.signOut().subscribe();
            return;
        }
        void this.router.navigateByUrl(this.next);
    }

    /** A refusal: each violation on its field, in the server's words; anything else above the form, in its words. */
    private refused(err: unknown): void {
        const violations = err instanceof HttpErrorResponse && err.status === 422 && typeof err.error === 'object' && err.error !== null
            ? (err.error as { violations?: unknown }).violations
            : undefined;
        let placed = false;
        if (Array.isArray(violations)) {
            for (const v of violations as Violation[]) {
                const control = typeof v.propertyPath === 'string' ? this.form?.getControl(v.propertyPath) : null;
                if (control && typeof v.message === 'string' && v.message.trim() !== '') {
                    control.setErrors({ server: v.message.trim() });
                    control.markAsTouched();
                    placed = true;
                }
            }
        }
        this.form?.resetSaving();
        if (!placed) {
            this.notice.set(this.errors.humanize(err));
        }
    }
}
