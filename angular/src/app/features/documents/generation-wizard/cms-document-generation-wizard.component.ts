import { failureWords } from '../../../shared/failure-words';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

import {
    ChangeDetectionStrategy,
    Component,
    OnInit,
    computed,
    effect,
    inject,
    signal,
    untracked,
} from '@angular/core';
import { catchError, debounceTime, distinctUntilChanged, firstValueFrom, map, of, switchMap } from 'rxjs';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';

import { CmsWizardComponent, CmsWizardStepDirective, ToastService, type WizardStepConfig } from '@coolms/ui-angular';
import { type DocumentTemplate } from '../shared/document-explorer.types';
import { type CreateDocumentGenerationPayload } from '../documents.types';
import { DocumentsApiService } from '../documents-api.service';
import { WizardDraftService } from './wizard-draft.service';
import {
    CmsWizardModeStepComponent,
    type WizardMode,
} from './steps/mode-step.component';
import { CmsWizardRecipientsStepComponent } from './steps/recipients-step.component';
import { CmsWizardAudienceStepComponent } from './steps/audience-step.component';
import { CmsWizardOutputStepComponent } from './steps/output-step.component';
import { CmsWizardReviewStepComponent } from './steps/review-step.component';
import { FilterAudienceEntity } from './filter-audience-entity';
import { callerFillablePaths, onlyCallerFillable } from './caller-fillable.helpers';
import { DocumentRecipientAccess } from '../document-recipient-access.service';
import { Store } from '@ngxs/store';
import { AuthState, CmsLoaderComponent } from '@coolms/core-angular';

/** Data the CDK dialog opener passes through `DIALOG_DATA`. */
export interface CmsDocumentGenerationWizardData {
    readonly template: DocumentTemplate;
    /** Where the output goes, when the wizard is opened from New document. */
    readonly folder?: string;
    /** The output's name, as typed in New document: the single document's file name. */
    readonly name?: string;
}

/** Closed-result payload. Populated on successful submit. */
export interface CmsDocumentGenerationWizardResult {
    readonly generationId: string;
}

/**
 * Document-generation wizard.
 *
 * Hosts five step components -- Mode, Recipients (Filter mode only),
 * Audience, Output, Review -- around the `CmsWizardComponent`
 * primitive. State lives in this shell as signals; each step reads
 * and writes through two-way `model()` bindings. Submit posts to
 * `apiService.createDocumentGeneration`, then closes the dialog with
 * the new generation id.
 *
 * Adaptive flow: Single mode skips the Recipients step (4 steps);
 * Filter mode includes it (5 steps).
 */
@Component({
    selector: 'cms-document-generation-wizard',
    standalone: true,
    imports: [
    CmsLoaderComponent,
    CmsWizardComponent,
    CmsWizardStepDirective,
    CmsWizardModeStepComponent,
    CmsWizardRecipientsStepComponent,
    CmsWizardAudienceStepComponent,
    CmsWizardOutputStepComponent,
    CmsWizardReviewStepComponent
],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="cms-doc-wizard">
            <header class="cms-doc-wizard__head">
                <h2 class="cms-doc-wizard__title">Generate document</h2>
                <!-- The template's own name; a template never named shows its id, which is all that names it. -->
                @if (template.name && template.name !== template.slug) {
                    <p class="cms-doc-wizard__sub" data-test="template-name">{{ template.name }}</p>
                } @else {
                    <p class="cms-doc-wizard__sub" data-test="template-name">Template <code>{{ template.slug }}</code></p>
                }
            </header>

            <cms-wizard
                [steps]="steps()"
                [currentStepId]="currentStepId()"
                ariaLabel="Document generation wizard"
                (stepChange)="onStepChange($event)"
                (cancelled)="onCancel()"
                (completed)="onSubmit()"
            >
                <ng-container *cmsWizardStep="'mode'">
                    @if (modeWaits()) {
                        <cms-loader label="Loading" />
                    } @else {
                    <cms-wizard-mode-step
                        [variables]="schemaVariables()"
                        [canChooseOthers]="recipientAccess.choice() === 'others'"
                        [(mode)]="mode" />
                    }
                </ng-container>

                <ng-container *cmsWizardStep="'recipients'">
                    <cms-wizard-recipients-step
                        [(rql)]="recipientsRql"
                        [(count)]="recipientsCount" />
                </ng-container>

                <ng-container *cmsWizardStep="'audience'">
                    <cms-wizard-audience-step
                        [variables]="schemaVariables()"
                        [mode]="mode()"
                        [(audience)]="audience"
                        [(audienceLabels)]="audienceLabels"
                        [(plainVariables)]="plainVariables" />
                </ng-container>

                <ng-container *cmsWizardStep="'output'">
                    <cms-wizard-output-step
                        [variables]="schemaVariables()"
                        [fileName]="fileName()"
                        [filtered]="mode() === 'filter'"
                        [(basePath)]="outputBasePath"
                        [(filenamePattern)]="filenamePattern" />
                </ng-container>

                <ng-container *cmsWizardStep="'review'">
                    <cms-wizard-review-step
                        [template]="template"
                        [mode]="mode()"
                        [outputFormat]="outputFormat()"
                        [recipientsRql]="recipientsRql()"
                        [recipientsCount]="recipientsCount()"
                        [audience]="audience()"
                        [plainVariables]="submittedPlainVariables()"
                        [selfPaths]="selfPaths()"
                        [audienceLabels]="audienceLabels()"
                        [outputBasePath]="outputBasePath()"
                        [fileName]="fileName()" />
                    @if (submitError()) {
                        <p class="cms-doc-wizard__error">{{ submitError() }}</p>
                    }
                </ng-container>
            </cms-wizard>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                width: 720px;
                max-width: 95vw;
                max-height: 90vh;
                background: var(--cms-surface);
                color: var(--cms-text);
                border-radius: var(--cms-radius, 6px);
                box-shadow: var(--cms-shadow-lg, 0 8px 24px rgba(0,0,0,.12));
                overflow: hidden;
            }
            .cms-doc-wizard {
                display: flex;
                flex-direction: column;
                height: 100%;
                max-height: 90vh;
            }
            .cms-doc-wizard__head {
                padding: 1rem 1.25rem;
                border-bottom: 1px solid var(--cms-border);
                background: var(--cms-bg);
            }
            .cms-doc-wizard__title {
                margin: 0;
                font-size: 1.05rem;
            }
            .cms-doc-wizard__sub {
                margin: .25rem 0 0;
                color: var(--cms-text-secondary);
                font-size: .85rem;
            }
            .cms-doc-wizard__error {
                margin: 1rem 0 0;
                color: var(--cms-danger-text);
                font-size: .9rem;
            }
        `,
    ],
})
export class CmsDocumentGenerationWizardComponent implements OnInit {
    private readonly recipientEntity = inject(FilterAudienceEntity);
    /** Whether the person may choose who documents go to; one who may not generates for themselves. */
    protected readonly recipientAccess = inject(DocumentRecipientAccess);
    private readonly draft = inject(WizardDraftService);
    private readonly documentsApi = inject(DocumentsApiService);
    private readonly toast = inject(ToastService);

    private readonly dialogData = inject<CmsDocumentGenerationWizardData>(DIALOG_DATA);
    private readonly dialogRef = inject<DialogRef<CmsDocumentGenerationWizardResult | null>>(DialogRef);

    protected readonly template = this.dialogData.template;

    protected readonly schemaVariables = computed(() =>
        this.template.contextSchema?.variables ?? [],
    );

    /** The variables the template's author switched on as "Filled by the caller": the only ones the wizard asks for. */
    protected readonly fillablePaths = computed(() => callerFillablePaths(this.schemaVariables()));

    // --- Wizard state --------------------------------------------------
    protected readonly currentStepId = signal<string>('mode');
    protected readonly mode = signal<WizardMode>('single');

    // Filter-mode-only signals.
    protected readonly recipientsRql = signal<string>('');
    protected readonly recipientsCount = signal<number | null>(null);

    protected readonly audience = signal<Record<string, string>>({});
    /** What each chosen record is called, by id, kept with the draft so a restored choice still reads as a name. */
    protected readonly audienceLabels = signal<Record<string, string>>({});
    protected readonly plainVariables = signal<Record<string, unknown>>({});
    /**
     * What is reviewed and sent: only the values at a fillable path. A draft from before the author switched a
     * variable off may hold others, and the server would refuse the whole request for them (400).
     */
    protected readonly submittedPlainVariables = computed(() =>
        onlyCallerFillable(this.plainVariables(), this.fillablePaths()),
    );
    protected readonly outputBasePath = signal<string>(
        this.dialogData.folder ? this.dialogData.folder.replace(/\/*$/, '/') : '',
    );
    protected readonly filenamePattern = signal<string>('');
    /** The name a document would get, as the server resolves it; null until it answers, or when it cannot. */
    protected readonly fileName = signal<string | null>(null);

    /**
     * Output format defaults to the template's preferred output.
     *
     * Passed through as the template declares it. This used to coerce
     * anything that was not `pdf` into `docx`, which was invisible while Word
     * was the only format and actively wrong once a second one existed: a
     * spreadsheet template declares `xlsx`, the wizard would have asked for
     * `docx`, and no renderer supports that pairing -- the generation failed
     * with nothing on screen to explain it.
     */
    protected readonly outputFormat = computed<string>(() => {
        const fmt = this.template.defaultOutputFormat;
        return 'string' === typeof fmt && '' !== fmt ? fmt : 'docx';
    });

    private readonly store = inject(Store);

    /** The template refers to a person: the one variable a recipient can be. */
    private readonly hasPersonRef = computed(() => this.schemaVariables().some((v) => this.recipientEntity.matches(v.entityType)));

    /** A Mode step with a single option does not exist: one document, unless this person may filter and the template has a person. */
    protected readonly modeHasChoice = computed(() => this.recipientAccess.choice() === 'others' && this.hasPersonRef());

    /**
     * The server has not said yet whether this person may choose others, and the template has a person: the Mode step
     * holds the first place with a loader until it answers, so no one is moved past a step that then appears behind them.
     */
    protected readonly modeWaits = computed(() => this.recipientAccess.choice() === 'unknown' && this.hasPersonRef());

    /** The person variables this person fills with themselves: they may not choose others. */
    protected readonly selfPaths = computed<readonly string[]>(() => this.recipientAccess.choice() !== 'self'
        ? []
        : this.schemaVariables().filter((v) => this.recipientEntity.matches(v.entityType)).map((v) => v.path));

    /**
     * What the Audience step asks: an entity reference to pick (not the recipient in Filter mode, not the person
     * filled for themselves) or a value the author left to the caller. With none, the step does not exist.
     */
    private readonly audienceHasChoice = computed(() => {
        const isFilter = this.mode() === 'filter';
        const self = this.selfPaths();
        const refs = this.schemaVariables().filter((v) => !!v.entityType
            && !(isFilter && this.recipientEntity.matches(v.entityType))
            && !self.includes(v.path));

        return refs.length > 0 || this.fillablePaths().length > 0;
    });

    protected readonly submitting = signal<boolean>(false);
    protected readonly submitError = signal<string | null>(null);

    /**
     * Adaptive step list. Recipients is hidden in Single mode so the
     * wizard primitive skips it in nav. Step gating reflects each
     * step's completion contract.
     */
    protected readonly steps = computed<readonly WizardStepConfig[]>(() => {
        const isFilter = this.mode() === 'filter';
        return [
            { id: 'mode',       label: 'Mode',       hidden: !this.modeHasChoice() && !this.modeWaits(), canProceed: () => !this.modeWaits() },
            {
                id: 'recipients',
                label: 'Recipients',
                hidden: !isFilter,
                canProceed: () => {
                    // An empty RQL used to pass here, commented as "backend
                    // generates for all users". It does not:
                    // `FilterAudienceMaterializer` throws
                    // "Filter-mode audience criteria must contain a non-empty
                    // `rql` query string". So the wizard walked the operator to
                    // Review and let them submit a run that could only fail --
                    // which is what the FAILED / total-0 rows in the
                    // generations list are.
                    if ('' === this.recipientsRql()) {
                        return false;
                    }
                    const count = this.recipientsCount();

                    return null !== count && count > 0;
                },
            },
            { id: 'audience', label: 'Audience',  hidden: !this.audienceHasChoice(), canProceed: () => true },
            {
                id: 'output',
                label: 'Output',
                // An empty name is the server's rule, never a missing one.
                canProceed: () => this.outputBasePath().trim() !== '',
            },
            { id: 'review', label: 'Review', canProceed: () => !this.submitting() },
        ];
    });

    constructor() {
        this.recipientAccess.load();
        // One who may not choose others generates for themselves: a restored draft in filter mode goes back to one document.
        effect(() => {
            if (this.recipientAccess.choice() === 'self' && this.mode() === 'filter') this.mode.set('single');
        });
        // Who it is for, when it can only be them: their own id, whether or not the Audience step is drawn.
        effect(() => {
            const paths = this.selfPaths();
            const id = this.store.selectSnapshot(AuthState.currentUser)?.id;
            if (paths.length === 0 || !id) return;
            const now = untracked(() => this.audience());
            if (paths.every((path) => now[path] === id)) return;
            const next = { ...now };
            for (const path of paths) next[path] = id;
            untracked(() => this.audience.set(next));
        });
        // A step that is not there is never the one shown: the next one there is.
        effect(() => {
            const steps = this.steps();
            const at = steps.findIndex((step) => step.id === this.currentStepId());
            if (at < 0 || !steps[at].hidden) return;
            const next = steps.slice(at).find((step) => !step.hidden) ?? steps.find((step) => !step.hidden);
            if (next) untracked(() => this.currentStepId.set(next.id));
        });
        // Persist a draft on any state mutation. Reading every signal
        // inside the effect lets Angular track them all.
        effect(() => {
            const payload = {
                currentStepId: this.currentStepId(),
                mode: this.mode(),
                recipientsRql: this.recipientsRql(),
                recipientsCount: this.recipientsCount(),
                audience: this.audience(),
                audienceLabels: this.audienceLabels(),
                plainVariables: this.plainVariables(),
                outputBasePath: this.outputBasePath(),
                filenamePattern: this.filenamePattern(),
            };
            this.draft.save(this.template.id, payload);
        });

        // Seed a sensible default output base path when none is set.
        // Filter mode with a `@user` schema variable goes to personal
        // inbox; everything else lands in the shared folder.
        effect(() => {
            if (this.outputBasePath() !== '') {
                return;
            }
            const isFilter = this.mode() === 'filter';
            const hasUser = this.schemaVariables().some((v) => v.path === '@user');
            this.outputBasePath.set(
                isFilter && hasUser ? '/home/{var:@user.id}/docs/inbox/' : '/docs/',
            );
        }, { allowSignalWrites: true });

        // The name a document would get, as the server resolves it: its rule while the name is empty, else the
        // typed pattern. Asked a moment after the typing stops.
        toObservable(this.filenamePattern).pipe(
            map(pattern => pattern.trim()),
            debounceTime(300),
            distinctUntilChanged(),
            switchMap(pattern => this.documentsApi.previewFileName(this.template.id, pattern).pipe(
                map(answer => (typeof answer?.resolved === 'string' && answer.resolved !== '' ? answer.resolved : null)),
                catchError(() => of(null)),
            )),
            takeUntilDestroyed(),
        ).subscribe(name => this.fileName.set(name));
    }

    ngOnInit(): void {
        this.draft.maybeRestore(this.template.id, (d) => {
            this.currentStepId.set(d.currentStepId);
            this.mode.set(d.mode ?? 'single');
            this.recipientsRql.set(d.recipientsRql);
            this.recipientsCount.set(d.recipientsCount);
            this.audience.set(d.audience);
            this.audienceLabels.set(d.audienceLabels ?? {});
            this.plainVariables.set(d.plainVariables);
            this.outputBasePath.set(d.outputBasePath);
            this.filenamePattern.set(d.filenamePattern);
        });
    }

    onStepChange(id: string): void {
        this.currentStepId.set(id);
    }

    onCancel(): void {
        this.draft.clear(this.template.id);
        this.dialogRef.close(null);
    }

    async onSubmit(): Promise<void> {
        if (this.submitting()) {
            return;
        }
        this.submitting.set(true);
        this.submitError.set(null);
        try {
            const payload = this.buildPayload();
            const generation = await firstValueFrom(this.documentsApi.createDocumentGeneration(payload));
            this.toast.success('Document generation started (id: ' + generation.id + ')');
            this.draft.clear(this.template.id);
            this.dialogRef.close({ generationId: generation.id });
        } catch (err) {
            const message = failureWords(err);
            this.submitError.set('Generation failed: ' + message);
            this.toast.error('Generation failed: ' + message);
            this.submitting.set(false);
        }
    }

    private buildPayload(): CreateDocumentGenerationPayload {
        const mode = this.mode();
        const audienceCriteria: Record<string, unknown> = { ...this.audience() };
        if (mode === 'filter') {
            // `rql` + `entityType` are the keys `FilterAudienceMaterializer`
            // actually reads. This used to send the filter under `rqlFilter`
            // and omit `entityType` entirely, so EVERY Filter-mode
            // generation died on "Filter-mode audience criteria must contain
            // a non-empty `entityType`" -- the mode had never completed once.
            // Only the preview call worked, which is why the wizard looked
            // healthy right up to Submit.
            audienceCriteria['rql'] = this.recipientsRql();
            audienceCriteria['entityType'] = this.recipientEntity.value();
        }

        return {
            templateId:       this.template.id,
            outputFormat:     this.outputFormat(),
            mode,
            audienceCriteria,
            plainVariables:   this.submittedPlainVariables(),
            outputBasePath:   this.outputBasePath(),
            ...(this.filenamePattern().trim() !== '' ? { filenamePattern: this.filenamePattern() } : {}),
        };
    }
}
