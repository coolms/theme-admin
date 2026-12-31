import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, of } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';

import { IdentityApiService } from './identity-api.service';
import { AppsAndSpacesComponent } from './apps-and-spaces.component';
import { type GroupChoiceDto, type MembershipsValue, type SectionOfferDto } from './identity.types';
import { offeredGroups, withTheirApps } from './section-offer';
import { CmsDualListboxComponent, type DualListboxLabels } from '@coolms/ui-angular';
import type { ListboxItem } from '@coolms/ui-client';

/**
 * The user dialog's Groups field (a form field of type `memberships`), the same in Add User and Edit User: the apps and
 * spaces of the section people are invited to, as in an invitation, and below them every other group a person can be given, each with its one-line description, in the kit's Dual Listbox (Groups, and Member of);
 * one group the person is in is the primary group, chosen below the lists. The administrators' group is drawn apart, in its own box with the server's note on it (it allows
 * elevation, and elevating needs a second factor). The value is `{ groupIds, primaryGroupId }`: every membership, the
 * primary group among them. A list of ids (the earlier value) is read as memberships with no primary chosen.
 */
@Component({
    selector: 'app-memberships-field',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (loading()) {
            <div class="cms-field-hint" data-test="memberships-loading">Loading groups…</div>
        } @else if (failure() !== null) {
            <div class="mbf__failed" data-test="memberships-not-read">
                <span class="cms-field-hint">The groups could not be read. {{ failure() }}</span>
                @if (canRead) {
                    <button type="button" class="cms-btn cms-btn-sm" (click)="load()">
                        <i class="bi bi-arrow-clockwise"></i> Retry
                    </button>
                }
            </div>
        } @else {
            <div class="mbf" role="group" aria-label="Groups">
                @if (offer(); as offered) {
                    <app-apps-and-spaces [offer]="offered" [groups]="givenOf(offered)" [disabled]="disabled()"
                                         (groupsChange)="onGiven($event)" />
                    @if (outsideSection()) {
                        <div class="mbf__missing" data-test="memberships-not-in-section">
                            <i class="bi bi-exclamation-circle"></i>
                            <span>This person cannot enter {{ offered.label }} yet: its group is among the other groups below.</span>
                        </div>
                    }
                    <div class="cms-label mbf__others">Other groups</div>
                }
                <cms-dual-listbox data-test="memberships-lists"
                                  [items]="listItems()" [chosen]="chosenOrdinary()" [labels]="listLabels"
                                  (chosenChange)="onChosen($event)" />
                @if (admins().length > 0) {
                    <div class="mbf__admin" data-test="memberships-admin">
                        @for (g of admins(); track g.id) {
                            <ng-container *ngTemplateOutlet="row; context: { $implicit: g }" />
                        }
                    </div>
                }
                @if (tickedGroups().length > 0) {
                    <label class="mbf__primary-pick">
                        <span class="mbf__primary-label">Primary group</span>
                        <!-- The admin's usual select: its own chevron, so it never reads as a text field. -->
                        <span class="cms-select-wrap mbf__primary-wrap">
                            <select class="cms-select-native" data-test="memberships-primary"
                                    [disabled]="disabled()" (change)="choosePrimary($any($event.target).value)">
                                <option value="" disabled [selected]="!primaryChosen()">Choose one</option>
                                @for (g of tickedGroups(); track g.id) {
                                    <option [value]="g.id" [selected]="primary() === g.id">{{ nameOf(g) }}</option>
                                }
                            </select>
                            <span class="cms-select-arrow" aria-hidden="true"><i class="bi bi-chevron-down"></i></span>
                        </span>
                    </label>
                }
                @if (primaryMissing()) {
                    <div class="mbf__missing" data-test="memberships-primary-missing">
                        <i class="bi bi-exclamation-circle"></i>
                        <span>Choose which of the chosen groups is the primary one.</span>
                    </div>
                }
            </div>
        }
        <ng-template #row let-g>
            <div class="mbf__row" [class.mbf__row--on]="ticked().has(g.id)" [attr.data-group]="g.name">
                <label class="mbf__pick">
                    <input type="checkbox"
                           [checked]="ticked().has(g.id)"
                           [disabled]="disabled()"
                           (change)="toggle(g.id, $any($event.target).checked)" />
                    <span class="mbf__text">
                        <span class="mbf__label">
                            @if (g.admin) { <i class="bi bi-shield-lock" aria-hidden="true"></i> }
                            @if (g.label !== null) { {{ g.label }} } @else { <span class="mbf__key">{{ g.name }}</span> }
                        </span>
                        @if (g.description) { <span class="mbf__desc">{{ g.description }}</span> }
                        @if (g.note) { <span class="mbf__note" data-test="memberships-note">{{ g.note }}</span> }
                    </span>
                </label>
            </div>
        </ng-template>
    `,
    imports: [NgTemplateOutlet, CmsDualListboxComponent, AppsAndSpacesComponent],
    styles: [`
        .mbf { display: flex; flex-direction: column; gap: 2px; }
        .mbf__others { margin-top: var(--cms-space-4, 16px); }
        .mbf__row {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 12px;
            padding: 6px 8px;
            border-radius: var(--cms-radius-sm, 4px);
        }
        .mbf__row--on { background: var(--cms-surface-muted); }
        .mbf__pick { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; min-width: 0; }
        .mbf__pick input { margin-top: 3px; flex: none; }
        .mbf__text { display: flex; flex-direction: column; min-width: 0; }
        .mbf__label { font-size: .8125rem; color: var(--cms-text); }
        .mbf__label .bi { color: var(--cms-text-secondary); margin-right: 2px; }
        .mbf__key { font-family: var(--cms-font-mono, monospace); font-size: .75rem; color: var(--cms-text-secondary); }
        .mbf__desc { font-size: .75rem; color: var(--cms-text-secondary); }
        .mbf__note { font-size: .75rem; color: var(--cms-warning-text, var(--cms-text-secondary)); margin-top: 2px; }
        .mbf__primary-pick { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
        .mbf__primary-label { font-size: .8125rem; color: var(--cms-text); white-space: nowrap; }
        .mbf__primary-wrap { max-width: 320px; }
        .mbf__admin {
            margin-top: 8px;
            padding: 4px;
            border: 1px solid var(--cms-warning, var(--cms-border));
            border-radius: var(--cms-radius-md, 8px);
        }
        .mbf__missing, .mbf__failed {
            display: flex;
            align-items: center;
            gap: 6px;
            margin-top: 6px;
            font-size: .75rem;
        }
        .mbf__missing { color: var(--cms-danger-text); }
    `],
})
export class MembershipsFieldComponent implements OnInit {
    readonly value = input<unknown>();
    readonly config = input<Record<string, unknown>>({});
    readonly disabled = input(false);
    readonly valueChange = input<(value: unknown) => void>(() => {});

    private readonly identityApi = inject(IdentityApiService);
    private readonly errors = inject(ErrorHandlerService);
    private readonly destroyRef = inject(DestroyRef);


    /** Whether the server sends the address the groups are read from. */
    protected readonly canRead = this.identityApi.hasGroupChoices;

    protected readonly loading = signal(true);
    /** Why the groups could not be read; null once they were. */
    protected readonly failure = signal<string | null>(null);
    private readonly choices = signal<GroupChoiceDto[]>([]);
    /** What can be given in the section people are invited to; null where the server does not say, and the lists hold every group. */
    protected readonly offer = signal<SectionOfferDto | null>(null);

    /** The value as given, read as memberships and a primary group. */
    private readonly current = computed<MembershipsValue>(() => readValue(this.value()));
    protected readonly ticked = computed(() => new Set(this.current().groupIds));
    protected readonly primary = computed(() => this.current().primaryGroupId);

    /**
     * Every group ticked at any time while the field is open: a group not offered for choosing stays shown for a person
     * who had it, unticked or not, so taking it away can be undone.
     */
    private readonly everTicked = linkedSignal<ReadonlySet<string>, ReadonlySet<string>>({
        source: this.ticked,
        computation: (now, previous) => new Set([...(previous?.value ?? []), ...now]),
    });
    /** The groups drawn: those offered for choosing, and any other the person has had while the field is open. */
    private readonly shown = computed(() => {
        const had = this.everTicked();
        return this.choices().filter(g => g.assignable !== false || had.has(g.id));
    });
    protected readonly ordinary = computed(() => {
        const offer = this.offer();
        const above = offer === null ? new Set<string>() : offeredGroups(offer);
        return this.shown().filter(g => !g.admin && !above.has(g.id));
    });
    /** Something of the section is given to a person who is not in the group that lets one in. */
    protected readonly outsideSection = computed(() => {
        const offer = this.offer();
        if (offer === null || !offer.groupId || this.ticked().has(offer.groupId)) return false;
        const offered = offeredGroups(offer);
        return this.current().groupIds.some(id => offered.has(id));
    });
    protected readonly admins = computed(() => this.shown().filter(g => g.admin));
    /** The ordinary groups as the two lists show them; while the field is disabled nothing moves. */
    protected readonly listItems = computed<ListboxItem[]>(() => this.ordinary().map(g => ({
        id: g.id,
        label: this.nameOf(g),
        description: g.description ?? null,
        fixed: this.disabled(),
    })));
    /** The ordinary groups the person is in. */
    protected readonly chosenOrdinary = computed(() => {
        const ordinary = new Set(this.ordinary().map(g => g.id));
        return this.current().groupIds.filter(id => ordinary.has(id));
    });
    /** Every group the person is in, ordinary and administrators', for the primary group's choice. */
    protected readonly tickedGroups = computed(() => {
        const ids = this.ticked();
        return this.shown().filter(g => ids.has(g.id));
    });
    protected readonly primaryChosen = computed(() => {
        const v = this.current();
        return v.primaryGroupId !== null && v.groupIds.includes(v.primaryGroupId);
    });
    // The field's own label already says Groups: the lists are Available and Member of, each searched for a group.
    protected readonly listLabels: Partial<DualListboxLabels> = {
        available: 'Available',
        chosen: 'Member of',
        searchAvailable: 'Find a group',
        searchChosen: 'Find a group',
        emptyAvailable: 'Every group is chosen',
        emptyChosen: 'Not a member of any group',
    };

    /** Groups are ticked but none of them is the primary one: the server refuses that, so it is said here first. */
    protected readonly primaryMissing = computed(() => {
        const v = this.current();
        return v.groupIds.length > 0 && (v.primaryGroupId === null || !v.groupIds.includes(v.primaryGroupId));
    });

    ngOnInit(): void {
        this.load();
    }

    /** The groups read, the first time or from Retry. */
    protected load(): void {
        if (!this.canRead) {
            this.loading.set(false);
            this.failure.set('');
            return;
        }
        this.loading.set(true);
        this.failure.set(null);
        forkJoin({
            groups: this.identityApi.getGroupChoices(),
            offer: this.identityApi.hasInvitations ? this.identityApi.getFirstSectionOffer().pipe(catchError(() => of(null))) : of(null),
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: ({ groups, offer }) => {
                this.offer.set(offer);
                this.choices.set(groups);
                this.loading.set(false);
            },
            error: (err: unknown) => {
                this.failure.set(this.errors.humanize(err));
                this.loading.set(false);
            },
        });
    }

    protected toggle(id: string, on: boolean): void {
        const v = this.current();
        const ids = on ? [...v.groupIds.filter(g => g !== id), id] : v.groupIds.filter(g => g !== id);
        let primary = v.primaryGroupId;
        if (!on && primary === id) primary = null;
        // The first group ticked for a person with none is their primary group: there is nothing else it could be.
        if (on && ids.length === 1) primary = id;
        this.valueChange()({ groupIds: ids, primaryGroupId: primary } satisfies MembershipsValue);
    }

    /** The person's groups as the apps and spaces show them: the app of a level they have counts as theirs. */
    protected givenOf(offer: SectionOfferDto): ReadonlySet<string> {
        return withTheirApps(offer, this.ticked());
    }

    /** The memberships after a change of the apps or the spaces; the other groups stay as they are. */
    protected onGiven(given: ReadonlySet<string>): void {
        const v = this.current();
        const ids = [...v.groupIds.filter(id => given.has(id)), ...[...given].filter(id => !v.groupIds.includes(id))];
        let primary = v.primaryGroupId !== null && ids.includes(v.primaryGroupId) ? v.primaryGroupId : null;
        if (v.groupIds.length === 0 && ids.length === 1) primary = ids[0];
        this.valueChange()({ groupIds: ids, primaryGroupId: primary } satisfies MembershipsValue);
    }

    /** The memberships after a move in the lists; what the lists do not show stays as it is. */
    protected onChosen(ordinary: string[]): void {
        const v = this.current();
        const listed = new Set(this.ordinary().map(g => g.id));
        const ids = [...ordinary, ...v.groupIds.filter(id => !listed.has(id))];
        let primary = v.primaryGroupId !== null && ids.includes(v.primaryGroupId) ? v.primaryGroupId : null;
        // The first group given to a person with none is their primary group: there is nothing else it could be.
        if (v.groupIds.length === 0 && ids.length === 1) primary = ids[0];
        this.valueChange()({ groupIds: ids, primaryGroupId: primary } satisfies MembershipsValue);
    }

    /** A group as a person reads it: its label, or its key when it has none. */
    protected nameOf(g: GroupChoiceDto): string {
        return g.label ?? g.name;
    }

    protected choosePrimary(id: string): void {
        this.valueChange()({ groupIds: this.current().groupIds, primaryGroupId: id } satisfies MembershipsValue);
    }
}

/** A value as the field holds it: `{ groupIds, primaryGroupId }`, or a bare list of ids with no primary chosen. */
export function readValue(value: unknown): MembershipsValue {
    if (Array.isArray(value)) {
        return { groupIds: value.filter((v): v is string => typeof v === 'string'), primaryGroupId: null };
    }
    if (value !== null && typeof value === 'object') {
        const v = value as Partial<MembershipsValue>;
        const ids = Array.isArray(v.groupIds) ? v.groupIds.filter((g): g is string => typeof g === 'string') : [];
        return { groupIds: ids, primaryGroupId: typeof v.primaryGroupId === 'string' ? v.primaryGroupId : null };
    }
    return { groupIds: [], primaryGroupId: null };
}
