import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    OnInit,
    signal,
    ViewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    DateTimeFormatService,
    DynamicFormComponent,
    ElevationRequiredComponent,
    ToastService,
} from '@coolms/ui-angular';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { forkJoin } from 'rxjs';
import { IdentityApiService } from './identity-api.service';
import { CreateUserDto, IdentityUserDto } from './identity.types';
import { AppConfigState, CmsLoaderComponent, ErrorHandlerService, isElevationRefusal } from '@coolms/core-angular';
import { UserDeletionPanelComponent } from './user-deletion-panel.component';

/** The memberships field's value; a plain list of ids (the older relation field) reads as no primary chosen. */
function membershipsOf(v: unknown): { groupIds: readonly string[]; primaryGroupId: string | null } {
    if (Array.isArray(v)) return { groupIds: v.filter((x): x is string => typeof x === 'string'), primaryGroupId: null };
    if (v !== null && typeof v === 'object') {
        const o = v as { groupIds?: unknown; primaryGroupId?: unknown };
        return {
            groupIds: Array.isArray(o.groupIds) ? o.groupIds.filter((x): x is string => typeof x === 'string') : [],
            primaryGroupId: typeof o.primaryGroupId === 'string' ? o.primaryGroupId : null,
        };
    }
    return { groupIds: [], primaryGroupId: null };
}

interface UserEditDialogData {
    readonly userId?:       string;
    readonly triggerIcon?:  string;
    readonly triggerLabel?: string;
}

@Component({
    selector: 'app-user-edit-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CmsLoaderComponent, DynamicFormComponent, ElevationRequiredComponent, UserDeletionPanelComponent],
    template: `
        <div class="cms-dialog ued-dialog">
            <div class="cms-dialog-header">
                <span>
                    <i class="bi bi-{{ triggerIcon }} me-1"></i>
                    {{ triggerLabel }}
                    @if (user()) {
                        <span class="text-muted fw-normal"> &mdash; {{ user()!.fullName || user()!.identifier }}</span>
                    }
                </span>
                <button class="cms-dialog-close" (click)="close()">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>

            @if (loadingUser()) {
                <div class="ued-loading-user">
                    <cms-loader [inline]="true" />
                </div>
            } @else if (elevationRequired()) {
                <!-- The account is people's data, read in an elevated session only: refused for want of elevation,
                     the Elevate state stands in place of the form, and the account is read again after it. -->
                <div class="cms-dialog-body ued-body">
                    <cms-elevation-required data-test="user-elevation-required" (elevated)="loadUser()" />
                </div>
            } @else if (loadFailure() !== null) {
                <!-- Not read: the reason stays in the body with Retry, and no form is shown over an account never
                     read. -->
                <div class="cms-dialog-body ued-body">
                    <div class="cms-field-hint" data-test="user-not-read">
                        Failed to load user. {{ loadFailureText() }}
                    </div>
                    <div class="mt-2">
                        <button type="button" class="cms-btn cms-btn-sm" (click)="loadUser()">
                            <i class="bi bi-arrow-clockwise"></i> Retry
                        </button>
                    </div>
                </div>
            } @else {
                <div class="cms-dialog-body ued-body">
                    <app-dynamic-form
                        #dynamicForm
                        [formId]="formId"
                        [context]="isCreateMode ? 'create' : 'edit'"
                        [initialValue]="isCreateMode ? createInitialValue : editInitialValue()"
                        [submitLabel]="isCreateMode ? 'Create' : 'Save'"
                        (submitted)="onSubmit($event)"
                        (cancelled)="close()" />

                    <!-- Level two of "Legal holds": the pending deletion and the
                         holds of this one person, with cancel / place / release. Edit mode only. -->
                    @if (!isCreateMode && user(); as u) {
                        <div class="ued-deletion">
                            <app-user-deletion-panel
                                [userId]="u.id"
                                [accountLabel]="u.fullName || u.identifier"
                                (changed)="deletionChanged = true" />
                        </div>
                    }
                </div>
            }
        </div>
    `,
    styles: [`
        :host { display: block; }
        .ued-dialog { width: 520px; max-height: 90vh; display: flex; flex-direction: column; }
        .ued-loading-user { display: flex; justify-content: center; align-items: center; padding: 60px; }
        .ued-body { overflow-y: auto; flex: 1; padding: 20px; }
        .ued-deletion { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--cms-border, #e5e7eb); }
    `],
})
export class UserEditDialogComponent implements OnInit, AfterViewInit {
    @ViewChild('dynamicForm') dynamicForm!: DynamicFormComponent;

    private readonly dialogRef  = inject(DialogRef);
    private readonly dialogData = inject(DIALOG_DATA) as UserEditDialogData;
    private readonly identityApi = inject(IdentityApiService);
    private readonly toast      = inject(ToastService);
    private readonly errors     = inject(ErrorHandlerService);
    private readonly store      = inject(Store);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dtf        = inject(DateTimeFormatService);
    /** The dialog's element; absent only where the dialog is built without a view (its specs build it directly). */
    private readonly host       = inject<ElementRef<HTMLElement>>(ElementRef, { optional: true });

    readonly isCreateMode = !this.dialogData.userId;

    readonly triggerIcon  = this.dialogData.triggerIcon  ?? (this.isCreateMode ? 'person-plus-fill' : 'person-fill');
    readonly triggerLabel = this.dialogData.triggerLabel ?? (this.isCreateMode ? 'New User'         : 'Edit User');

    readonly user        = signal<IdentityUserDto | null>(null);
    readonly loadingUser = signal(true);
    /** The account was refused for want of elevation: the Elevate state stands in place of the form. */
    readonly elevationRequired = signal(false);
    /** Why the account could not be read (any refusal but elevation); null once it was. */
    readonly loadFailure = signal<unknown>(null);
    readonly loadFailureText = computed(() => {
        const failure = this.loadFailure();
        return failure === null ? '' : this.errors.humanize(failure);
    });
    readonly saving      = signal(false);

    readonly formId = this.store.selectSnapshot(AppConfigState.manifest)
        ?.auth?.userFormId ?? 'identity:user';

    readonly createInitialValue = {
        identifier: '',
        password:   '',
        firstName:  '',
        lastName:   '',
        isActive:   true,
    };

    readonly editInitialValue = computed(() => {
        const u = this.user();
        if (!u) return {};
        return {
            identifiersDisplay: u.identifiers
                .map(i => `${i.type}: ${i.value}${i.isPrimary ? ' (primary)' : ''}`)
                .join(', '),
            firstName:        u.firstName ?? '',
            lastName:         u.lastName  ?? '',
            isActive:         u.isActive,
            lastLoginDisplay: u.lastLoginAt
                ? this.dtf.dateTime(u.lastLoginAt)
                : 'Never',
            createdAtDisplay: u.createdAt
                ? this.dtf.date(u.createdAt)
                : '',
            // The memberships field: the groups, and which one is primary (chosen explicitly there).
            groups:           { groupIds: u.groups.map(g => g.id), primaryGroupId: u.primaryGroup?.id ?? null },
        };
    });

    /**
     * The first place to type or choose, once the form has drawn it: New User's first field (Email / Username), Edit
     * User's first tab. Never the close button. The form arrives after the dialog opens (its definition is read), so the
     * dialog watches its own content until that place appears, and stops watching then, or when it closes.
     */
    static readonly FIRST_FIELD = 'app-dynamic-form input:not([type=hidden]), app-dynamic-form select, app-dynamic-form textarea';
    static readonly FIRST_TAB = 'app-dynamic-form .form-tabs__btn';

    ngAfterViewInit(): void {
        const root = this.host?.nativeElement;
        if (root === undefined) return;
        const target = this.isCreateMode ? UserEditDialogComponent.FIRST_FIELD : UserEditDialogComponent.FIRST_TAB;
        const tryFocus = (): boolean => {
            const el = root.querySelector<HTMLElement>(target);
            if (el === null) return false;
            el.focus();
            return true;
        };
        if (tryFocus()) return;
        const watch = new MutationObserver(() => { if (tryFocus()) watch.disconnect(); });
        watch.observe(root, { childList: true, subtree: true });
        this.destroyRef.onDestroy(() => watch.disconnect());
    }

    ngOnInit(): void {
        if (this.isCreateMode) {
            this.loadingUser.set(false);
            return;
        }

        this.loadUser();
    }

    /** The account read, the first time, from Retry, or again after the session was elevated. */
    loadUser(): void {
        this.loadingUser.set(true);
        this.elevationRequired.set(false);
        this.loadFailure.set(null);
        this.identityApi.getUser(this.dialogData.userId!)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: fullUser => {
                    this.user.set(fullUser);
                    this.loadingUser.set(false);
                },
                error: (err: unknown) => {
                    this.loadingUser.set(false);
                    if (isElevationRefusal(err)) {
                        this.elevationRequired.set(true);
                    } else {
                        this.loadFailure.set(err);
                    }
                },
            });
    }

    onSubmit(value: Record<string, unknown>): void {
        if (this.isCreateMode) {
            this.onCreateSubmit(value);
        } else {
            this.onEditSubmit(value);
        }
    }

    private onCreateSubmit(value: Record<string, unknown>): void {
        this.saving.set(true);
        const dto: CreateUserDto = {
            identifier: ((value['identifier'] as string) ?? '').trim(),
            password:   (value['password']  as string) ?? '',
            firstName:  (value['firstName'] as string) || null,
            lastName:   (value['lastName']  as string) || null,
            isActive:   (value['isActive']  as boolean) ?? true,
        };
        if (dto.isActive === false) {
            // Asked only while "Account active" is off; the server requires it then.
            dto.deactivatedReason = ((value['deactivatedReason'] as string) ?? '').trim() || null;
        }

        this.identityApi.createUser(dto).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: created => {
                this.toast.success(`User "${created.identifier}" created`);
                this.dialogRef.close(true);
            },
            error: err => {
                this.saving.set(false);
                this.dynamicForm.setServerError(this.errors.humanize(err));
            },
        });
    }

    private onEditSubmit(value: Record<string, unknown>): void {
        const u = this.user();
        if (!u) return;
        this.saving.set(true);

        const nextFirstName = (value['firstName'] as string | null | undefined) ?? '';
        const nextLastName  = (value['lastName']  as string | null | undefined) ?? '';
        const nextIsActive  = value['isActive'] as boolean;
        const submitted = membershipsOf(value['groups']);
        const submittedGroupIds = submitted.groupIds;

        const profileChanged =
            nextFirstName !== (u.firstName ?? '') ||
            nextLastName  !== (u.lastName  ?? '');
        const activeChanged  = nextIsActive !== u.isActive;
        const groupsChanged  = this.groupsListChangedFromValue(u, submittedGroupIds)
            || (submitted.primaryGroupId !== null && submitted.primaryGroupId !== (u.primaryGroup?.id ?? null));

        const ops: Array<ReturnType<typeof this.identityApi.updateUser | typeof this.identityApi.assignUserGroups>> = [];

        if (profileChanged || activeChanged) {
            ops.push(this.identityApi.updateUser(u.id, {
                firstName: nextFirstName || null,
                lastName:  nextLastName  || null,
                isActive:  nextIsActive,
                // Made inactive here: why, as the field asked (shown only while "Account active" is off).
                ...(activeChanged && !nextIsActive
                    ? { deactivatedReason: ((value['deactivatedReason'] as string) ?? '').trim() || null }
                    : {}),
            }));
        }

        if (groupsChanged) {
            ops.push(this.identityApi.assignUserGroups(u.id, [...submittedGroupIds], submitted.primaryGroupId));
        }

        if (ops.length === 0) {
            this.dialogRef.close(true);
            return;
        }

        forkJoin(ops).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.toast.success('User updated');
                this.dialogRef.close(true);
            },
            error: err => {
                this.saving.set(false);
                this.dynamicForm.setServerError(this.errors.humanize(err));
            },
        });
    }

    /** A cancel, a hold or a release happened in the panel: the list behind the dialog reloads on close. */
    deletionChanged = false;

    close(): void { this.dialogRef.close(this.deletionChanged ? true : null); }

    private groupsListChangedFromValue(u: IdentityUserDto, submitted: readonly string[]): boolean {
        const original = new Set(u.groups.map(g => g.id));
        if (original.size !== submitted.length) return true;
        for (const id of submitted) {
            if (!original.has(id)) return true;
        }
        return false;
    }
}
