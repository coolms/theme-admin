import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged, filter, forkJoin, switchMap } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ConfirmDialogService, ToastService } from '@coolms/ui-angular';

import { EmailService } from './email.service';
import {
    type MailboxAccessAction,
    type MailboxAccessAnswer,
    type MailboxAccessCandidate,
    type MailboxAccessLevel,
    type MailboxAccessPerson,
} from './email.types';

const REFUSED: MailboxAccessAnswer = { state: 'denied', reasonText: null };

/**
 * A mailbox's Access section: the people who may use it and how far ("Read", "Read and send", the server's words),
 * the owner first and never changed or removed; a person's level changed in place, a person removed after a
 * question, and "Add person" with a search of the people the server lets this caller find. Every write is its own:
 * nothing waits for a Save. What the caller may do is the server's answer per action; a refused action is not
 * offered, and the server's sentence says why. An action that needs an elevated session is offered with a lock, and
 * the elevation prompt comes with the write.
 */
@Component({
    selector: 'app-mailbox-access-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (loading()) {
            <p class="cms-field-hint" data-test="access-loading">Loading who has access…</p>
        } @else if (failure() !== null) {
            <div class="mas__failed" data-test="access-not-read">
                <span class="cms-field-hint">Who has access could not be read. {{ failure() }}</span>
                <button type="button" class="cms-btn cms-btn-sm" (click)="load()">
                    <i class="bi bi-arrow-clockwise"></i> Retry
                </button>
            </div>
        } @else {
            <ul class="mas__list" aria-label="People with access">
                @for (p of people(); track p.userId) {
                    <li class="mas__row" [attr.data-person]="p.userId">
                        <span class="mas__who">
                            <span class="mas__name">{{ p.person }}</span>
                            @if (p.identifier && p.identifier !== p.person) {
                                <span class="mas__id">{{ p.identifier }}</span>
                            }
                        </span>
                        @if (p.owner) {
                            <span class="mas__owner" data-test="access-owner">Owner</span>
                        } @else {
                            @if (can('email.mailbox.access.change')) {
                                <select class="cms-input mas__level" [attr.aria-label]="'Access of ' + p.person"
                                        [disabled]="busy()" [value]="p.level ?? ''"
                                        (change)="changeLevel(p, $any($event.target).value)">
                                    @for (l of levels(); track l.key) {
                                        <option [value]="l.key" [selected]="l.key === p.level">{{ l.label }}</option>
                                    }
                                </select>
                            } @else {
                                <span class="mas__level-text">{{ p.levelLabel }}</span>
                            }
                            @if (can('email.mailbox.access.revoke')) {
                                <button type="button" class="cms-btn cms-btn-sm cms-btn-ghost" data-test="access-remove"
                                        [disabled]="busy()" [attr.aria-label]="'Remove ' + p.person" (click)="remove(p)">
                                    @if (locked('email.mailbox.access.revoke')) { <i class="bi bi-lock"></i> }
                                    Remove
                                </button>
                            }
                        }
                    </li>
                }
            </ul>
            @if (others() === 0) {
                <p class="cms-field-hint" data-test="access-nobody">No one else has access to this mailbox.</p>
            }
            @for (line of refusals(); track line) {
                <p class="cms-field-hint mas__refused" data-test="access-refused">{{ line }}</p>
            }

            @if (can('email.mailbox.access.grant')) {
                <div class="mas__add" data-test="access-add">
                    <span class="cms-label">Add person</span>
                    <div class="mas__add-row">
                        <div class="mas__search">
                            <input type="search" class="cms-input w-100" placeholder="Name or address"
                                   aria-label="Find a person" [value]="query()" [disabled]="busy()"
                                   (input)="search($any($event.target).value)" />
                            @if (picked() === null && candidates().length > 0) {
                                <ul class="mas__found" aria-label="People found">
                                    @for (c of candidates(); track c.userId) {
                                        <li>
                                            <button type="button" (click)="pick(c)">
                                                <span class="mas__name">{{ c.person }}</span>
                                                @if (c.identifier && c.identifier !== c.person) { <span class="mas__id">{{ c.identifier }}</span> }
                                            </button>
                                        </li>
                                    }
                                </ul>
                            }
                        </div>
                        <select class="cms-input mas__level" aria-label="Access to give" [disabled]="busy()"
                                [value]="newLevel()" (change)="newLevel.set($any($event.target).value)">
                            @for (l of levels(); track l.key) {
                                <option [value]="l.key" [selected]="l.key === newLevel()">{{ l.label }}</option>
                            }
                        </select>
                        <button type="button" class="cms-btn cms-btn-primary cms-btn-sm" data-test="access-grant"
                                [disabled]="busy() || picked() === null || newLevel() === ''" (click)="grant()">
                            @if (locked('email.mailbox.access.grant')) { <i class="bi bi-lock"></i> }
                            Add
                        </button>
                    </div>
                </div>
            }
        }
    `,
    styles: [`
        .mas__list { list-style: none; margin: 0 0 8px; padding: 0; display: flex; flex-direction: column; }
        .mas__row {
            display: flex; align-items: center; gap: 12px;
            padding: 8px 0; border-bottom: 1px solid var(--cms-border);
        }
        .mas__who { display: flex; flex-direction: column; min-width: 0; flex: 1 1 auto; }
        .mas__name { font-size: .8125rem; color: var(--cms-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .mas__id { font-size: .75rem; color: var(--cms-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .mas__owner, .mas__level-text { font-size: .75rem; color: var(--cms-text-secondary); flex: none; }
        .mas__level { width: auto; flex: none; }
        .mas__refused { margin: 4px 0 0; }
        .mas__failed { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .mas__add { margin-top: 16px; display: flex; flex-direction: column; gap: 4px; }
        .mas__add-row { display: flex; gap: 8px; align-items: flex-start; flex-wrap: wrap; }
        .mas__search { flex: 1 1 220px; min-width: 0; }
        /* In the flow, under the search, never floating: the dialog's body scrolls, and nothing is cut. */
        .mas__found {
            margin: 2px 0 0; padding: 4px 0; list-style: none;
            background: var(--cms-surface); border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-md, 8px); box-shadow: var(--cms-shadow-md);
            max-height: 240px; overflow: auto;
        }
        .mas__found button {
            display: flex; flex-direction: column; align-items: flex-start; width: 100%;
            padding: 4px 10px; border: 0; background: none; text-align: left; cursor: pointer; color: var(--cms-text);
        }
        .mas__found button:hover, .mas__found button:focus-visible { background: var(--cms-surface-muted); }
    `],
})
export class MailboxAccessSectionComponent implements OnInit {
    readonly mailboxId = input.required<string>();
    /** The mailbox's owner, as the server names them: listed first; left out when the server gives no name. */
    readonly owner = input<{ userId: string; name: string } | null>(null);

    private readonly email = inject(EmailService);
    private readonly errors = inject(ErrorHandlerService);
    private readonly toast = inject(ToastService);
    private readonly confirm = inject(ConfirmDialogService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly loading = signal(true);
    protected readonly failure = signal<string | null>(null);
    protected readonly busy = signal(false);
    protected readonly levels = signal<readonly MailboxAccessLevel[]>([]);
    protected readonly people = signal<readonly MailboxAccessPerson[]>([]);
    private readonly answers = signal<Record<MailboxAccessAction, MailboxAccessAnswer>>({
        'email.mailbox.access.grant': REFUSED,
        'email.mailbox.access.change': REFUSED,
        'email.mailbox.access.revoke': REFUSED,
    });

    protected readonly query = signal('');
    protected readonly candidates = signal<readonly MailboxAccessCandidate[]>([]);
    protected readonly picked = signal<MailboxAccessCandidate | null>(null);
    protected readonly newLevel = signal('');
    private readonly queries = new Subject<string>();

    /** How many people besides the owner have access. */
    protected readonly others = computed(() => this.people().filter(p => !p.owner).length);

    /** The server's sentences for what this caller may not do here, each once. */
    protected readonly refusals = computed(() => {
        const lines = new Set<string>();
        for (const answer of Object.values(this.answers())) {
            if (answer.state === 'denied' && answer.reasonText) lines.add(answer.reasonText);
        }
        return [...lines];
    });

    ngOnInit(): void {
        this.queries.pipe(
            debounceTime(250),
            distinctUntilChanged(),
            filter(q => q.trim().length > 0),
            switchMap(q => this.email.mailboxAccessCandidates(this.mailboxId(), q.trim())),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: found => {
                const already = new Set(this.people().map(p => p.userId));
                this.candidates.set(found.filter(c => !already.has(c.userId)));
            },
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
        this.load();
    }

    /** Who has access and what the caller may do, read together: the first time, from Retry, and after each write. */
    protected load(): void {
        this.loading.set(this.people().length === 0);
        this.failure.set(null);
        forkJoin([this.email.mailboxAccess(this.mailboxId(), this.owner()), this.email.mailboxAccessCapabilities(this.mailboxId())])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: ([access, answers]) => {
                    this.levels.set(access.levels);
                    this.people.set(access.people);
                    this.answers.set(answers);
                    if (this.newLevel() === '' || !access.levels.some(l => l.key === this.newLevel())) {
                        this.newLevel.set(access.levels[0]?.key ?? '');
                    }
                    this.loading.set(false);
                    this.busy.set(false);
                },
                error: (err: unknown) => {
                    this.failure.set(this.errors.humanize(err));
                    this.loading.set(false);
                    this.busy.set(false);
                },
            });
    }

    protected can(action: MailboxAccessAction): boolean {
        return this.answers()[action].state !== 'denied';
    }

    protected locked(action: MailboxAccessAction): boolean {
        return this.answers()[action].state === 'elevate';
    }

    protected search(q: string): void {
        this.query.set(q);
        this.picked.set(null);
        if (q.trim() === '') this.candidates.set([]);
        this.queries.next(q);
    }

    protected pick(c: MailboxAccessCandidate): void {
        this.picked.set(c);
        this.query.set(!c.identifier || c.identifier === c.person ? c.person : `${c.person} (${c.identifier})`);
        this.candidates.set([]);
    }

    protected grant(): void {
        const who = this.picked();
        const level = this.newLevel();
        if (who === null || level === '') return;
        this.write(this.email.giveMailboxAccess(this.mailboxId(), who.userId, level), () => {
            this.picked.set(null);
            this.query.set('');
        });
    }

    protected changeLevel(p: MailboxAccessPerson, level: string): void {
        if (level === p.level) return;
        this.write(this.email.changeMailboxAccess(this.mailboxId(), p.rowId, level));
    }

    protected remove(p: MailboxAccessPerson): void {
        this.confirm.open({
            title: `Remove ${p.person}?`,
            message: `${p.person} will no longer have access to this mailbox.`,
            confirmLabel: 'Remove',
            danger: true,
        }).pipe(filter(Boolean), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.write(this.email.removeMailboxAccess(this.mailboxId(), p.rowId)));
    }

    /** One write, then the list read again; a refusal is the server's sentence. */
    private write(request: ReturnType<EmailService['removeMailboxAccess']>, done?: () => void): void {
        this.busy.set(true);
        request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                done?.();
                this.load();
            },
            error: (err: unknown) => {
                this.busy.set(false);
                this.toast.error(this.errors.humanize(err));
                this.load();
            },
        });
    }
}
