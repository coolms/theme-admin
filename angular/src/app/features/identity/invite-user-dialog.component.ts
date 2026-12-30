import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, forkJoin, map, of, switchMap } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ModalComponent } from '@coolms/ui-angular';
import { AppsAndSpacesComponent } from './apps-and-spaces.component';
import { IdentityApiService } from './identity-api.service';
import { GroupPresetDialogComponent, type GroupPresetDialogData } from './group-preset-dialog.component';
import type { InvitedPerson } from './invited-words';
import { offeredGroups, suggestedGroups, withTheirApps } from './section-offer';
import type { GroupPresetDto, InvitationSectionDto, InvitationSummaryDto, SectionOfferDto } from './identity.types';

/** The server's type for an address that was invited before and has not accepted yet. */
const NOT_ACCEPTED_YET = '/errors/identity/invitation-not-accepted-yet';

/** How long the summary waits after the last change before it is asked again. */
export const SUMMARY_WAIT_MS = 300;

/** The type a refused answer declares; null when it declares none. */
function problemType(err: unknown): string | null {
    const body: unknown = err instanceof HttpErrorResponse ? err.error : null;
    const type = body !== null && typeof body === 'object' ? (body as Record<string, unknown>)['type'] : null;
    return typeof type === 'string' ? type : null;
}

/**
 * Inviting a person: their address, the section they sign in to, and what they are given there. It opens with the saved
 * presets as cards and, in words, what the chosen one gives; "Custom", or the link under those words, opens the apps
 * and the spaces themselves. A change there makes the choice Custom; going back keeps it. With no preset saved it opens
 * on the apps and spaces, with what the server suggests. Everything offered is the server's answer for the section, and
 * the invitation stores groups only. Closes with what came of it, or null when nobody was invited.
 */
@Component({
    selector: 'app-invite-user-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent, AppsAndSpacesComponent],
    template: `
        <app-modal title="Invite user" [width]="640">
            <form class="iud" (submit)="$event.preventDefault(); submit()">
                <div class="iud-body">
                    @if (offer()?.lettersKept) {
                        <div class="iud-note iud-note--warning" data-test="invite-kept">
                            Email stays on this machine and reaches nobody. Invite from the public address of the site.
                        </div>
                    }
                    <div class="iud-fields" [class.iud-fields--side]="detailed()">
                        <div>
                            <label class="cms-label" for="iud-email">Email address</label>
                            <input id="iud-email" class="cms-input iud-wide" type="email" autocomplete="off" required data-test="invite-email"
                                   [value]="email()" (input)="email.set($any($event.target).value)"
                                   [attr.aria-describedby]="detailed() ? null : 'iud-hint'">
                            @if (!detailed()) {
                                <div class="cms-field-hint" id="iud-hint">The invitation is sent here. The person chooses their own password.</div>
                            }
                        </div>
                        @if (sections().length > 0) {
                            <div>
                                <label class="cms-label" for="iud-section">Section</label>
                                <select id="iud-section" class="cms-input iud-wide" data-test="invite-section"
                                        [attr.aria-describedby]="detailed() ? null : 'iud-section-hint'"
                                        (change)="chooseSection($any($event.target).value)">
                                    @for (s of sections(); track s.key) {
                                        <option [value]="s.key" [selected]="s.key === section()">{{ s.label }}</option>
                                    }
                                </select>
                                @if (!detailed()) {
                                    <div class="cms-field-hint" id="iud-section-hint">
                                        Where the person signs in. The apps offered below are the ones this section has.
                                    </div>
                                }
                            </div>
                        }
                    </div>

                    @if (loadFailure(); as words) {
                        <div class="iud-said" role="alert" data-test="invite-load-failure">{{ words }}</div>
                        <button type="button" class="cms-btn cms-btn-sm" data-test="invite-retry" (click)="load()">Try again</button>
                    } @else if (offer(); as offered) {
                        @if (detailed()) {
                            <app-apps-and-spaces class="iud-gap" [offer]="offered" [groups]="groups()" [refused]="summary()?.refused ?? []"
                                                 (groupsChange)="change($event)">
                                @if (presets().length > 0) {
                                    <span beside-apps class="cms-field-hint">
                                        Preset: {{ presetName() }}.
                                        <button type="button" class="iud-link" data-test="invite-back" (click)="detailed.set(false)">Back to presets</button>
                                    </span>
                                }
                            </app-apps-and-spaces>
                        } @else {
                            <div class="iud-gap" role="group" aria-labelledby="iud-presets" data-test="invite-presets">
                                <div class="cms-label" id="iud-presets">Preset</div>
                                <div class="iud-cards">
                                    @for (p of presets(); track p.id) {
                                        <button type="button" class="iud-card" [attr.aria-pressed]="preset() === p.id" [attr.data-preset]="p.id"
                                                (click)="pickPreset(p)">
                                            <strong>{{ p.name }}</strong>
                                            @if (p.description) { <span>{{ p.description }}</span> }
                                        </button>
                                    }
                                    <button type="button" class="iud-card iud-card--custom" [attr.aria-pressed]="preset() === null"
                                            data-test="invite-custom" (click)="openCustom()">
                                        <strong>Custom</strong>
                                        <span>Choose apps and spaces yourself</span>
                                    </button>
                                </div>
                            </div>
                            <div class="iud-gap iud-summary" data-test="invite-summary" aria-live="polite">
                                @if (summary(); as said) {
                                    <dl>
                                        <dt>Uses</dt><dd data-test="invite-uses">{{ said.uses?.join(', ') || 'Nothing beyond signing in' }}</dd>
                                        <dt>Sees</dt><dd data-test="invite-sees">{{ said.sees?.join('; ') || 'No shared space' }}</dd>
                                    </dl>
                                    @for (r of refusedChosen(); track r.groupId) {
                                        <div class="iud-refused" data-test="invite-refused">{{ r.reason }}</div>
                                    }
                                } @else if (summaryFailed()) {
                                    <p class="cms-field-hint">What this gives could not be read.</p>
                                } @else {
                                    <p class="cms-field-hint">Reading what this gives...</p>
                                }
                                <button type="button" class="iud-link" data-test="invite-change" (click)="detailed.set(true)">
                                    {{ preset() === null ? 'Change what is given' : 'Change what this preset gives' }}
                                </button>
                            </div>
                        }
                    } @else {
                        <p class="cms-field-hint iud-gap" role="status">Loading what can be given...</p>
                    }

                    @if (refusal(); as words) {
                        @if (waits()) {
                            <!-- An offer, not a fault: the button below makes it. -->
                            <div #answer class="iud-note" role="alert" data-test="invite-before">
                                {{ words }} The earlier link then stops working. Nothing has to be removed first.
                            </div>
                        } @else if (invitedBefore() === null) {
                            <div #answer class="iud-said" role="alert" data-test="invite-refusal">{{ words }}</div>
                        }
                    }
                </div>
                <div class="iud-actions">
                    @if (keepsPresets) {
                        <button type="button" class="cms-btn iud-save-preset" data-test="invite-save-preset" [disabled]="!canSavePreset()"
                                (click)="saveAsPreset()">Save as preset</button>
                    }
                    <button type="button" class="cms-btn" (click)="dialogRef.close(null)">Cancel</button>
                    <button type="submit" class="cms-btn cms-btn-primary" data-test="invite-send" [disabled]="!ready() || busy()"
                            [title]="refusedChosen().length > 0 ? 'Something chosen may not be given by you.' : ''">{{ waits() ? 'Send a new invitation' : 'Invite' }}</button>
                </div>
            </form>
        </app-modal>
    `,
    styles: [`
        /* Never taller than the screen, a phone's too: what is chosen scrolls, the buttons stay in sight. */
        .iud { display: flex; flex-direction: column; max-height: calc(100dvh - 160px); }
        .iud-body { flex: 1; min-height: 0; overflow-y: auto; }
        .iud-wide { width: 100%; }
        .iud-gap { display: block; margin: var(--cms-space-4, 16px) 0 0; }
        .iud-fields { display: grid; gap: var(--cms-space-4, 16px); }
        .iud-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: var(--cms-space-2, 8px);
            margin-top: var(--cms-space-1, 4px); }
        .iud-card { display: flex; flex-direction: column; gap: 2px; padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px); text-align: left;
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius-md, 8px); background: var(--cms-surface); color: var(--cms-text);
            font: inherit; font-size: .875rem; cursor: pointer; overflow-wrap: anywhere; }
        .iud-card span { color: var(--cms-text-secondary); font-size: .8125rem; }
        .iud-card--custom { border-style: dashed; }
        .iud-card[aria-pressed='true'] { background: var(--cms-selected-light); border: 1px solid var(--cms-selected-text); }
        .iud-summary { padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px); border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-md, 8px); background: var(--cms-surface-muted); }
        .iud-summary dl { display: grid; grid-template-columns: auto 1fr; gap: 2px var(--cms-space-3, 12px); margin: 0 0 var(--cms-space-1, 4px); }
        .iud-summary dt { font-weight: 600; color: var(--cms-text-secondary); }
        .iud-summary dd { margin: 0; overflow-wrap: anywhere; }
        .iud-link { padding: 0; border: 0; background: none; font: inherit; color: var(--cms-accent-text);
            text-decoration: underline; cursor: pointer; }
        .iud-refused { color: var(--cms-danger-text); font-size: .8125rem; }
        .iud-said { margin: var(--cms-space-4, 16px) 0 var(--cms-space-2, 8px); color: var(--cms-danger-text); overflow-wrap: anywhere; }
        .iud-note { margin: var(--cms-space-4, 16px) 0 0; padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px); overflow-wrap: anywhere;
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius-md, 8px); background: var(--cms-surface-muted); color: var(--cms-text); }
        .iud-note--warning { margin: 0 0 var(--cms-space-4, 16px); border-color: var(--cms-warning-subtle-border); background: var(--cms-warning-subtle); color: var(--cms-warning-text); }
        .iud-save-preset { margin-right: auto; }
        .iud-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-4, 16px); }
        @media (min-width: 560px) {
            .iud-fields--side { grid-template-columns: 2fr 1fr; }
        }
    `],
})
export class InviteUserDialogComponent implements OnInit {
    private readonly identityApi = inject(IdentityApiService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly destroyRef  = inject(DestroyRef);
    private readonly dialog      = inject(Dialog);
    private readonly injector    = inject(Injector);
    readonly dialogRef           = inject<DialogRef<InvitedPerson | null>>(DialogRef);

    /** Whether the server keeps presets: without them there is nothing to save a choice as. */
    protected readonly keepsPresets = this.identityApi.hasGroupPresets;

    protected readonly email       = signal('');
    protected readonly sections    = signal<readonly InvitationSectionDto[]>([]);
    protected readonly section     = signal('');
    /** What can be given in the section; null until the server has answered. */
    protected readonly offer       = signal<SectionOfferDto | null>(null);
    private readonly saved         = signal<readonly GroupPresetDto[]>([]);
    /** The preset the choice is, or null when it is Custom. */
    protected readonly preset      = signal<string | null>(null);
    protected readonly groups      = signal<ReadonlySet<string>>(new Set<string>());
    /** Whether the apps and spaces are shown, in place of the presets. */
    protected readonly detailed    = signal(false);
    protected readonly summary     = signal<InvitationSummaryDto | null>(null);
    protected readonly summaryFailed = signal(false);
    protected readonly loadFailure = signal<string | null>(null);
    protected readonly refusal     = signal<string | null>(null);
    /** The address the server says was invited before and has not accepted: a new invitation can be sent to it. */
    protected readonly invitedBefore = signal<string | null>(null);
    /** Whether the address written is that one: the button then sends the new invitation. */
    protected readonly waits       = computed(() => this.invitedBefore() !== null && this.invitedBefore() === this.email().trim());
    protected readonly busy        = signal(false);

    /** The saved presets that give something in this section. */
    protected readonly presets = computed(() => {
        const offer = this.offer();
        return offer === null ? [] : this.saved().filter(p => this.givenBy(p, offer).size > 0);
    });
    protected readonly presetName = computed(() => this.presets().find(p => p.id === this.preset())?.name ?? 'Custom');
    /** The chosen groups the person inviting may not give. */
    protected readonly refusedChosen = computed(() => (this.summary()?.refused ?? []).filter(r => this.groups().has(r.groupId)));
    /** An address, a section with its offer known, and nothing chosen that may not be given. */
    protected readonly ready = computed(() => this.offer() !== null && this.refusedChosen().length === 0
        && /^[^\s@]+@[^\s@]+$/.test(this.email().trim()));
    /** A choice worth keeping as a preset: something given, and not a preset already. */
    protected readonly canSavePreset = computed(() => this.offer() !== null && this.preset() === null && this.groups().size > 0);

    /** What the server answered, below everything that can be chosen. */
    private readonly answer = viewChild<ElementRef<HTMLElement>>('answer');
    private readonly offers = new Subject<string>();
    private readonly asks   = new Subject<{ section: string; groupIds: string[] }>();

    constructor() {
        this.offers.pipe(
            switchMap(key => this.identityApi.getSectionOffer(key).pipe(catchError((err: unknown) => {
                this.loadFailure.set(this.errors.humanize(err));
                return of(null);
            }))),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(offer => { if (offer !== null) this.begin(offer); });
        this.asks.pipe(
            debounceTime(SUMMARY_WAIT_MS),
            switchMap(ask => this.identityApi.invitationSummary(ask.section, ask.groupIds).pipe(
                map(said => ({ said, failed: said === null })),
                catchError(() => of({ said: null, failed: true })),
            )),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe(({ said, failed }) => {
            this.summary.set(said);
            this.summaryFailed.set(failed);
        });
        // The summary is asked again on each change of the section or the choice.
        effect(() => {
            if (this.offer() === null) return;
            this.asks.next({ section: this.section(), groupIds: [...this.groups()] });
        });
    }

    ngOnInit(): void {
        this.load();
    }

    protected load(): void {
        this.loadFailure.set(null);
        forkJoin({
            sections: this.identityApi.getInvitationSections(),
            presets: this.identityApi.getGroupPresets().pipe(catchError(() => of([] as GroupPresetDto[]))),
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: ({ sections, presets }) => {
                this.sections.set(sections);
                this.saved.set(presets);
                const kept = sections.find(s => s.key === this.section()) ?? sections[0];
                if (kept) this.chooseSection(kept.key);
                else this.loadFailure.set('There is no section to invite a person to.');
            },
            error: (err: unknown) => this.loadFailure.set(this.errors.humanize(err)),
        });
    }

    protected chooseSection(key: string): void {
        this.section.set(key);
        this.offer.set(null);
        this.summary.set(null);
        this.loadFailure.set(null);
        this.offers.next(key);
    }

    /** The choice a section begins with: its first preset, or without one what the server suggests, shown in detail. */
    private begin(offer: SectionOfferDto): void {
        this.offer.set(offer);
        const first = this.presets()[0];
        this.detailed.set(first === undefined);
        if (first) {
            this.pickPreset(first);
        } else {
            this.preset.set(null);
            this.groups.set(suggestedGroups(offer));
        }
    }

    /** A preset's groups that this section offers, with the apps its levels need. */
    private givenBy(p: GroupPresetDto, offer: SectionOfferDto): Set<string> {
        const offered = offeredGroups(offer);
        return withTheirApps(offer, new Set(p.groupIds.filter(id => offered.has(id))));
    }

    protected pickPreset(p: GroupPresetDto): void {
        const offer = this.offer();
        if (offer === null) return;
        this.preset.set(p.id);
        this.groups.set(this.givenBy(p, offer));
    }

    /** The Custom card: an empty choice, or the one already made when Custom is what is chosen. */
    protected openCustom(): void {
        if (this.preset() !== null) {
            this.preset.set(null);
            this.groups.set(new Set<string>());
        }
        this.detailed.set(true);
    }

    /** Any change of the apps or the spaces is a choice of its own, no preset's. */
    protected change(groups: Set<string>): void {
        this.preset.set(null);
        this.groups.set(groups);
    }

    /** The choice as a new preset; once saved, it is the one chosen. The invitation still sends groups. */
    protected saveAsPreset(): void {
        const data: GroupPresetDialogData = { preset: null, groupIds: [...this.groups()], section: this.section() };
        this.dialog.open<GroupPresetDto | null>(GroupPresetDialogComponent, { data })
            .closed.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(made => {
                if (!made) return;
                this.saved.set([...this.saved(), made]);
                this.pickPreset(made);
            });
    }

    protected submit(): void {
        if (!this.ready() || this.busy()) {
            return;
        }
        const again = this.waits();
        const email = this.email().trim();
        this.busy.set(true);
        this.refusal.set(null);
        this.invitedBefore.set(null);
        this.identityApi.invite(email, this.section(), [...this.groups()], again).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: made => this.dialogRef.close({ email, mailed: made.mailed !== false, kept: made.letter === 'kept' }),
            error: (err: unknown) => {
                this.busy.set(false);
                if (problemType(err) === NOT_ACCEPTED_YET) this.invitedBefore.set(email);
                this.refusal.set(this.errors.humanize(err));
                // On a small screen the answer comes below what is in sight.
                afterNextRender(() => this.answer()?.nativeElement.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
            },
        });
    }
}
