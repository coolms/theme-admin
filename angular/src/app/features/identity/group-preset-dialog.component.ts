import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ModalComponent, ToastService } from '@coolms/ui-angular';
import { AppsAndSpacesComponent } from './apps-and-spaces.component';
import { IdentityApiService } from './identity-api.service';
import { offeredGroups, withTheirApps } from './section-offer';
import type { GroupPresetDto, GroupPresetInput, SectionOfferDto } from './identity.types';
import { keepsWhatIsTyped } from '../../shared/keeps-what-is-typed';

/** A preset to edit, or none for a new one. */
export interface GroupPresetDialogData {
    readonly preset: GroupPresetDto | null;
    /** For a new preset: the groups it starts with (an invitation's ticks saved as a preset). */
    readonly groupIds?: readonly string[];
    /** The section whose apps and spaces are offered; without it the first one. */
    readonly section?: string;
}

/**
 * A group preset, made or changed: its name, a line on what it is for, and what it gives, chosen in the same apps and
 * spaces as in an invitation, so a preset can only hold what an invitation may give; a group the server refuses comes
 * back as a problem naming it. Writing is an elevated act: the interceptor prompts and re-sends, and the dialog closes
 * on success only.
 */
@Component({
    selector: 'app-group-preset-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent, AppsAndSpacesComponent],
    template: `
        <app-modal [title]="data.preset ? 'Edit preset' : 'New preset'" [width]="640">
            <form class="gpd" data-test="group-preset-form" (submit)="$event.preventDefault(); save()">
                <label class="cms-label" for="gpd-name">Name</label>
                <input id="gpd-name" class="cms-input" data-test="group-preset-name" required maxlength="120"
                       [value]="name()" (input)="name.set($any($event.target).value)" />

                <label class="cms-label" for="gpd-description">What it is for</label>
                <input id="gpd-description" class="cms-input" data-test="group-preset-description" maxlength="240"
                       [value]="description()" (input)="description.set($any($event.target).value)" />

                @if (loadFailure(); as failed) {
                    <p class="gpd__problem" role="alert">{{ failed }}</p>
                } @else if (offer(); as offered) {
                    <app-apps-and-spaces class="gpd__given" [offer]="offered" [groups]="chosen()" (groupsChange)="chosen.set($event)" />
                } @else {
                    <p class="gpd__hint">Loading what an invitation may give...</p>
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
        .gpd__given { max-height: 50vh; overflow: auto; }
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
    protected readonly offer       = signal<SectionOfferDto | null>(null);
    protected readonly loadFailure = signal<string | null>(null);
    protected readonly refusal     = signal<string | null>(null);
    protected readonly busy        = signal(false);

    /** The groups an invitation may give: the only ones a preset can hold. */
    private readonly offered = computed(() => {
        const offer = this.offer();
        return offer === null ? new Set<string>() : offeredGroups(offer);
    });
    /** Groups the preset holds that invitations no longer offer: shown, and dropped on save. */
    protected readonly unknownKept = computed(() => this.offer() === null ? [] : [...this.chosen()].filter(id => !this.offered().has(id)));
    protected readonly ready = computed(() => this.name().trim() !== '' && this.offer() !== null
        && [...this.chosen()].some(id => this.offered().has(id)));

    ngOnInit(): void {
        const asked = this.data.section;
        const offer = asked ? this.identityApi.getSectionOffer(asked) : this.identityApi.getFirstSectionOffer();
        offer.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: answer => {
                if (answer === null) {
                    this.loadFailure.set('There is no section to invite a person to.');
                    return;
                }
                this.offer.set(answer);
                this.chosen.set(withTheirApps(answer, this.chosen()));
            },
            error: (err: unknown) => this.loadFailure.set(this.errors.humanize(err)),
        });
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
