import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    OnInit,
    signal,
    type TemplateRef,
    ViewChild,
    viewChild,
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
import { closesAsItsClose } from '../../shared/closes-as-its-close';
import { forkJoin } from 'rxjs';
import { IdentityApiService } from './identity-api.service';
import { readValue } from './memberships-field.component';
import { CreateUserDto, IdentityUserDto, type MembershipsValue } from './identity.types';
import { AppConfigState, CmsLoaderComponent, ElevatedWindows, ErrorHandlerService, isElevationRefusal } from '@coolms/core-angular';
import { UserDeletionPanelComponent } from './user-deletion-panel.component';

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
        <div class="cms-dialog ued-dialog" [class.cms-dialog--wide]="wide()" [class.cms-dialog--medium]="!wide()" data-test="user-edit-dialog">
            <div class="cms-dialog-header">
                <span>
                    <i class="bi bi-{{ triggerIcon }} me-1"></i>
                    <!-- The colon follows the label directly; the name after it is spaced by the line break. -->
                    {{ user() ? triggerLabel + ':' : triggerLabel }}
                    @if (user()) {
                        <span class="text-muted fw-normal">{{ user()!.fullName || user()!.identifier }}</span>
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
                        [showActions]="false"
                        [tabEnds]="tabEnds()"
                        (formChanged)="dirty.set(true)"
                        (submitted)="onSubmit($event)" />

                    <!-- The pending deletion and this person's legal holds, with cancel / place / release: one section,
                         "Account status", at the end of the Profile tab. Edit mode only. -->
                    <ng-template #accountStatus>
                        @if (!isCreateMode && user(); as u) {
                            <section class="ued-deletion" aria-labelledby="ued-account-status" data-test="account-status">
                                <h3 class="ued-section-title" id="ued-account-status">Account status</h3>
                                <app-user-deletion-panel
                                    [userId]="u.id"
                                    [accountLabel]="u.fullName || u.identifier"
                                    (changed)="deletionChanged = true" />
                            </section>
                        }
                    </ng-template>
                </div>
                <!-- Save and Cancel stay at the dialog's foot, whatever the body scrolls to; Deletion and Legal holds
                     keep their own actions in their section. -->
                <div class="cms-dialog-footer" data-test="user-dialog-footer">
                    <button type="button" class="cms-btn" (click)="close()">Cancel</button>
                    <button type="button" class="cms-btn cms-btn-primary" data-test="user-dialog-save"
                            [disabled]="!canSave()" (click)="form()?.submit()">
                        {{ form()?.saving() ? 'Saving…' : (isCreateMode ? 'Create' : windows.saveLabel()) }}
                    </button>
                </div>
            }
        </div>
    `,
    styles: [`
        :host { display: block; }
        /* Wide enough for the Groups field's two lists side by side; never wider than the screen. */
        /* How wide: the form's server definition says (dialog: wide), drawn by the global cms-dialog--wide; else medium. */
        .ued-dialog { max-height: 90vh; display: flex; flex-direction: column; }
        .ued-loading-user { display: flex; justify-content: center; align-items: center; padding: 60px; }
        .ued-body { overflow-y: auto; flex: 1; min-height: 0; padding: 20px; }
        .ued-deletion { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--cms-border, #e5e7eb); }
        .ued-section-title { margin: 0 0 8px; font-size: var(--cms-font-size-title-sm); font-weight: var(--cms-font-weight-semibold); }
    `],
})
export class UserEditDialogComponent implements OnInit {
    @ViewChild('dynamicForm') dynamicForm!: DynamicFormComponent;
    /** The form, for the footer that saves it: none before it is drawn. */
    protected readonly form = viewChild(DynamicFormComponent);
    /** Whether the rendered form asks for a wide dialog (`dialog` of the form's definition, per context). */
    protected readonly wide = computed(() => (this.form()?.definition() as { dialog?: unknown } | null | undefined)?.dialog === 'wide');
    /** The Account status section, drawn at the end of the Profile tab rather than under every tab. */
    private readonly accountStatus = viewChild<TemplateRef<unknown>>('accountStatus');
    protected readonly tabEnds = computed((): Record<string, TemplateRef<unknown>> => {
        const t = this.accountStatus();
        return t === undefined ? {} : { Profile: t };
    });
    /** Save waits for a form that is drawn, valid and not already saving. */
    protected canSave(): boolean {
        const form = this.form();
        return form !== undefined && form.formGroup().valid && !form.saving();
    }

    private readonly dialogRef  = inject(DialogRef);
    /** The rule for an elevated window: closed with its page when the elevation ends, unless it holds changes. */
    protected readonly windows = inject(ElevatedWindows);
    /** Whether the form holds changes not saved yet. */
    protected readonly dirty = signal(false);
    private readonly dialogData = inject(DIALOG_DATA) as UserEditDialogData;
    private readonly identityApi = inject(IdentityApiService);
    private readonly toast      = inject(ToastService);
    private readonly errors     = inject(ErrorHandlerService);
    private readonly store      = inject(Store);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dtf        = inject(DateTimeFormatService);

    readonly isCreateMode = !this.dialogData.userId;

    readonly triggerIcon  = this.dialogData.triggerIcon  ?? (this.isCreateMode ? 'person-plus-fill' : 'person-fill');
    readonly triggerLabel = this.dialogData.triggerLabel ?? (this.isCreateMode ? 'New user'         : 'Edit user');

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
            rolesDisplay:     u.roles.join(', '),
            isActive:         u.isActive,
            lastLoginDisplay: u.lastLoginAt
                ? this.dtf.dateTime(u.lastLoginAt)
                : 'Never',
            createdAtDisplay: u.createdAt
                ? this.dtf.date(u.createdAt)
                : '',
            groups:           {
                groupIds:       u.groups.map(g => g.id),
                primaryGroupId: u.primaryGroup?.id ?? null,
            } satisfies MembershipsValue,
        };
    });

    constructor() {
        closesAsItsClose(this.dialogRef, () => this.close(), () => this.dirty());
    }

    ngOnInit(): void {
        // An account is read and changed in an elevated session only: the window follows the elevation's end.
        const off = this.windows.register({ dirty: () => this.dirty(), close: () => this.dialogRef.close(this.deletionChanged ? true : null) });
        this.destroyRef.onDestroy(off);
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
        if ('groups' in value) {
            const groups = readValue(value['groups']);
            dto.groupIds = groups.groupIds;
            dto.primaryGroupId = groups.primaryGroupId;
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
        const submittedGroups = readValue(value['groups']);

        const profileChanged =
            nextFirstName !== (u.firstName ?? '') ||
            nextLastName  !== (u.lastName  ?? '');
        const activeChanged  = nextIsActive !== u.isActive;
        const groupsChanged  = this.groupsChangedFromValue(u, submittedGroups);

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
            ops.push(this.identityApi.assignUserGroups(u.id, submittedGroups.groupIds, submittedGroups.primaryGroupId));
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

    /** Close, or Cancel: changes not saved yet are not dropped without asking. */
    close(): void {
        if (this.dirty() && !window.confirm('Discard the changes?')) return;
        this.dialogRef.close(this.deletionChanged ? true : null);
    }

    private groupsChangedFromValue(u: IdentityUserDto, submittedValue: MembershipsValue): boolean {
        if ((u.primaryGroup?.id ?? null) !== submittedValue.primaryGroupId) return true;
        const submitted = submittedValue.groupIds;
        const original = new Set(u.groups.map(g => g.id));
        if (original.size !== submitted.length) return true;
        for (const id of submitted) {
            if (!original.has(id)) return true;
        }
        return false;
    }
}
