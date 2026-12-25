import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ModalComponent, ToastService } from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';
import type { GroupPresetDto, GroupPresetInput, InvitationSpaceDto } from './identity.types';
import { keepsWhatIsTyped } from '../../shared/keeps-what-is-typed';

/** A preset to edit, or none for a new one. */
export interface GroupPresetDialogData {
    readonly preset: GroupPresetDto | null;
    /** For a new preset: the groups it starts with (an invitation's ticks saved as a preset). */
    readonly groupIds?: readonly string[];
}

/**
 * A group preset, made or changed: its name, a line on what it is for, and the groups it ticks in an invitation. The
 * groups are offered as the invitation offers them (by space and module), so a preset can only hold what an
 * invitation may give; a group the server refuses comes back as a problem naming it. Writing is an elevated act: the
 * interceptor prompts and re-sends, and the dialog closes on success only.
 */
@Component({
    selector: 'app-group-preset-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent],
    template: `
        <app-modal [title]="data.preset ? 'Edit preset' : 'New preset'" [width]="560">
            <form class="gpd" data-test="group-preset-form" (submit)="$event.preventDefault(); save()">
                <label class="cms-label" for="gpd-name">Name</label>
                <input id="gpd-name" class="cms-input" data-test="group-preset-name" required maxlength="120"
                       [value]="name()" (input)="name.set($any($event.target).value)" />

                <label class="cms-label" for="gpd-description">What it is for</label>
                <input id="gpd-description" class="cms-input" data-test="group-preset-description" maxlength="240"
                       [value]="description()" (input)="description.set($any($event.target).value)" />

                <div class="cms-label" id="gpd-groups">Groups</div>
                @if (loadFailure(); as failed) {
                    <p class="gpd__problem" role="alert">{{ failed }}</p>
                } @else if (spaces() === null) {
                    <p class="gpd__hint">Loading the groups an invitation may give…</p>
                } @else {
                    <div class="gpd__spaces" role="group" aria-labelledby="gpd-groups">
                        @for (space of spaces(); track space.key) {
                            <fieldset class="gpd__space" [attr.data-space]="space.key">
                                <legend>{{ space.label }}</legend>
                                @for (module of space.modules; track module.groupId) {
                                    <label class="gpd__module">
                                        <input type="checkbox" [attr.data-group]="module.groupId"
                                               [checked]="chosen().has(module.groupId)"
                                               (change)="toggle(module.groupId, $any($event.target).checked)" />
                                        <span>{{ module.label }}</span>
                                        @if (module.description) { <span class="gpd__hint">{{ module.description }}</span> }
                                    </label>
                                }
                            </fieldset>
                        }
                    </div>
                }
                @if (unknownKept().length > 0) {
                    <p class="gpd__hint" data-test="group-preset-unknown">
                        {{ unknownKept().length === 1 ? '1 group of this preset is' : unknownKept().length + ' groups of this preset are' }}
                        not offered in invitations any more; saving drops {{ unknownKept().length === 1 ? 'it' : 'them' }}.
                    </p>
                }
                @if (refusal(); as said) { <p class="gpd__problem" role="alert" data-test="group-preset-refusal">{{ said }}</p> }

                <div class="gpd__actions">
                    <button type="button" class="cms-btn" (click)="dialogRef.close(null)">Cancel</button>
                    <button type="submit" class="cms-btn cms-btn-primary" data-test="group-preset-save" [disabled]="!ready() || busy()">
                        {{ data.preset ? 'Save' : 'Create' }}
                    </button>
                </div>
            </form>
        </app-modal>
    `,
    styles: [`
        .gpd { display: flex; flex-direction: column; gap: var(--cms-space-2, 8px); }
        .gpd__spaces { display: flex; flex-direction: column; gap: var(--cms-space-2, 8px); max-height: 50vh; overflow: auto; }
        .gpd__space { border: 1px solid var(--cms-border); border-radius: var(--cms-radius-md); padding: var(--cms-space-2, 8px); margin: 0; }
        .gpd__space legend { font-size: .8125rem; font-weight: 600; padding: 0 var(--cms-space-1, 4px); }
        .gpd__module { display: grid; grid-template-columns: auto 1fr; column-gap: var(--cms-space-2, 8px); align-items: baseline; }
        .gpd__module .gpd__hint { grid-column: 2; }
        .gpd__hint { color: var(--cms-text-muted); font-size: .8125rem; margin: 0; }
        .gpd__problem { color: var(--cms-danger); margin: 0; }
        .gpd__actions { display: flex; justify-content: flex-end; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-2, 8px); }
    `],
})
export class GroupPresetDialogComponent implements OnInit {
    private readonly identityApi = inject(IdentityApiService);
    private readonly toast       = inject(ToastService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly destroyRef  = inject(DestroyRef);
    readonly dialogRef           = keepsWhatIsTyped(inject<DialogRef<GroupPresetDto | null>>(DialogRef));
    readonly data                = inject<GroupPresetDialogData>(DIALOG_DATA);

    protected readonly name        = signal(this.data.preset?.name ?? '');
    protected readonly description = signal(this.data.preset?.description ?? '');
    protected readonly chosen      = signal<ReadonlySet<string>>(new Set(this.data.preset?.groupIds ?? this.data.groupIds ?? []));
    protected readonly spaces      = signal<readonly InvitationSpaceDto[] | null>(null);
    protected readonly loadFailure = signal<string | null>(null);
    protected readonly refusal     = signal<string | null>(null);
    protected readonly busy        = signal(false);

    /** The groups an invitation may give: the only ones a preset can hold. */
    private readonly offered = computed(() => new Set((this.spaces() ?? []).flatMap(s => s.modules).map(m => m.groupId)));
    /** Groups the preset holds that invitations no longer offer: shown, and dropped on save. */
    protected readonly unknownKept = computed(() => this.spaces() === null ? [] : [...this.chosen()].filter(id => !this.offered().has(id)));
    protected readonly ready = computed(() => this.name().trim() !== '' && this.spaces() !== null
        && [...this.chosen()].some(id => this.offered().has(id)));

    ngOnInit(): void {
        this.identityApi.getInvitationSpaces().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: spaces => this.spaces.set(spaces.filter(s => s.modules.length > 0)),
            error: (err: unknown) => this.loadFailure.set(this.errors.humanize(err)),
        });
    }

    protected toggle(groupId: string, on: boolean): void {
        const next = new Set(this.chosen());
        if (on) next.add(groupId); else next.delete(groupId);
        this.chosen.set(next);
    }

    protected save(): void {
        if (!this.ready() || this.busy()) return;
        const offered = this.offered();
        const input: GroupPresetInput = {
            name:        this.name().trim(),
            description: this.description().trim() === '' ? null : this.description().trim(),
            groupIds:    [...this.chosen()].filter(id => offered.has(id)),
        };
        const current = this.data.preset;
        const write = null === current
            ? this.identityApi.createGroupPreset(input)
            : this.identityApi.updateGroupPreset(current.id, input);
        this.busy.set(true);
        this.refusal.set(null);
        write.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: saved => {
                this.busy.set(false);
                this.toast.success(null === current ? `Preset ${saved.name} created` : `Preset ${saved.name} saved`);
                this.dialogRef.close(saved);
            },
            error: (err: unknown) => {
                this.busy.set(false);
                this.refusal.set(this.errors.humanize(err));
            },
        });
    }
}
