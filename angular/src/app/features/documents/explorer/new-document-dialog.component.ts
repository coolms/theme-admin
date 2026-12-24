import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { refusalWords } from '@coolms/core-angular';
import { ModalComponent, StateComponent } from '@coolms/ui-angular';
import type { DocumentTemplate } from '../shared/document-explorer.types';
import { FormatInfoService } from './format-info.service';
import { keepsWhatIsTyped } from '../../../shared/keeps-what-is-typed';

/** Where the new document goes, and the templates a "From a template" start may use. */
export interface NewDocumentDialogData {
    readonly folder: string;
    readonly templates: readonly DocumentTemplate[];
}

/** The file the server created: its name is shown without an extension. */
export interface CreatedDocument {
    readonly id: string;
    readonly path: string;
    readonly name: string;
    readonly format: string;
    readonly template: boolean;
}

/** A blank document created, or a template chosen for the generation wizard, with the folder and the name typed. */
export type NewDocumentDialogResult =
    | { readonly kind: 'created'; readonly node: CreatedDocument }
    | { readonly kind: 'from-template'; readonly template: DocumentTemplate; readonly folder: string; readonly name: string };

/** What this person may create here: the formats the server makes, and whether they may make a template. */
interface CreationOffer {
    readonly formats: readonly string[];
    readonly template: boolean;
}

const CREATION_URL = '/api/v1/document/creation';

/** More templates than this get a search and a bounded list of their own. */
const LONG_LIST = 8;

/**
 * New document: one dialog for every way of creating one.
 *
 * First the format, the name and, for a person who may author templates, the Template switch; the server says which
 * formats it can make and whether this person may make a template, and checks both again on create. The person
 * never chooses or sees an extension: the server picks it. Then the start: Blank creates the file; From a template
 * picks one of that format and opens the generation wizard with the folder and the name. A template is always
 * started blank, so with the switch on the dialog creates it straight from the first step.
 */
@Component({
    selector: 'app-new-document-dialog',
    standalone: true,
    imports: [ModalComponent, StateComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <app-modal title="New document" [width]="520">
            @if (offerFailure(); as failure) {
                <cms-state kind="error" title="Could not read what can be created here" [error]="failure" />
            } @else if (offer() === null) {
                <cms-state kind="loading" title="Reading what can be created here" />
            } @else if (step() === 'what') {
                <fieldset class="nd-field">
                    <legend class="form-label">Format</legend>
                    <div class="nd-formats" role="radiogroup" aria-label="Format" data-test="new-document-formats">
                        @for (f of formats(); track f) {
                            <label class="nd-format" [class.is-selected]="format() === f">
                                <input type="radio" name="nd-format" class="visually-hidden" [value]="f"
                                       [checked]="format() === f" (change)="format.set(f)" />
                                <i class="bi" [class]="'bi ' + formatInfo.iconClass(f)" [style.color]="formatInfo.iconColor(f)"
                                   aria-hidden="true"></i>
                                <span>{{ formatInfo.label(f) }}</span>
                            </label>
                        }
                    </div>
                </fieldset>

                <div class="nd-field">
                    <label class="form-label" for="nd-name">Name</label>
                    <input id="nd-name" class="form-control" data-test="new-document-name" autocomplete="off"
                           [class.is-invalid]="nameError() !== null"
                           [value]="name()" (input)="onName($any($event.target).value)" (keydown.enter)="go()" />
                    @if (nameError(); as e) {
                        <div class="invalid-feedback" data-test="new-document-name-error">{{ e }}</div>
                    }
                </div>

                @if (offer()!.template) {
                    <!-- The kit's own switch: Bootstrap's form-switch and the base checkbox rule both drew this input. -->
                    <label class="nd-switch" for="nd-template">
                        <span class="cms-toggle">
                            <input type="checkbox" role="switch" id="nd-template"
                                   data-test="new-document-template" [checked]="template()" (change)="template.set($any($event.target).checked)" />
                            <span class="cms-toggle__slider"></span>
                        </span>
                        <span>Template</span>
                    </label>
                }
            } @else {
                <div class="nd-starts" role="radiogroup" aria-label="Start" data-test="new-document-starts">
                    <label class="form-check">
                        <input class="form-check-input" type="radio" name="nd-start" data-test="new-document-blank"
                               [checked]="start() === 'blank'" (change)="start.set('blank')" />
                        <span class="form-check-label">Blank</span>
                    </label>
                    <label class="form-check">
                        <input class="form-check-input" type="radio" name="nd-start" data-test="new-document-from-template"
                               [disabled]="formatTemplates().length === 0"
                               [checked]="start() === 'template'" (change)="start.set('template')" />
                        <span class="form-check-label">From a template</span>
                    </label>
                    @if (formatTemplates().length === 0) {
                        <div class="form-text">There is no {{ formatInfo.label(format()) }} template here yet.</div>
                    }
                </div>

                @if (start() === 'template') {
                    @if (formatTemplates().length > longList) {
                        <input type="search" class="form-control form-control-sm nd-search" aria-label="Find a template"
                               placeholder="Find a template" data-test="new-document-template-search"
                               [value]="search()" (input)="search.set($any($event.target).value)" />
                    }
                    <div class="nd-templates" role="listbox" aria-label="Templates" data-test="new-document-templates"
                         [class.nd-templates--bounded]="formatTemplates().length > longList">
                        @for (t of shownTemplates(); track t.id) {
                            <button type="button" role="option" class="nd-template-row"
                                    [attr.aria-selected]="chosen()?.id === t.id" [class.is-selected]="chosen()?.id === t.id"
                                    (click)="chosen.set(t)" (dblclick)="chosen.set(t); go()">{{ t.name }}</button>
                        } @empty {
                            <div class="form-text px-2">No template matches.</div>
                        }
                    </div>
                }
            }

            @if (createError(); as e) {
                <div class="nd-error" role="alert" data-test="new-document-error">{{ e }}</div>
            }

            <div footer class="nd-footer">
                <button type="button" class="cms-btn" (click)="close()">Cancel</button>
                @if (step() === 'how') {
                    <button type="button" class="cms-btn" data-test="new-document-back" (click)="back()">Back</button>
                }
                <button type="button" class="cms-btn cms-btn-primary" data-test="new-document-go"
                        [disabled]="!canGo()" (click)="go()">{{ goLabel() }}</button>
            </div>
        </app-modal>
    `,
    styles: [`
        .nd-field { margin: 0 0 var(--cms-space-4, 16px); border: 0; padding: 0; }
        /* Only a margin: the switch keeps the room on its left that Bootstrap gives it. */
        .nd-switch { display: inline-flex; align-items: center; gap: var(--cms-space-2, 8px); margin-bottom: var(--cms-space-4, 16px); cursor: pointer; }
        .nd-formats { display: flex; gap: var(--cms-space-2, 8px); flex-wrap: wrap; }
        .nd-format {
            display: inline-flex; align-items: center; gap: var(--cms-space-2, 8px); cursor: pointer;
            padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px);
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius, 6px);
        }
        .nd-format:focus-within { outline: 2px solid var(--cms-focus-ring); outline-offset: 1px; }
        .nd-format.is-selected { background: var(--cms-selected-light); border-color: var(--cms-selected); color: var(--cms-selected-text); }
        .nd-starts { display: flex; flex-direction: column; gap: var(--cms-space-2, 8px); margin-bottom: var(--cms-space-3, 12px); }
        .nd-search { margin-bottom: var(--cms-space-2, 8px); }
        .nd-templates { display: flex; flex-direction: column; border: 1px solid var(--cms-border); border-radius: var(--cms-radius, 6px); }
        .nd-templates--bounded { max-height: 280px; overflow-y: auto; }
        .nd-template-row {
            text-align: start; border: 0; background: none; color: var(--cms-text);
            padding: var(--cms-space-2, 8px) var(--cms-space-3, 12px);
        }
        .nd-template-row:hover { background: var(--cms-surface-muted); }
        .nd-template-row.is-selected { background: var(--cms-selected-light); color: var(--cms-selected-text); }
        .nd-error { color: var(--cms-danger); margin-top: var(--cms-space-3, 12px); }
        .nd-footer { display: flex; justify-content: flex-end; gap: var(--cms-space-2, 8px); }
    `],
})
export class NewDocumentDialogComponent {
    private readonly data = inject<NewDocumentDialogData>(DIALOG_DATA);
    private readonly ref = keepsWhatIsTyped(inject<DialogRef<NewDocumentDialogResult | null>>(DialogRef));
    private readonly http = inject(HttpClient);
    private readonly destroyRef = inject(DestroyRef);
    protected readonly formatInfo = inject(FormatInfoService);
    protected readonly longList = LONG_LIST;

    protected readonly offer = signal<CreationOffer | null>(null);
    protected readonly offerFailure = signal<unknown>(null);
    protected readonly step = signal<'what' | 'how'>('what');
    protected readonly format = signal('');
    protected readonly name = signal('');
    protected readonly template = signal(false);
    protected readonly start = signal<'blank' | 'template'>('blank');
    protected readonly search = signal('');
    protected readonly chosen = signal<DocumentTemplate | null>(null);
    protected readonly creating = signal(false);
    protected readonly nameError = signal<string | null>(null);
    protected readonly createError = signal<string | null>(null);

    protected readonly formats = computed(() => this.offer()?.formats ?? []);

    /** The templates of the chosen format, by name. */
    protected readonly formatTemplates = computed(() => this.data.templates
        .filter((t) => t.format === this.format())
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)));

    protected readonly shownTemplates = computed(() => {
        const q = this.search().trim().toLocaleLowerCase();
        return q === '' ? this.formatTemplates() : this.formatTemplates().filter((t) => t.name.toLocaleLowerCase().includes(q));
    });

    /** With the switch on, a template is created straight from the first step: it always starts blank. */
    private readonly createsNow = computed(() => this.step() === 'how' ? this.start() === 'blank' : this.template());

    protected readonly goLabel = computed(() => {
        if (this.step() === 'what') return this.template() ? 'Create' : 'Next';
        return this.start() === 'blank' ? 'Create' : 'Continue';
    });

    protected readonly canGo = computed(() => {
        if (this.offer() === null || this.creating() || this.format() === '' || this.name().trim() === '') return false;
        return this.step() === 'what' || this.start() === 'blank' || this.chosen() !== null;
    });

    constructor() {
        this.http.get<CreationOffer>(CREATION_URL)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: (offer) => {
                    const formats = offer?.formats ?? [];
                    this.offer.set({ formats, template: offer?.template === true });
                    this.format.set(formats.includes('word') ? 'word' : (formats[0] ?? ''));
                },
                error: (err: unknown) => this.offerFailure.set(err),
            });
    }

    protected onName(value: string): void {
        this.name.set(value);
        this.nameError.set(null);
        this.createError.set(null);
    }

    protected go(): void {
        if (!this.canGo()) return;
        if (this.createsNow()) {
            this.create();
            return;
        }
        if (this.step() === 'what') {
            this.step.set('how');
            // A template chosen for another format does not carry over.
            if (this.chosen()?.format !== this.format()) this.chosen.set(null);
            if (this.formatTemplates().length === 0) this.start.set('blank');
            return;
        }
        const template = this.chosen();
        if (template !== null) {
            this.ref.close({ kind: 'from-template', template, folder: this.data.folder, name: this.name().trim() });
        }
    }

    protected back(): void {
        this.createError.set(null);
        this.step.set('what');
    }

    protected close(): void {
        this.ref.close(null);
    }

    private create(): void {
        this.creating.set(true);
        this.createError.set(null);
        const body = { format: this.format(), name: this.name().trim(), template: this.template(), folder: this.data.folder };
        this.http.post<CreatedDocument>(CREATION_URL, body)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: (node) => {
                    this.creating.set(false);
                    this.ref.close({ kind: 'created', node });
                },
                error: (err: unknown) => {
                    this.creating.set(false);
                    // A name already taken is the name's fault: said under it, on the step that has it.
                    if (err instanceof HttpErrorResponse && err.status === 409) {
                        this.nameError.set(refusalWords(err));
                        this.step.set('what');
                        return;
                    }
                    this.createError.set(refusalWords(err));
                },
            });
    }
}
