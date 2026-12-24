import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, forkJoin, of, switchMap } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { NgTemplateOutlet } from '@angular/common';
import { ModalComponent } from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';
import { GroupPresetDialogComponent, type GroupPresetDialogData } from './group-preset-dialog.component';
import type { GroupPresetDto, InvitationModuleDto, InvitationSectionDto, InvitationSpaceDto, InvitationSummaryDto } from './identity.types';

/** The server's type for an address that was invited before and has not accepted yet. */
const NOT_ACCEPTED_YET = '/errors/identity/invitation-not-accepted-yet';

/** A list longer than this sits in a box of its own with a search field. */
export const LONG_LIST = 8;

/** How long the summary waits after the last change before it is asked again. */
export const SUMMARY_WAIT_MS = 300;

/** The type a refused answer declares; null when it declares none. */
function problemType(err: unknown): string | null {
    const body: unknown = err instanceof HttpErrorResponse ? err.error : null;
    const type = body !== null && typeof body === 'object' ? (body as Record<string, unknown>)['type'] : null;
    return typeof type === 'string' ? type : null;
}

/** Whether two sets of groups hold the same groups. */
function sameGroups(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    return a.size === b.size && [...a].every(id => b.has(id));
}

/** Who was invited, and whether the mail with the link could be handed over for sending. */
export interface InvitedPerson {
    readonly email:  string;
    readonly mailed: boolean;
}

/**
 * Inviting a person: their address, the section they sign in to, and the groups they get, chosen as modules. A preset
 * is a starting point that ticks its groups (changing a tick afterwards marks it changed); each space is a chip that
 * opens its modules; the modules that belong to no space are a block of their own; under the choices, the server says
 * what the person will get and what may not be given. The invitation stores groups only. Everything offered is the
 * server's. Closes with what came of it, or null when nobody was invited.
 */
@Component({
    selector: 'app-invite-user-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent, NgTemplateOutlet],
    template: `
        <app-modal title="Invite user" [width]="560">
            <form class="iud" (submit)="$event.preventDefault(); submit()">
                <label class="cms-label" for="iud-email">Email address</label>
                <input id="iud-email" class="cms-input iud-wide" type="email" autocomplete="off" required data-test="invite-email"
                       [value]="email()" (input)="email.set($any($event.target).value)" aria-describedby="iud-hint">
                <div class="cms-field-hint" id="iud-hint">The invitation is sent here. The person chooses their own password.</div>

                @if (loadFailure(); as words) {
                    <div class="iud-said" role="alert" data-test="invite-load-failure">{{ words }}</div>
                    <button type="button" class="cms-btn cms-btn-sm" data-test="invite-retry" (click)="load()">Try again</button>
                } @else if (spaces() === null) {
                    <p class="cms-field-hint iud-gap" role="status">Loading what can be given...</p>
                } @else {
                    <label class="cms-label iud-gap" for="iud-section">Section</label>
                    <select id="iud-section" class="cms-input iud-wide" data-test="invite-section" aria-describedby="iud-section-hint"
                            (change)="section.set($any($event.target).value)">
                        @for (s of sections(); track s.key) {
                            <option [value]="s.key" [selected]="s.key === section()">{{ s.label }}</option>
                        }
                    </select>
                    <div class="cms-field-hint" id="iud-section-hint">Where the person signs in.</div>

                    @if (presets().length > 0) {
                        <div class="iud-gap" role="group" aria-labelledby="iud-presets" data-test="invite-presets">
                            <div class="cms-label" id="iud-presets">Start from</div>
                            <div class="iud-chips">
                                @for (p of presets(); track p.id) {
                                    <button type="button" class="iud-chip" [attr.aria-pressed]="preset() === p.id" [title]="p.description ?? ''"
                                            [attr.data-preset]="p.id" (click)="pickPreset(p)">
                                        {{ p.name }}@if (preset() === p.id && presetChanged()) { <span class="iud-changed"> (changed)</span> }
                                    </button>
                                }
                            </div>
                        </div>
                    }

                    @if (rooms().length > 0) {
                        <div class="iud-gap" role="group" aria-labelledby="iud-spaces" data-test="invite-spaces">
                            <div class="cms-label" id="iud-spaces">Spaces</div>
                            <div class="iud-chips">
                                @for (space of rooms(); track space.key) {
                                    <button type="button" class="iud-chip" [attr.aria-expanded]="open() === space.key" [attr.data-space]="space.key"
                                            (click)="toggleSpace(space.key)">
                                        {{ space.label }} <span class="iud-count">{{ tickedIn(space) }}/{{ space.modules.length }}</span>
                                    </button>
                                }
                            </div>
                            @if (openSpace(); as space) {
                                <fieldset class="iud-list" [attr.data-open]="space.key">
                                    <legend class="iud-hidden">{{ space.label }}</legend>
                                    <ng-container *ngTemplateOutlet="modules; context: { $implicit: space.modules, key: space.key }" />
                                </fieldset>
                            }
                        </div>
                    }

                    @if (services(); as block) {
                        <fieldset class="iud-gap iud-list" data-test="invite-services">
                            <legend class="cms-label">{{ block.label }}</legend>
                            <ng-container *ngTemplateOutlet="modules; context: { $implicit: block.modules, key: block.key }" />
                        </fieldset>
                    }

                    @if (summary(); as said) {
                        <div class="iud-gap iud-summary" data-test="invite-summary" aria-live="polite">
                            <div class="cms-label">They will get</div>
                            @if (said.lines.length > 0) {
                                <ul>@for (line of said.lines; track $index) { <li>{{ line }}</li> }</ul>
                            } @else {
                                <p class="cms-field-hint">Nothing beyond signing in.</p>
                            }
                        </div>
                    }
                }

                @if (refusal(); as words) {
                    <div class="iud-said" role="alert" data-test="invite-refusal">{{ words }}</div>
                    @if (invitedBefore() !== null && invitedBefore() === email().trim()) {
                        <button type="button" class="cms-btn cms-btn-sm" data-test="invite-again" [disabled]="busy()"
                                (click)="submit(true)">Send a new invitation</button>
                        <div class="cms-field-hint">The earlier link stops working.</div>
                    }
                }
                <div class="iud-actions">
                    @if (canSavePreset()) {
                        <button type="button" class="cms-btn cms-btn-sm iud-save-preset" data-test="invite-save-preset"
                                (click)="saveAsPreset()">Save as preset</button>
                    }
                    <button type="button" class="cms-btn" (click)="dialogRef.close(null)">Cancel</button>
                    <button type="submit" class="cms-btn cms-btn-primary" data-test="invite-send" [disabled]="!ready() || busy()"
                            [title]="refusedChosen().length > 0 ? 'Some ticked modules may not be given by you.' : ''">Invite</button>
                </div>
            </form>

            <ng-template #modules let-list let-key="key">
                @if (list.length > longList) {
                    <input type="search" class="cms-input iud-wide iud-search" placeholder="Search" aria-label="Search the modules"
                           [attr.data-search]="key" [value]="search()[key] ?? ''" (input)="searchFor(key, $any($event.target).value)">
                }
                <div class="iud-rows" [class.iud-rows--boxed]="list.length > longList">
                    @for (module of shownOf(list, key); track module.groupId) {
                        <label class="iud-module">
                            <input type="checkbox" [attr.data-module]="module.key" [checked]="chosen().has(module.groupId)"
                                   (change)="choose(module.groupId, $any($event.target).checked)">
                            <span>
                                {{ module.label }}
                                @if (module.description) {
                                    <span class="cms-field-hint iud-what">{{ module.description }}</span>
                                }
                                @if (refusedReason(module.groupId); as why) {
                                    <span class="iud-refused" data-test="invite-refused">{{ why }}</span>
                                }
                            </span>
                        </label>
                    }
                </div>
            </ng-template>
        </app-modal>
    `,
    styles: [`
        /* Never taller than the screen, a phone's too: the form scrolls inside the dialog, as one region. */
        .iud { max-height: calc(100dvh - 160px); overflow-y: auto; }
        .iud-wide { width: 100%; }
        .iud-gap { margin: var(--cms-space-4, 16px) 0 0; }
        .iud-chips { display: flex; flex-wrap: wrap; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-1, 4px); }
        .iud-chip { border: 1px solid var(--cms-border); border-radius: 999px; background: var(--cms-surface); color: var(--cms-text);
            padding: 4px 12px; font: inherit; font-size: .875rem; cursor: pointer; }
        .iud-chip[aria-pressed='true'], .iud-chip[aria-expanded='true'] { background: var(--cms-selected-light); color: var(--cms-selected-text);
            border-color: var(--cms-selected-text); }
        .iud-count { color: var(--cms-text-secondary); font-size: .8125rem; }
        .iud-changed { font-style: italic; }
        .iud-list { margin-top: var(--cms-space-2, 8px); padding: 0; border: 0; min-width: 0; }
        .iud-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
        .iud-search { margin-bottom: var(--cms-space-2, 8px); }
        .iud-rows--boxed { max-height: 18rem; overflow-y: auto; border: 1px solid var(--cms-border); border-radius: var(--cms-radius-md, 8px);
            padding: 0 var(--cms-space-2, 8px); }
        .iud-module { display: flex; align-items: flex-start; gap: var(--cms-space-2, 8px); padding: var(--cms-space-1, 4px) 0; cursor: pointer; }
        .iud-module input { margin-top: 3px; }
        .iud-what, .iud-refused { display: block; }
        .iud-refused { color: var(--cms-danger-text); font-size: .8125rem; }
        .iud-summary ul { margin: var(--cms-space-1, 4px) 0 0; padding-left: 1.25rem; }
        .iud-said { margin: var(--cms-space-4, 16px) 0 var(--cms-space-2, 8px); color: var(--cms-danger-text); overflow-wrap: anywhere; }
        .iud-save-preset { margin-right: auto; }
        .iud-actions { display: flex; justify-content: flex-end; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-4, 16px); }
    `],
})
export class InviteUserDialogComponent implements OnInit {
    private readonly identityApi = inject(IdentityApiService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly destroyRef  = inject(DestroyRef);
    private readonly dialog      = inject(Dialog);
    readonly dialogRef           = inject<DialogRef<InvitedPerson | null>>(DialogRef);

    protected readonly longList    = LONG_LIST;
    protected readonly email       = signal('');
    protected readonly sections    = signal<readonly InvitationSectionDto[]>([]);
    protected readonly section     = signal('');
    /** The spaces and the services block that offer a module; null until the server has answered. */
    protected readonly spaces      = signal<readonly InvitationSpaceDto[] | null>(null);
    protected readonly presets     = signal<readonly GroupPresetDto[]>([]);
    /** The preset the choice started from, or null. */
    protected readonly preset      = signal<string | null>(null);
    protected readonly chosen      = signal<ReadonlySet<string>>(new Set<string>());
    /** The space whose modules are open under the chips, or null. */
    protected readonly open        = signal<string | null>(null);
    protected readonly search      = signal<Readonly<Record<string, string>>>({});
    protected readonly summary     = signal<InvitationSummaryDto | null>(null);
    protected readonly loadFailure = signal<string | null>(null);
    protected readonly refusal     = signal<string | null>(null);
    /** The address the server says was invited before and has not accepted: a new invitation can be sent to it. */
    protected readonly invitedBefore = signal<string | null>(null);
    protected readonly busy        = signal(false);

    protected readonly rooms    = computed(() => (this.spaces() ?? []).filter(s => s.kind !== 'services'));
    protected readonly services = computed(() => (this.spaces() ?? []).find(s => s.kind === 'services') ?? null);
    protected readonly openSpace = computed(() => this.rooms().find(s => s.key === this.open()) ?? null);
    /** Every group the form offers. */
    private readonly offered = computed(() => new Set((this.spaces() ?? []).flatMap(s => s.modules).map(m => m.groupId)));
    /** Whether the ticks differ from the preset they started from. */
    protected readonly presetChanged = computed(() => {
        const p = this.presets().find(x => x.id === this.preset());
        return p !== undefined && !sameGroups(this.presetGroups(p), this.chosen());
    });
    /** The ticked groups the person inviting may not give. */
    protected readonly refusedChosen = computed(() => (this.summary()?.refused ?? []).filter(r => this.chosen().has(r.groupId)));
    /** An address, a section, the modules known and none ticked that may not be given. */
    protected readonly ready = computed(() => this.spaces() !== null && this.section() !== '' && this.refusedChosen().length === 0
        && /^[^\s@]+@[^\s@]+$/.test(this.email().trim()));

    private readonly asks = new Subject<{ section: string; groupIds: string[] }>();

    constructor() {
        this.asks.pipe(
            debounceTime(SUMMARY_WAIT_MS),
            switchMap(ask => this.identityApi.invitationSummary(ask.section, ask.groupIds).pipe(catchError(() => of(null)))),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(said => this.summary.set(said));
        // The summary is asked again on each change of the section or the ticks.
        effect(() => {
            if (this.spaces() === null || this.section() === '') return;
            this.asks.next({ section: this.section(), groupIds: [...this.chosen()] });
        });
    }

    ngOnInit(): void {
        this.load();
    }

    protected load(): void {
        this.loadFailure.set(null);
        forkJoin({
            sections: this.identityApi.getInvitationSections(),
            spaces: this.identityApi.getInvitationSpaces(),
            presets: this.identityApi.getGroupPresets().pipe(catchError(() => of([] as GroupPresetDto[]))),
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: ({ sections, spaces, presets }) => {
                this.sections.set(sections);
                this.section.set(sections[0]?.key ?? '');
                const offered = spaces.filter(s => s.modules.length > 0);
                this.chosen.set(new Set(offered.flatMap(s => s.modules).filter(m => m.on).map(m => m.groupId)));
                this.presets.set(presets);
                this.spaces.set(offered);
            },
            error: (err: unknown) => this.loadFailure.set(this.errors.humanize(err)),
        });
    }

    /** A preset's groups that the form offers: the ones its ticks can show. */
    private presetGroups(p: GroupPresetDto): Set<string> {
        const offered = this.offered();
        return new Set(p.groupIds.filter(id => offered.has(id)));
    }

    /** A choice worth keeping as a preset: something ticked, and not exactly a preset already. */
    protected readonly canSavePreset = computed(() => this.identityApi.hasGroupPresets && this.spaces() !== null
        && this.chosen().size > 0 && (this.preset() === null || this.presetChanged()));

    /** The ticks as a new preset; once saved, the choice starts from it. The invitation still sends groups. */
    protected saveAsPreset(): void {
        const data: GroupPresetDialogData = { preset: null, groupIds: [...this.chosen()] };
        this.dialog.open<GroupPresetDto | null>(GroupPresetDialogComponent, { data })
            .closed.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(saved => {
                if (!saved) return;
                this.presets.set([...this.presets(), saved]);
                this.pickPreset(saved);
            });
    }

    protected pickPreset(p: GroupPresetDto): void {
        this.preset.set(p.id);
        this.chosen.set(this.presetGroups(p));
    }

    protected toggleSpace(key: string): void {
        this.open.set(this.open() === key ? null : key);
    }

    protected tickedIn(space: InvitationSpaceDto): number {
        const chosen = this.chosen();
        return space.modules.filter(m => chosen.has(m.groupId)).length;
    }

    protected searchFor(key: string, words: string): void {
        this.search.set({ ...this.search(), [key]: words });
    }

    /** A list as shown: all of it, or what its search finds in a module's name or description. */
    protected shownOf(list: readonly InvitationModuleDto[], key: string): readonly InvitationModuleDto[] {
        const words = (this.search()[key] ?? '').trim().toLowerCase();
        if (words === '' || list.length <= LONG_LIST) return list;
        return list.filter(m => `${m.label} ${m.description ?? ''}`.toLowerCase().includes(words));
    }

    protected refusedReason(groupId: string): string | null {
        return this.summary()?.refused.find(r => r.groupId === groupId)?.reason ?? null;
    }

    protected choose(groupId: string, on: boolean): void {
        const next = new Set(this.chosen());
        if (on) next.add(groupId); else next.delete(groupId);
        this.chosen.set(next);
    }

    protected submit(again = false): void {
        if (!this.ready() || this.busy()) {
            return;
        }
        const email = this.email().trim();
        this.busy.set(true);
        this.refusal.set(null);
        this.invitedBefore.set(null);
        this.identityApi.invite(email, this.section(), [...this.chosen()], again).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: made => this.dialogRef.close({ email, mailed: made.mailed !== false }),
            error: (err: unknown) => {
                this.busy.set(false);
                if (problemType(err) === NOT_ACCEPTED_YET) this.invitedBefore.set(email);
                this.refusal.set(this.errors.humanize(err));
            },
        });
    }
}
