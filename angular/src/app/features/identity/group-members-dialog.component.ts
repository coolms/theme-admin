import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject, debounceTime, distinctUntilChanged, filter, switchMap } from 'rxjs';
import { ErrorHandlerService, isElevationRefusal } from '@coolms/core-angular';
import { ElevationCoverComponent, ElevationRequiredComponent, ToastService } from '@coolms/ui-angular';
import { IdentityApiService } from './identity-api.service';
import type { GroupMemberCandidateDto, GroupMemberDto, IdentityGroupDto } from './identity.types';

/**
 * Who belongs to one group: its members by name, each marked when the group is their primary one or when they are
 * deactivated; Remove on each, and Add with a search of the people the server lets this caller add. Every change
 * needs an elevated session: refused for want of one, the Elevate state stands in place, and the change is made again
 * after it. Every other refusal is the server's own sentence (the last administrator, a primary group, a module's
 * group), shown as it comes.
 */
@Component({
    selector: 'app-group-members-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ElevationCoverComponent, ElevationRequiredComponent],
    template: `
        <div class="cms-dialog gm">
            <cms-elevation-cover />
            <div class="cms-dialog-header">
                <i class="bi bi-people"></i>
                <span>Members: {{ title }}</span>
                <button type="button" class="cms-dialog-close" (click)="close()" aria-label="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>
            <div class="cms-dialog-body gm__body">
                @if (elevationFor() !== null) {
                    <cms-elevation-required data-test="members-elevation-required" (elevated)="afterElevation()" />
                } @else if (loading()) {
                    <div class="cms-field-hint">Loading…</div>
                } @else if (failure() !== null) {
                    <div class="cms-field-hint" data-test="members-not-read">The members could not be read. {{ failure() }}</div>
                    <div>
                        <button type="button" class="cms-btn cms-btn-sm" (click)="load()">
                            <i class="bi bi-arrow-clockwise"></i> Retry
                        </button>
                    </div>
                } @else {
                    @if (members().length === 0) {
                        <p class="cms-field-hint" data-test="members-empty">No one belongs to this group.</p>
                    } @else {
                        <ul class="gm__list" data-test="members">
                            @for (m of members(); track m.id) {
                                <li class="gm__row" [attr.data-member]="m.id">
                                    <span class="gm__name">{{ m.name || 'No name' }}</span>
                                    @if (m.primary) { <span class="gm__tag" data-test="member-primary">Primary group</span> }
                                    @if (m.state === 'deactivated') { <span class="gm__tag" data-test="member-deactivated">Deactivated</span> }
                                    <button type="button" class="cms-btn cms-btn-sm gm__remove" [disabled]="busy()"
                                            (click)="remove(m)" [attr.aria-label]="'Remove ' + (m.name || 'No name')">Remove</button>
                                </li>
                            }
                        </ul>
                    }
                    <div class="gm__add">
                        <label class="cms-label" for="gm-find">Add a person</label>
                        <input id="gm-find" type="search" class="cms-input w-100" placeholder="Name or address"
                               [value]="query()" [disabled]="busy()" (input)="search($any($event.target).value)" />
                        @if (candidates().length > 0) {
                            <ul class="gm__found" aria-label="People found">
                                @for (c of candidates(); track c.userId) {
                                    <li>
                                        <button type="button" [disabled]="busy()" (click)="add(c)">
                                            <span>{{ c.name || 'No name' }}</span>
                                            @if (c.identifier && c.identifier !== c.name) { <span class="gm__id">{{ c.identifier }}</span> }
                                        </button>
                                    </li>
                                }
                            </ul>
                        }
                    </div>
                }
            </div>
            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn cms-btn-sm" (click)="close()">Close</button>
            </div>
        </div>
    `,
    styles: [`
        .gm { width: 520px; max-width: 94vw; }
        .gm__body { display: flex; flex-direction: column; gap: 14px; }
        .gm__list { list-style: none; margin: 0; padding: 0; max-height: 320px; overflow: auto; }
        .gm__row { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--cms-border); }
        .gm__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .gm__tag { padding: 0 6px; border-radius: 999px; background: var(--cms-surface-alt); font-size: .6875rem; }
        .gm__found { list-style: none; margin: 2px 0 0; padding: 4px 0; border: 1px solid var(--cms-border);
                     border-radius: var(--cms-radius-md, 8px); max-height: 200px; overflow: auto; }
        .gm__found button { display: flex; flex-direction: column; align-items: flex-start; width: 100%; padding: 4px 10px;
                            border: 0; background: none; text-align: left; cursor: pointer; color: var(--cms-text); }
        .gm__found button:hover, .gm__found button:focus-visible { background: var(--cms-surface-muted); }
        .gm__id { font-size: .75rem; color: var(--cms-text-muted); }
    `],
})
export class GroupMembersDialogComponent implements OnInit {
    protected readonly data = inject<IdentityGroupDto>(DIALOG_DATA);
    private readonly ref = inject<DialogRef<boolean>>(DialogRef);
    private readonly identityApi = inject(IdentityApiService);
    private readonly toast = inject(ToastService);
    private readonly errors = inject(ErrorHandlerService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly title = this.data.label || this.data.name;
    protected readonly members = signal<readonly GroupMemberDto[]>([]);
    protected readonly loading = signal(true);
    protected readonly failure = signal<string | null>(null);
    protected readonly busy = signal(false);
    protected readonly query = signal('');
    protected readonly candidates = signal<readonly GroupMemberCandidateDto[]>([]);
    /** The change refused for want of elevation, made again once the person has elevated; null when none waits. */
    protected readonly elevationFor = signal<(() => void) | null>(null);
    private changed = false;
    private readonly queries = new Subject<string>();

    ngOnInit(): void {
        this.queries.pipe(
            debounceTime(250),
            distinctUntilChanged(),
            filter(q => q.trim().length > 0),
            switchMap(q => this.identityApi.groupMemberCandidates(this.data.id, q.trim())),
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: found => {
                const already = new Set(this.members().map(m => m.id));
                this.candidates.set(found.filter(c => !already.has(c.userId)));
            },
            error: (err: unknown) => this.toast.error(this.errors.humanize(err)),
        });
        this.load();
    }

    load(): void {
        this.loading.set(true);
        this.failure.set(null);
        this.identityApi.listGroupMembers(this.data.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: rows => { this.members.set(rows); this.loading.set(false); },
            error: (err: unknown) => {
                this.loading.set(false);
                if (isElevationRefusal(err)) {
                    this.elevationFor.set(() => this.load());
                    return;
                }
                this.failure.set(this.errors.humanize(err));
            },
        });
    }

    /** The list read again after a change, in the server's order, without the loading state. */
    private reread(): void {
        this.identityApi.listGroupMembers(this.data.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: rows => this.members.set(rows),
            error: () => undefined,
        });
    }

    search(q: string): void {
        this.query.set(q);
        if (q.trim() === '') this.candidates.set([]);
        this.queries.next(q);
    }

    add(person: GroupMemberCandidateDto): void {
        this.busy.set(true);
        this.identityApi.addGroupMember(this.data.id, person.userId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.busy.set(false);
                this.changed = true;
                this.query.set('');
                this.candidates.set([]);
                this.reread();
            },
            error: (err: unknown) => this.refused(err, () => this.add(person)),
        });
    }

    remove(member: GroupMemberDto): void {
        this.busy.set(true);
        this.identityApi.removeGroupMember(this.data.id, member.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.busy.set(false);
                this.changed = true;
                this.members.set(this.members().filter(m => m.id !== member.id));
            },
            error: (err: unknown) => this.refused(err, () => this.remove(member)),
        });
    }

    /** After the person elevated: the change that waited for it is made again. */
    protected afterElevation(): void {
        const again = this.elevationFor();
        this.elevationFor.set(null);
        again?.();
    }

    close(): void {
        this.ref.close(this.changed);
    }

    /** A refused change: for want of elevation, Elevate and then the change again; otherwise the server's sentence. */
    private refused(err: unknown, again: () => void): void {
        this.busy.set(false);
        if (isElevationRefusal(err)) {
            this.elevationFor.set(again);
            return;
        }
        this.toast.error(this.errors.humanize(err));
    }
}
