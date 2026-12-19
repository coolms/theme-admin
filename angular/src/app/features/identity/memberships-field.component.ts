import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ErrorHandlerService } from '@coolms/core-angular';

import { IdentityApiService } from './identity-api.service';
import { type GroupChoiceDto, type MembershipsValue } from './identity.types';
import { CmsDualListboxComponent, type DualListboxLabels } from '@coolms/ui-angular';
import type { ListboxItem } from '@coolms/ui-client';

/**
 * The user dialog's Groups field (a form field of type `memberships`), the same in Add User and Edit User: every
 * group a person can be given, each with its one-line description, in the kit's Dual Listbox (Groups, and Member of);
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
    imports: [NgTemplateOutlet, CmsDualListboxComponent],
    styles: [`
        .mbf { display: flex; flex-direction: column; gap: 2px; }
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
    protected readonly ordinary = computed(() => this.shown().filter(g => !g.admin));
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
        this.identityApi.getGroupChoices().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: groups => {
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

    /** The ordinary memberships after a move; the administrators' group stays as it is. */
    protected onChosen(ordinary: string[]): void {
        const v = this.current();
        const adminIds = new Set(this.admins().map(g => g.id));
        const ids = [...ordinary, ...v.groupIds.filter(id => adminIds.has(id))];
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
