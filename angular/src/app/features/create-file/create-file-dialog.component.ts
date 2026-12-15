import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
    chooseFormat,
    chooseKind,
    createFileDialog,
    createReady,
    createRequest,
    nameProblem,
    offersCreate,
    setOptions,
    shownExtension,
    typeName,
    type CreatableKind,
    type CreateFileState,
    type NameProblem,
} from '@coolms/ui-client';
import type { FormRenderDefinition } from '@coolms/core-angular';
import { DynamicFormComponent, FileEditorRegistry, ModalComponent, StateComponent } from '@coolms/ui-angular';
import { CreateFileApiService, type CreatedFile } from './create-file-api.service';
import { kindsThatOpenHere } from './opens-here';

/** Where the file goes, and whether only document kinds are offered (Documents) or every kind (File System). */
export interface CreateFileDialogData {
    readonly folder: string;
    readonly documentsOnly: boolean;
    /** The dialog's title: "New document" in Documents, "New file" elsewhere. */
    readonly title?: string;
    /** Offer "From a template..." (Documents, when the folder's space has templates): the host opens that start. */
    readonly fromTemplate?: boolean;
}

/** A file created, or the person chose to start from a template instead. */
export type CreateFileDialogResult =
    | { readonly kind: 'created'; readonly file: CreatedFile }
    | { readonly kind: 'from-template' };

/** The sentence for each way a typed name is refused, as the server refuses it. */
export const NAME_PROBLEM_WORDS: Readonly<Record<NameProblem, string>> = {
    'forbidden-character': 'A name cannot hold / \\ : * ? " < > or |.',
    'control-character': 'A name cannot hold a control character.',
    dots: 'A name cannot hold two dots in a row.',
    'leading-dot': 'A name cannot start with a dot.',
    'too-long': 'This name is too long.',
};

/**
 * Creating a file of a kind in a folder: the kinds the server offers there, the kind and its format, the name typed
 * without its extension with the extension shown beside it (never typed: it follows the format and an option such as
 * Template, .docx becoming .dotx), and the kind's options drawn as a server form. The state and every rule are
 * @coolms/ui-client's create-file core; the server adds the extension and checks every option again.
 */
@Component({
    selector: 'app-create-file-dialog',
    standalone: true,
    imports: [ModalComponent, StateComponent, DynamicFormComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <app-modal [title]="data.title ?? 'New file'" [width]="560">
            @if (loadFailure(); as failure) {
                <cms-state kind="error" title="Could not read what can be created here" [error]="failure" />
            } @else if (state() === null) {
                <cms-state kind="loading" title="Reading what can be created here" />
            } @else if (!offers()) {
                <p class="cf-none" data-test="create-file-none">Nothing can be created in this folder.</p>
            } @else {
                @if (kinds().length > 1) {
                    <div class="cf-kinds" role="radiogroup" aria-label="Kind" data-test="create-file-kinds">
                        @for (k of kinds(); track k.kind) {
                            <label class="cf-kind" [class.is-selected]="k.kind === state()!.kind">
                                <input type="radio" name="cf-kind" [value]="k.kind" [checked]="k.kind === state()!.kind"
                                       [attr.data-test]="'create-file-kind-' + k.kind"
                                       (change)="onKind(k.kind)" />
                                <i class="bi" [class]="'bi-' + iconOf(k)" aria-hidden="true"></i>
                                <span>{{ k.label }}</span>
                            </label>
                        }
                    </div>
                }
                @if (formats().length > 1) {
                    <label class="cms-label" for="cf-format">Format</label>
                    <select id="cf-format" class="cms-input" data-test="create-file-format"
                            [value]="state()!.format ?? ''" (change)="onFormat($any($event.target).value)">
                        @for (f of formats(); track f.format) {
                            <option [value]="f.format">{{ f.label }}</option>
                        }
                    </select>
                }
                <label class="cms-label" for="cf-name">Name</label>
                <div class="cf-name">
                    <input id="cf-name" class="cms-input" data-test="create-file-name" autocomplete="off"
                           [value]="state()!.name"
                           [attr.aria-invalid]="nameSentence() !== null ? 'true' : null"
                           [attr.aria-describedby]="nameSentence() !== null ? 'cf-name-problem' : null"
                           (input)="onName($any($event.target).value)" />
                    @if (extension(); as ext) {
                        <span class="cf-ext" data-test="create-file-extension" aria-label="Extension">.{{ ext }}</span>
                    }
                </div>
                @if (nameSentence(); as said) {
                    <div class="cf-problem" id="cf-name-problem" data-test="create-file-name-problem">{{ said }}</div>
                }
                @if (optionsForm(); as def) {
                    <div class="cf-options" data-test="create-file-options">
                        <app-dynamic-form [formId]="def.id" [context]="'create'" [draft]="def"
                                          [initialValue]="optionValues()" [showActions]="false"
                                          (formChanged)="onOptionsChanged()" />
                    </div>
                }
                @if (refusal(); as said) {
                    <div class="cf-problem" data-test="create-file-refusal">{{ said }}</div>
                }
            }
            <div footer class="cf-footer">
                @if (data.fromTemplate) {
                    <button type="button" class="cms-btn cms-btn-link cf-from-template" data-test="create-file-from-template"
                            (click)="fromTemplate()">From a template...</button>
                }
                <button type="button" class="cms-btn" (click)="close()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary" data-test="create-file-create"
                        [disabled]="!ready() || creating()" (click)="create()">
                    {{ creating() ? 'Creating...' : 'Create' }}
                </button>
            </div>
        </app-modal>
    `,
    styles: [`
        .cf-kinds { display: flex; flex-wrap: wrap; gap: var(--cms-space-2, 8px); margin-bottom: var(--cms-space-3, 12px); }
        .cf-kind {
            display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
            padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px);
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius);
        }
        .cf-kind.is-selected { background: var(--cms-selected-light); color: var(--cms-selected-text); }
        .cf-kind input { position: absolute; opacity: 0; pointer-events: none; }
        .cf-kind:focus-within { outline: 2px solid var(--cms-focus-ring); outline-offset: 1px; }
        .cf-name { display: flex; align-items: center; gap: 6px; }
        .cf-name .cms-input { flex: 1; }
        .cf-ext { color: var(--cms-text-secondary); white-space: nowrap; }
        .cf-options { margin-top: var(--cms-space-3, 12px); }
        .cf-problem { color: var(--cms-danger); margin-top: var(--cms-space-2, 8px); }
        .cf-none { color: var(--cms-text-secondary); }
        .cf-footer { display: flex; justify-content: flex-end; gap: var(--cms-space-2, 8px); }
        .cf-from-template { margin-inline-end: auto; }
    `],
})
export class CreateFileDialogComponent {
    protected readonly data = inject<CreateFileDialogData>(DIALOG_DATA);
    private readonly ref = inject<DialogRef<CreateFileDialogResult | null>>(DialogRef);
    private readonly api = inject(CreateFileApiService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly editors = inject(FileEditorRegistry);

    protected readonly state = signal<CreateFileState | null>(null);
    protected readonly loadFailure = signal<unknown>(null);
    protected readonly creating = signal(false);
    /** The server's refusal of the last create; a refusal of the name is said under the name instead. */
    protected readonly refusal = signal<string | null>(null);
    private readonly nameRefusal = signal<string | null>(null);
    /** Set once the person has typed, so an empty name is not called a problem before they start. */
    private readonly typed = signal(false);

    private readonly optionsComponent = viewChild(DynamicFormComponent);

    protected readonly kinds = computed(() => this.state()?.kinds ?? []);
    protected readonly offers = computed(() => { const s = this.state(); return s !== null && offersCreate(s); });
    protected readonly chosenKind = computed((): CreatableKind | null => {
        const s = this.state();
        return s === null ? null : (s.kinds.find((k) => k.kind === s.kind) ?? null);
    });
    protected readonly formats = computed(() => this.chosenKind()?.formats ?? []);
    protected readonly extension = computed(() => { const s = this.state(); return s === null ? null : shownExtension(s); });
    protected readonly optionsForm = computed((): FormRenderDefinition | null => {
        const options = this.chosenKind()?.options;
        return options !== null && typeof options === 'object' ? (options as FormRenderDefinition) : null;
    });
    protected readonly optionValues = computed((): Record<string, unknown> => ({ ...(this.chosenKind()?.optionValues ?? {}) }));
    protected readonly nameSentence = computed((): string | null => {
        if (this.nameRefusal() !== null) return this.nameRefusal();
        const s = this.state();
        if (s === null || !this.typed()) return null;
        const problem = nameProblem(s);
        return problem === null ? null : NAME_PROBLEM_WORDS[problem];
    });
    protected readonly ready = computed(() => { const s = this.state(); return s !== null && createReady(s); });

    constructor() {
        this.api.kinds(this.data.folder, this.data.documentsOnly)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: (answer) => {
                    // Only kinds that then open here are offered: a file made here must open here.
                    const s = createFileDialog(answer.folder, kindsThatOpenHere(answer.kinds, (mime) => this.editors.hasEditorForMime(mime)));
                    this.state.set(setOptions(s, this.chosenOptionValues(s)));
                },
                error: (err: unknown) => this.loadFailure.set(err),
            });
    }

    protected iconOf(kind: CreatableKind): string {
        return kind.icon !== '' ? kind.icon : 'file-earmark';
    }

    protected onKind(kind: string): void {
        this.update((s) => { const next = chooseKind(s, kind); return setOptions(next, this.chosenOptionValues(next)); });
    }

    protected onFormat(format: string): void {
        this.update((s) => chooseFormat(s, format));
    }

    protected onName(value: string): void {
        this.typed.set(true);
        this.nameRefusal.set(null);
        this.update((s) => typeName(s, value));
    }

    /** The options form changed: its values into the core, which reads the ones that change the extension. */
    protected onOptionsChanged(): void {
        const form = this.optionsComponent();
        if (!form) return;
        const values = form.formGroup().getRawValue() as Record<string, unknown>;
        this.update((s) => setOptions(s, values));
    }

    protected create(): void {
        const s = this.state();
        const request = s === null ? null : createRequest(s);
        if (request === null || this.creating()) return;
        this.creating.set(true);
        this.refusal.set(null);
        this.api.create(request)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: (created) => {
                    this.creating.set(false);
                    this.ref.close({ kind: 'created', file: created });
                },
                error: (err: unknown) => {
                    this.creating.set(false);
                    const refused = CreateFileApiService.refusalOf(err);
                    // A refusal of the name is the name's: said under it.
                    if (refused.field === 'name') this.nameRefusal.set(refused.sentence);
                    else this.refusal.set(refused.sentence);
                },
            });
    }

    protected close(): void {
        this.ref.close(null);
    }

    protected fromTemplate(): void {
        this.ref.close({ kind: 'from-template' });
    }

    private update(change: (s: CreateFileState) => CreateFileState): void {
        const s = this.state();
        if (s === null) return;
        this.refusal.set(null);
        this.state.set(change(s));
    }

    /** The chosen kind's first option values: the options a create starts from before the form reports any. */
    private chosenOptionValues(s: CreateFileState): Record<string, unknown> {
        return { ...(s.kinds.find((k) => k.kind === s.kind)?.optionValues ?? {}) };
    }
}
