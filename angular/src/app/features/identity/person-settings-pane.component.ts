import { HttpErrorResponse } from '@angular/common/http';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    signal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AppConfigState, CmsLoaderComponent, ErrorHandlerService } from '@coolms/core-angular';
import { Store } from '@ngxs/store';
import { forkJoin } from 'rxjs';

import { type ModuleSettingsBlockDto } from '../settings/module-settings.types';
import { ModuleSettingsService } from '../settings/module-settings.service';
import { colourInForce, optionsFor } from './declared-options';
import { type DeclaredKey, type DeclaredSection, DeclaredSettingsService } from './declared-settings.service';

interface Row {
    readonly section: DeclaredSection;
    readonly key: DeclaredKey;
    /** The block's key for the installation's value; null when the setting has none, or none that can be drawn. */
    readonly valueKey: string | null;
    /** The block's key for the lock; null when the setting cannot be locked. */
    readonly lockKey: string | null;
    readonly list: boolean;
}

/** A list of the declared choices, each at most once. */
function isList(key: DeclaredKey): boolean {
    return 'structure' === key.type && (key.choices ?? []).length > 0;
}

/** Whether two values of the block say the same; the order of a list says nothing. */
function same(a: unknown, b: unknown): boolean {
    return Array.isArray(a) && Array.isArray(b)
        ? a.length === b.length && a.every(one => b.includes(one))
        : a === b;
}

/**
 * What people may set, for the whole installation: each setting's default for people who have chosen nothing, and
 * whether it is locked. Identity's guest in the settings pane, drawn from what the server declares.
 *
 * A save replaces the block, so what was stored is sent back with the changes. A value equal to its default is left
 * out: stored, it would hide every later change to that default from people who chose nothing.
 */
@Component({
    selector: 'app-person-settings-pane',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CmsLoaderComponent],
    styles: [`
        :host { display: block; }
        .section-title { margin: 16px 0 8px; font-size: 14px; font-weight: 600; color: var(--cms-text); }
        .row {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            gap: 8px 16px;
            align-items: end;
            max-width: 560px;
            margin-bottom: 12px;
        }
        .row-label { display: block; margin-bottom: 4px; font-size: 13px; font-weight: 500; color: var(--cms-text); }
        .row-colour { width: 48px; height: 32px; padding: 2px; }
        .row-list { display: flex; flex-wrap: wrap; gap: 6px 16px; }
        .row-choice { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--cms-text); }
        .row-lock { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--cms-text); }
        .row-none { margin-left: 8px; font-size: 12px; color: var(--cms-text-muted); }
        .note { margin: 0 0 12px; font-size: 13px; color: var(--cms-text-muted); }
        .form-error { margin: 0 0 12px; font-size: 13px; color: var(--cms-danger); }
    `],
    template: `
        @if (loading()) {
            <cms-loader [inline]="true" />
        } @else if (0 === groups().length && error(); as message) {
            <p class="form-error" role="alert">{{ message }}</p>
        } @else {
            <p class="note">
                The default applies to people who have chosen nothing. A locked setting applies to everyone, and they
                see "Set by your administrator".
            </p>
            @for (group of groups(); track group.section) {
                <h3 class="section-title">{{ group.label }}</h3>
                @for (row of group.rows; track row.key.key) {
                    <div class="row">
                        <div>
                            @if (row.valueKey; as valueKey) {
                                @if (row.list) {
                                    <span class="row-label" [id]="valueKey + '.label'">{{ row.key.label }}</span>
                                } @else {
                                    <label class="row-label" [attr.for]="valueKey">{{ row.key.label }}</label>
                                }
                                @switch (row.list ? 'list' : row.key.type) {
                                    @case ('list') {
                                        <div class="row-list" role="group" [attr.aria-labelledby]="valueKey + '.label'">
                                            @for (o of options(row, valueKey); track o.value) {
                                                <label class="row-choice">
                                                    <input type="checkbox"
                                                           [checked]="chosen(valueKey).includes(o.value)"
                                                           (change)="setChosen(row, valueKey, o.value, $event)" />
                                                    {{ o.label }}
                                                </label>
                                            }
                                        </div>
                                    }
                                    @case ('colour') {
                                        <input class="cms-input row-colour"
                                               type="color"
                                               [id]="valueKey"
                                               [value]="value(valueKey) ?? colourInForce()"
                                               (change)="setText(valueKey, $event)" />
                                        @if (null === value(valueKey)) {
                                            <span class="row-none">None set</span>
                                        }
                                    }
                                    @default {
                                        <select class="cms-input" [id]="valueKey" (change)="setText(valueKey, $event)">
                                            @for (o of options(row, valueKey); track o.value) {
                                                <option [value]="o.value" [selected]="o.value === value(valueKey)">{{ o.label }}</option>
                                            }
                                        </select>
                                    }
                                }
                            } @else {
                                <span class="row-label">{{ row.key.label }}</span>
                            }
                        </div>
                        @if (row.lockKey; as lockKey) {
                            <label class="row-lock">
                                <span class="cms-toggle">
                                    <input type="checkbox"
                                           [checked]="value(lockKey) === true"
                                           (change)="setChecked(lockKey, $event)" />
                                    <span class="cms-toggle__slider"></span>
                                </span>
                                Locked
                            </label>
                        }
                    </div>
                }
            }
            @if (error(); as message) {
                <p class="form-error" role="alert">{{ message }}</p>
            }
            <button type="button"
                    class="cms-btn cms-btn-primary"
                    [disabled]="saving() || !changed()"
                    (click)="save()">
                @if (saving()) {
                    <cms-loader [inline]="true" />
                }
                Save changes
            </button>
        }
    `,
})
export class PersonSettingsPaneComponent {
    private readonly declared = inject(DeclaredSettingsService);
    private readonly blocks = inject(ModuleSettingsService);
    private readonly store = inject(Store);
    private readonly errors = inject(ErrorHandlerService);
    private readonly destroyRef = inject(DestroyRef);

    /** Which block this pane edits, as the settings pane hands every guest. */
    readonly settingKey = input.required<string>();
    /** Moves when the block is saved or reset around this pane, so it reads again. */
    readonly revision = input(0);

    protected readonly loading = signal(true);
    protected readonly saving = signal(false);
    protected readonly error = signal<string | null>(null);
    private readonly sections = signal<ReadonlyArray<DeclaredSection>>([]);
    private readonly held = signal<Readonly<Record<string, unknown>>>({});
    private readonly stored = signal<Readonly<Record<string, unknown>>>({});
    private readonly defaults = signal<Readonly<Record<string, unknown>>>({});
    private readonly edits = signal<Readonly<Record<string, unknown>>>({});

    protected readonly changed = computed(() => Object.keys(this.edits()).length > 0);
    /** Only what the block holds a key for: a setting with neither a default nor a lock has nothing to set here. */
    protected readonly groups = computed(() => {
        const held = this.held();
        return this.sections()
            .map(section => ({
                section: section.section,
                label: section.label,
                rows: section.keys
                    .map((key): Row => {
                        const name = `${section.section}.${key.key}`;
                        return {
                            section,
                            key,
                            valueKey: name in held && ('structure' !== key.type || isList(key)) ? name : null,
                            lockKey: `${name}.locked` in held ? `${name}.locked` : null,
                            list: isList(key),
                        };
                    })
                    .filter(row => null !== row.valueKey || null !== row.lockKey),
            }))
            .filter(group => group.rows.length > 0);
    });

    constructor() {
        effect(() => {
            this.settingKey();
            this.revision();
            untracked(() => this.read());
        });
    }

    protected readonly colourInForce = colourInForce;

    protected value(blockKey: string): unknown {
        const edits = this.edits();
        return blockKey in edits ? edits[blockKey] : this.held()[blockKey];
    }

    protected options(row: Row, valueKey: string): ReadonlyArray<{ readonly value: string; readonly label: string }> {
        const locales = this.store.selectSnapshot(AppConfigState.manifest)?.supportedLocales ?? [];
        // Not offered as a default, but shown when the block holds it: the select says what is held.
        const held = this.held()[valueKey];
        const options = optionsFor(row.key, locales, held);
        return 'timezone' === row.key.type && 'automatic' !== held
            ? options.filter(o => 'automatic' !== o.value)
            : options;
    }

    protected chosen(blockKey: string): ReadonlyArray<unknown> {
        const value = this.value(blockKey);
        return Array.isArray(value) ? value : [];
    }

    /** The list goes in the order in which its choices are declared. */
    protected setChosen(row: Row, blockKey: string, choice: string, event: Event): void {
        const on = (event.target as HTMLInputElement).checked;
        const chosen = this.chosen(blockKey);
        this.edit(blockKey, (row.key.choices ?? []).filter(one => one === choice ? on : chosen.includes(one)));
    }

    protected setText(blockKey: string, event: Event): void {
        this.edit(blockKey, (event.target as HTMLInputElement | HTMLSelectElement).value);
    }

    protected setChecked(blockKey: string, event: Event): void {
        this.edit(blockKey, (event.target as HTMLInputElement).checked);
    }

    protected save(): void {
        this.saving.set(true);
        this.error.set(null);
        this.blocks.save(this.settingKey(), this.body())
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: block => {
                    this.adopt(block);
                    this.saving.set(false);
                },
                error: (err: unknown) => {
                    this.saving.set(false);
                    const detail = err instanceof HttpErrorResponse
                        ? (err.error as { detail?: unknown } | null)?.detail
                        : null;
                    this.error.set('string' === typeof detail ? detail : 'These settings could not be saved.');
                },
            });
    }

    /** What was stored and what changed, without what only repeats a default. */
    private body(): Record<string, unknown> {
        const defaults = this.defaults();
        return Object.fromEntries(Object.entries({ ...this.stored(), ...this.edits() })
            .filter(([key, value]) => !same(value, defaults[key])));
    }

    private read(): void {
        forkJoin([this.declared.read(), this.blocks.get(this.settingKey())])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: ([sections, block]) => {
                    this.sections.set(sections);
                    this.adopt(block);
                    this.loading.set(false);
                },
                error: (err: unknown) => {
                    this.loading.set(false);
                    this.error.set(this.errors.humanize(err));
                },
            });
    }

    private adopt(block: ModuleSettingsBlockDto): void {
        this.held.set(block.effective);
        this.stored.set(block.data);
        this.defaults.set(block.defaults);
        this.edits.set({});
        this.error.set(null);
    }

    private edit(blockKey: string, value: unknown): void {
        this.edits.update(edits => {
            const { [blockKey]: _dropped, ...rest } = edits;
            return same(value, this.held()[blockKey]) ? rest : { ...rest, [blockKey]: value };
        });
    }
}
