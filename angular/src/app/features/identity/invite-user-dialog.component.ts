import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ModalComponent } from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';
import type { InvitationSectionDto, InvitationSpaceDto } from './identity.types';

/** The server's type for an address that was invited before and has not accepted yet. */
const NOT_ACCEPTED_YET = '/errors/identity/invitation-not-accepted-yet';

/** The type a refused answer declares; null when it declares none. */
function problemType(err: unknown): string | null {
    const body: unknown = err instanceof HttpErrorResponse ? err.error : null;
    const type = body !== null && typeof body === 'object' ? (body as Record<string, unknown>)['type'] : null;
    return typeof type === 'string' ? type : null;
}

/** Who was invited, and whether the mail with the link could be handed over for sending. */
export interface InvitedPerson {
    readonly email:  string;
    readonly mailed: boolean;
}

/**
 * Inviting a person: their address, the section they sign in to, and for each space the modules they get there. The
 * sections, the spaces, the modules and which of them start ticked are the server's.
 * Closes with what came of it, or null when nobody was invited.
 */
@Component({
    selector: 'app-invite-user-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent],
    template: `
        <app-modal title="Invite user" [width]="520">
            <form (submit)="$event.preventDefault(); submit()">
                <label class="cms-label" for="iud-email">Email address</label>
                <input id="iud-email" class="cms-input iud-email" type="email" autocomplete="off" required data-test="invite-email"
                       [value]="email()" (input)="email.set($any($event.target).value)" aria-describedby="iud-hint">
                <div class="cms-field-hint" id="iud-hint">The invitation is sent here. The person chooses their own password.</div>

                @if (loadFailure(); as words) {
                    <div class="iud-said" role="alert" data-test="invite-load-failure">{{ words }}</div>
                    <button type="button" class="cms-btn cms-btn-sm" data-test="invite-retry" (click)="load()">Try again</button>
                } @else if (spaces() === null) {
                    <p class="cms-field-hint iud-space" role="status">Loading what can be given...</p>
                } @else {
                    <label class="cms-label iud-space" for="iud-section">Section</label>
                    <select id="iud-section" class="cms-input iud-email" data-test="invite-section" aria-describedby="iud-section-hint"
                            (change)="section.set($any($event.target).value)">
                        @for (s of sections(); track s.key) {
                            <option [value]="s.key" [selected]="s.key === section()">{{ s.label }}</option>
                        }
                    </select>
                    <div class="cms-field-hint" id="iud-section-hint">Where the person signs in.</div>
                    @for (space of spaces(); track space.key) {
                        <fieldset class="iud-space" [attr.data-space]="space.key">
                            <legend class="cms-label">{{ space.label }}</legend>
                            @for (module of space.modules; track module.groupId) {
                                <label class="iud-module">
                                    <input type="checkbox" [attr.data-module]="module.key" [checked]="chosen().has(module.groupId)"
                                           (change)="choose(module.groupId, $any($event.target).checked)">
                                    <span>
                                        {{ module.label }}
                                        @if (module.description) {
                                            <span class="cms-field-hint iud-what">{{ module.description }}</span>
                                        }
                                    </span>
                                </label>
                            }
                        </fieldset>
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
                    <button type="button" class="cms-btn" (click)="dialogRef.close(null)">Cancel</button>
                    <button type="submit" class="cms-btn cms-btn-primary" data-test="invite-send" [disabled]="!ready() || busy()">Invite</button>
                </div>
            </form>
        </app-modal>
    `,
    styles: [`
        .iud-email { width: 100%; }
        .iud-space { margin: var(--cms-space-4, 16px) 0 0; padding: 0; border: 0; min-width: 0; }
        .iud-module { display: flex; align-items: flex-start; gap: var(--cms-space-2, 8px); padding: var(--cms-space-1, 4px) 0; cursor: pointer; }
        .iud-module input { margin-top: 3px; }
        .iud-what { display: block; }
        .iud-said { margin: var(--cms-space-4, 16px) 0 var(--cms-space-2, 8px); color: var(--cms-danger-text); overflow-wrap: anywhere; }
        .iud-actions { display: flex; justify-content: flex-end; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-4, 16px); }
    `],
})
export class InviteUserDialogComponent implements OnInit {
    private readonly identityApi = inject(IdentityApiService);
    private readonly errors      = inject(ErrorHandlerService);
    private readonly destroyRef  = inject(DestroyRef);
    readonly dialogRef           = inject<DialogRef<InvitedPerson | null>>(DialogRef);

    protected readonly email       = signal('');
    protected readonly sections    = signal<readonly InvitationSectionDto[]>([]);
    protected readonly section     = signal('');
    /** The spaces that offer a module; null until the server has answered. */
    protected readonly spaces      = signal<readonly InvitationSpaceDto[] | null>(null);
    protected readonly chosen      = signal<ReadonlySet<string>>(new Set<string>());
    protected readonly loadFailure = signal<string | null>(null);
    protected readonly refusal     = signal<string | null>(null);
    /** The address the server says was invited before and has not accepted: a new invitation can be sent to it. */
    protected readonly invitedBefore = signal<string | null>(null);
    protected readonly busy        = signal(false);
    /** An address, a section, and the modules known: a person is never invited without the sender seeing what they get. */
    protected readonly ready       = computed(() => this.spaces() !== null && this.section() !== '' && /^[^\s@]+@[^\s@]+$/.test(this.email().trim()));

    ngOnInit(): void {
        this.load();
    }

    protected load(): void {
        this.loadFailure.set(null);
        forkJoin({
            sections: this.identityApi.getInvitationSections(),
            spaces: this.identityApi.getInvitationSpaces(),
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: ({ sections, spaces }) => {
                this.sections.set(sections);
                this.section.set(sections[0]?.key ?? '');
                const offered = spaces.filter(s => s.modules.length > 0);
                this.chosen.set(new Set(offered.flatMap(s => s.modules).filter(m => m.on).map(m => m.groupId)));
                this.spaces.set(offered);
            },
            error: (err: unknown) => this.loadFailure.set(this.errors.humanize(err)),
        });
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
