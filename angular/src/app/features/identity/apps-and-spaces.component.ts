import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { OfferedAppDto, OfferedSpaceAppDto, OfferedSpaceDto, SectionOfferDto } from './identity.types';
import { type Groups, hasSomethingIn, levelOf, missingFor, withApp, withLevel, withoutSpace } from './section-offer';

let instances = 0;

/**
 * What a person is given in a section, in two blocks: the apps they use, as chips, and the spaces they are given, a box
 * each with one row per ticked app that keeps content there and the level they have of it. Both are the server's offer,
 * drawn as it came; the value is the set of groups, and a group the offer does not name stays as it is.
 */
@Component({
    selector: 'app-apps-and-spaces',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div role="group" [attr.aria-labelledby]="id + '-apps'" data-test="offer-apps">
            <div class="aas__head">
                <span class="cms-label" [id]="id + '-apps'">Apps in {{ offer().label }}</span>
                <ng-content select="[beside-apps]" />
            </div>
            @if (offer().apps.length > 0) {
                <div class="aas__chips">
                    @for (app of offer().apps; track app.key) {
                        <button type="button" class="aas__chip" [attr.aria-pressed]="groups().has(app.groupId)" [attr.data-app]="app.key"
                                [title]="app.description ?? ''" [disabled]="disabled() || !canToggle(app)" (click)="toggleApp(app)">
                            @if (groups().has(app.groupId)) { <i class="bi bi-check-lg" aria-hidden="true"></i> }
                            {{ app.label }}
                        </button>
                    }
                </div>
                <div class="cms-field-hint">What the person uses. Each app comes with the person's own space.</div>
                @for (app of offer().apps; track app.key) {
                    @if (needed(app); as names) {
                        <div class="cms-field-hint" data-test="offer-needs">{{ app.label }} needs {{ names }}.</div>
                    }
                }
                @for (app of offer().apps; track app.key) {
                    @if (refusedReason(app.groupId); as why) {
                        <div class="aas__refused" data-test="offer-refused">{{ app.label }}: {{ why }}</div>
                    }
                }
            } @else {
                <div class="cms-field-hint">This section has no app to give.</div>
            }
        </div>

        @if (offer().spaces.length > 0) {
            <div class="aas__spaces" role="group" [attr.aria-labelledby]="id + '-spaces'" data-test="offer-spaces">
                <div class="cms-label" [id]="id + '-spaces'">Spaces</div>
                @for (space of given(); track space.key) {
                    <section class="aas__space" [attr.data-space]="space.key" [attr.aria-label]="space.label">
                        <div class="aas__head">
                            <strong>{{ space.label }}</strong>
                            <button type="button" class="cms-btn cms-btn-sm" [attr.aria-label]="'Remove ' + space.label"
                                    [disabled]="disabled()" (click)="removeSpace(space)">Remove</button>
                        </div>
                        @for (app of rowsOf(space); track app.key) {
                            <div class="aas__row" [attr.data-row]="app.key">
                                <span>{{ app.label }}</span>
                                <div class="aas__levels" role="radiogroup" [attr.aria-label]="app.label + ' in ' + space.label">
                                    @for (level of app.levels; track level.key) {
                                        <label class="aas__level" [class.aas__level--on]="levelIn(app) === level.key" [title]="level.description ?? ''">
                                            <input type="radio" class="aas__radio" [name]="id + '-' + space.key + '-' + app.key"
                                                   [attr.data-level]="level.key" [checked]="levelIn(app) === level.key"
                                                   [disabled]="disabled()" (change)="setLevel(app, level.key)">
                                            {{ level.label }}
                                        </label>
                                    }
                                </div>
                                @for (level of app.levels; track level.key) {
                                    @if (refusedReason(level.groupId); as why) {
                                        <div class="aas__refused" data-test="offer-refused">{{ why }}</div>
                                    }
                                }
                            </div>
                        } @empty {
                            <div class="cms-field-hint">No app ticked above keeps content in this space.</div>
                        }
                    </section>
                }
                @if (others().length > 0) {
                    <div class="aas__add">
                        <input type="search" class="cms-input" placeholder="Find a space to add" aria-label="Find a space to add"
                               data-test="offer-find-space" autocomplete="off" [attr.list]="id + '-others'" [value]="wanted()"
                               [disabled]="disabled()" (input)="wanted.set($any($event.target).value)"
                               (keydown.enter)="$event.preventDefault(); addSpace()">
                        <datalist [id]="id + '-others'">
                            @for (space of others(); track space.key) { <option [value]="space.label"></option> }
                        </datalist>
                        <button type="button" class="cms-btn" data-test="offer-add-space" [disabled]="disabled() || found() === null"
                                (click)="addSpace()">Add space</button>
                    </div>
                }
                <div class="cms-field-hint">
                    What the person sees of the shared. Only the spaces given are listed. A level is offered only for an app ticked above.
                </div>
            </div>
        }
    `,
    styles: [`
        .aas__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cms-space-2, 8px); }
        .aas__chips { display: flex; flex-wrap: wrap; gap: var(--cms-space-2, 8px); margin: var(--cms-space-1, 4px) 0; }
        .aas__chip { border: 1px solid var(--cms-border); border-radius: 999px; background: var(--cms-surface); color: var(--cms-text-secondary);
            padding: 4px 12px; font: inherit; font-size: .875rem; cursor: pointer; }
        .aas__chip[aria-pressed='true'] { background: var(--cms-selected-light); color: var(--cms-selected-text);
            border-color: var(--cms-selected-text); }
        .aas__chip:disabled { cursor: default; opacity: .6; }
        .aas__spaces { display: flex; flex-direction: column; gap: var(--cms-space-2, 8px); margin-top: var(--cms-space-4, 16px); }
        .aas__space { display: flex; flex-direction: column; gap: var(--cms-space-2, 8px); padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px);
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius-md, 8px); }
        .aas__row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cms-space-1, 4px) var(--cms-space-2, 8px); }
        .aas__levels { display: inline-flex; border: 1px solid var(--cms-btn-border); border-radius: var(--cms-radius-sm, 4px); overflow: hidden; }
        .aas__level { position: relative; padding: 4px 10px; background: var(--cms-surface); color: var(--cms-text-secondary);
            font-size: .8125rem; cursor: pointer; }
        .aas__level + .aas__level { border-left: 1px solid var(--cms-btn-border); }
        .aas__level--on { background: var(--cms-selected-light); color: var(--cms-selected-text); font-weight: 600; }
        .aas__level:focus-within { outline: 2px solid var(--cms-focus-ring, #7c4d00); outline-offset: -2px; }
        .aas__radio { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: inherit; }
        .aas__add { display: flex; gap: var(--cms-space-2, 8px); }
        .aas__add .cms-input { flex: 1; min-width: 0; }
        .aas__refused { flex-basis: 100%; color: var(--cms-danger-text); font-size: .8125rem; }
        @media (max-width: 480px) {
            .aas__row { flex-direction: column; align-items: flex-start; }
        }
    `],
})
export class AppsAndSpacesComponent {
    readonly offer    = input.required<SectionOfferDto>();
    readonly groups   = input.required<Groups>();
    /** The groups the person giving may not give, with why. */
    readonly refused  = input<readonly { groupId: string; reason: string }[]>([]);
    readonly disabled = input(false);
    readonly groupsChange = output<Set<string>>();

    protected readonly id = `aas-${++instances}`;
    /** What is written in the field that finds a space. */
    protected readonly wanted = signal('');
    /** The spaces whose box stays open though nothing in them is given (yet). */
    private readonly kept = signal<ReadonlySet<string>>(new Set<string>());

    protected readonly given = computed(() => this.offer().spaces.filter(s => this.kept().has(s.key) || hasSomethingIn(s, this.groups())));
    protected readonly others = computed(() => {
        const given = new Set(this.given().map(s => s.key));
        return this.offer().spaces.filter(s => !given.has(s.key));
    });
    /** The space the field means: the one of that name, or the only one whose name holds what is written. */
    protected readonly found = computed<OfferedSpaceDto | null>(() => {
        const words = this.wanted().trim().toLowerCase();
        if (words === '') return null;
        const exact = this.others().find(s => s.label.toLowerCase() === words);
        const like = this.others().filter(s => s.label.toLowerCase().includes(words));
        return exact ?? (like.length === 1 ? like[0] : null);
    });

    /** The ticked apps that keep content in a space. */
    protected rowsOf(space: OfferedSpaceDto): readonly OfferedSpaceAppDto[] {
        const ticked = new Set(this.offer().apps.filter(a => this.groups().has(a.groupId)).map(a => a.key));
        return space.apps.filter(a => ticked.has(a.key));
    }

    /** The apps this one needs and the person has not, by name; empty when there are none. */
    protected needed(app: OfferedAppDto): string {
        return missingFor(this.offer(), this.groups(), app).map(other => other.label).join(' and ');
    }

    /** An app that needs another is ticked only with it; one already given can always be taken. */
    protected canToggle(app: OfferedAppDto): boolean {
        return this.groups().has(app.groupId) || this.needed(app) === '';
    }

    protected levelIn(app: OfferedSpaceAppDto): string | null {
        return levelOf(app, this.groups());
    }

    protected refusedReason(groupId: string | null): string | null {
        if (groupId === null || !this.groups().has(groupId)) return null;
        return this.refused().find(r => r.groupId === groupId)?.reason ?? null;
    }

    protected toggleApp(app: OfferedAppDto): void {
        this.keepBoxes();
        this.groupsChange.emit(withApp(this.offer(), this.groups(), app, !this.groups().has(app.groupId)));
    }

    protected setLevel(app: OfferedSpaceAppDto, key: string): void {
        this.keepBoxes();
        this.groupsChange.emit(withLevel(this.groups(), app, key));
    }

    protected removeSpace(space: OfferedSpaceDto): void {
        this.keepBoxes(space.key);
        this.groupsChange.emit(withoutSpace(this.groups(), space));
    }

    protected addSpace(): void {
        const space = this.found();
        if (space === null || this.disabled()) return;
        this.kept.set(new Set([...this.kept(), space.key]));
        this.wanted.set('');
        // A change like any other, though it gives nothing yet.
        this.groupsChange.emit(new Set(this.groups()));
    }

    /** A box is closed by Remove alone: one whose last level is taken away stays, so that it can be given again. */
    private keepBoxes(except: string | null = null): void {
        this.kept.set(new Set(this.given().map(s => s.key).filter(key => key !== except)));
    }
}
