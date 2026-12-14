import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { AppConfigState, ElevationService, ErrorHandlerService } from '@coolms/core-angular';
import { map } from 'rxjs';

/** A kind of definition the caller may create, as GET /definitions/kinds answers it. */
export interface DefinitionKind {
    readonly kind: string;
    /** The server's words for the kind ("Process (BPMN)", "Decision table (DMN)"). */
    readonly label: string;
    /** The admin route of the kind's editor (e.g. `designer/bpmn`). */
    readonly editor: string;
    /** The key's pattern, as the server checks it. */
    readonly keyPattern: RegExp | null;
}

/** What the dialog answers: the kind chosen, the new definition's key and, for a workflow, its name if given. */
export interface NewDefinition {
    readonly kind: DefinitionKind;
    readonly key: string;
    /** The new workflow's name, as lists and its editor show it; only a workflow is offered one. */
    readonly name?: string;
}

/** The kinds of an answer that are well formed; a pattern written `/.../` or bare. */
export function kindsOf(answer: unknown): DefinitionKind[] {
    const rows = Array.isArray(answer) ? answer
        : Array.isArray((answer as { member?: unknown } | null)?.member) ? (answer as { member: unknown[] }).member : [];
    return rows.flatMap((r: unknown) => {
        const o = r as Record<string, unknown> | null;
        if (typeof o?.['kind'] !== 'string' || typeof o['label'] !== 'string' || typeof o['editor'] !== 'string') return [];
        let keyPattern: RegExp | null = null;
        const raw = o['keyPattern'];
        if (typeof raw === 'string' && raw !== '') {
            const m = /^\/(.*)\/([a-z]*)$/.exec(raw);
            try { keyPattern = m ? new RegExp(m[1], m[2]) : new RegExp(raw); } catch { keyPattern = null; }
        }
        return [{ kind: o['kind'], label: o['label'], editor: o['editor'], keyPattern }];
    });
}

/**
 * New definition: the kinds the server lets this person create, each in the server's words, and the new
 * definition's key, checked against the kind's pattern. The kind's editor then opens on an empty draft of that key.
 * The server offers an administrator's kinds in an elevated session only: to a person who may elevate and has not, the
 * dialog says so and offers it, and the kinds are read again after.
 */
@Component({
    selector: 'app-new-definition-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="cms-dialog nd">
            <div class="cms-dialog-header">
                <i class="bi bi-plus-lg"></i>
                <span>New definition</span>
                <button type="button" class="cms-dialog-close" (click)="ref.close()" aria-label="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>
            <div class="cms-dialog-body nd__body">
                @if (loading()) {
                    <div class="cms-field-hint">Loading…</div>
                } @else if (failure() !== null) {
                    <div class="cms-field-hint" data-test="kinds-not-read">The kinds could not be read. {{ failure() }}</div>
                } @else if (kinds().length === 0) {
                    @if (!mayElevate()) {
                        <div class="cms-field-hint" data-test="kinds-none">There is no kind of definition you may create.</div>
                    }
                } @else {
                    <fieldset class="nd__kinds">
                        <legend class="cms-label">Kind</legend>
                        @for (k of kinds(); track k.kind) {
                            <label class="nd__kind">
                                <input type="radio" name="nd-kind" [value]="k.kind" [checked]="chosen()?.kind === k.kind"
                                       (change)="chosen.set(k)" [attr.data-kind]="k.kind" />
                                <span>{{ k.label }}</span>
                            </label>
                        }
                    </fieldset>
                    <label class="cms-label" for="nd-key">Key</label>
                    <input id="nd-key" class="cms-input w-100" [value]="key()" (input)="key.set($any($event.target).value)"
                           placeholder="e.g. invoice.approval" autocomplete="off" data-test="new-key" />
                    @if (keyProblem(); as p) { <div class="cms-field-hint nd__problem" data-test="key-problem">{{ p }}</div> }
                    @if (namesIt()) {
                        <label class="cms-label" for="nd-name">Name</label>
                        <input id="nd-name" class="cms-input w-100" [value]="name()" (input)="name.set($any($event.target).value)"
                               maxlength="255" placeholder="e.g. Invoice approval" autocomplete="off" data-test="new-name" />
                        <div class="cms-field-hint">How lists and the designer show it. Left blank, the key is shown.</div>
                    }
                }
                @if (!loading() && failure() === null && mayElevate()) {
                    <div class="nd__elevate" data-test="kinds-elevate">
                        <span class="cms-field-hint">
                            {{ kinds().length === 0 ? 'Creating a definition needs an elevated session.' : 'An elevated session offers more kinds.' }}
                        </span>
                        <button type="button" class="cms-btn cms-btn-sm" (click)="elevate()" data-test="elevate">
                            <i class="bi bi-shield-lock" aria-hidden="true"></i> Elevate
                        </button>
                    </div>
                }
            </div>
            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn cms-btn-sm" (click)="ref.close()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary cms-btn-sm" [disabled]="!ready()" (click)="create()"
                        data-test="new-create">Create</button>
            </div>
        </div>
    `,
    styles: [`
        .nd { width: 440px; max-width: 94vw; }
        .nd__body { display: flex; flex-direction: column; gap: 10px; }
        .nd__kinds { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
        .nd__kind { display: flex; align-items: center; gap: 8px; }
        .nd__problem { color: var(--cms-danger-text); }
        .nd__elevate { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    `],
})
export class NewDefinitionDialogComponent implements OnInit {
    protected readonly ref = inject<DialogRef<NewDefinition>>(DialogRef);
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly errors = inject(ErrorHandlerService);
    private readonly elevation = inject(ElevationService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly loading = signal(true);
    protected readonly failure = signal<string | null>(null);
    protected readonly kinds = signal<readonly DefinitionKind[]>([]);
    protected readonly chosen = signal<DefinitionKind | null>(null);
    protected readonly key = signal('');
    protected readonly name = signal('');
    /** Whether the chosen kind takes a name here: a workflow does; the other kinds are named by their key for now. */
    protected readonly namesIt = computed(() => this.chosen()?.kind === 'workflow');

    /** Why the key cannot be used, in a sentence; null while it can (or is still empty). */
    protected readonly keyProblem = computed(() => {
        const key = this.key().trim();
        const pattern = this.chosen()?.keyPattern ?? null;
        if (key === '' || pattern === null || pattern.test(key)) return null;
        return 'A key starts with a small letter and holds small letters, digits, dots, dashes and underscores.';
    });

    protected readonly ready = computed(() => this.chosen() !== null && this.key().trim() !== '' && this.keyProblem() === null);

    /** Whether this person may elevate and has not: the server may then offer more kinds. */
    protected mayElevate(): boolean {
        return this.elevation.mayElevate() && !this.elevation.elevated();
    }

    ngOnInit(): void {
        this.load();
    }

    /** The Elevate button: the prompt, then the kinds again, elevated here or already in another tab. */
    protected elevate(): void {
        this.elevation.offerFor().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => { if (this.elevation.elevated()) this.load(); },
            error: (err: unknown) => this.failure.set(this.errors.humanize(err)),
        });
    }

    /** The kinds offered now; the kind already chosen stays chosen while it is still offered. */
    private load(): void {
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        this.http.get<unknown>(`${apiBase}/definitions/kinds`).pipe(
            map(kindsOf),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: kinds => {
                this.kinds.set(kinds);
                this.chosen.set(kinds.find(k => k.kind === this.chosen()?.kind) ?? kinds[0] ?? null);
                this.loading.set(false);
            },
            error: (err: unknown) => {
                this.failure.set(this.errors.humanize(err));
                this.loading.set(false);
            },
        });
    }

    protected create(): void {
        const kind = this.chosen();
        if (kind === null || !this.ready()) return;
        const name = this.namesIt() ? this.name().trim() : '';
        this.ref.close({ kind, key: this.key().trim(), ...(name !== '' ? { name } : {}) });
    }
}
