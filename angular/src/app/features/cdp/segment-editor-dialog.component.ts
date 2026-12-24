import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    OnInit,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ModalComponent } from '@coolms/ui-angular';
import { DefinitionsApiService } from '../definitions/definitions-api.service';
import { CdpService } from './cdp.service';
import { SegmentDto, SegmentRuleCheckDto } from './cdp.types';
import { findingsOf, findingsOfRefusal, placeOf, type RuleFinding } from './rule-findings';
import { keepsWhatIsTyped } from '../../shared/keeps-what-is-typed';

/** A pickable deployed workflow definition for the activation-journey dropdown. */
interface WorkflowChoice {
    readonly key: string;
    readonly name: string;
}

export interface SegmentEditorDialogData {
    /** When present the dialog edits this segment (PATCH); otherwise it creates (POST). */
    readonly segment?: SegmentDto;
}

/**
 * Create / edit modal for
 * an audience Segment.
 *
 * A specialized modal (mirrors {@link
 * ../connector/webhook-form-dialog.component.WebhookFormDialogComponent}), NOT a
 * FormConfig form: the EL `rule` carries a bespoke live "Validate rule" action
 * (POSTs to `/analytics/segments/validate`, the same lint the save path
 * enforces) that the generic form pipeline can't host -- the same specialized-
 * modal precedent as Newsletter Compose. Still platform-styled (`app-modal` +
 * `cms-btn`/`cms-btn-primary`), so it reads as a sibling of the other dialogs.
 *
 * Closes with the saved {@link SegmentDto} on success; closes with `null` on
 * cancel. The `key` is immutable once created (it is the membership token stored
 * on subjects).
 */
@Component({
    selector: 'app-segment-editor-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent, FormsModule],
    template: `
        <app-modal [title]="isEdit ? 'Edit segment' : 'New segment'" [width]="560">
            <div class="fields">
                <div>
                    <label class="cms-label">Name</label>
                    <input class="cms-input" type="text" [(ngModel)]="name"
                           placeholder="Engaged visitors" autofocus />
                </div>

                <div>
                    <label class="cms-label">Key</label>
                    <input class="cms-input" type="text" [(ngModel)]="key"
                           [disabled]="isEdit"
                           placeholder="engaged-visitors" />
                    <div class="cms-field-hint">
                        {{ isEdit
                            ? 'The key cannot change: it is the membership token stored on subjects.'
                            : 'Lowercase kebab slug (a-z, 0-9, hyphen). Durable membership token.' }}
                    </div>
                </div>

                <div>
                    <label class="cms-label">Rule</label>
                    <textarea #ruleField class="cms-input" rows="4" [(ngModel)]="rule" data-test="rule"
                              (ngModelChange)="onRuleChange()"
                              placeholder="eventCount('pageview') >= 3 and subject['kind'] in ['recognised', 'known']"></textarea>
                    <div class="cms-field-hint">
                        Boolean Expression-Language over <code>subject</code>. Sugar:
                        <code>eventCount('type')</code>, <code>attr('name')</code>, <code>daysSinceSeen()</code>.
                    </div>
                </div>

                <div class="validate-row">
                    <button type="button" class="cms-btn"
                            [disabled]="validating() || !rule.trim()"
                            (click)="validate()">
                        <i class="bi bi-check2-circle"></i>
                        {{ validating() ? 'Validating…' : 'Validate rule' }}
                    </button>
                    @if (check(); as c) {
                        @if (c.valid) {
                            <span class="ok"><i class="bi bi-check-circle-fill"></i> Rule is valid</span>
                        } @else if (findings().length === 0) {
                            <span class="bad"><i class="bi bi-x-circle-fill"></i> {{ c.message }}</span>
                        }
                    }
                </div>

                @if (findings().length > 0) {
                    <ul class="findings" role="alert" data-test="rule-findings">
                        @for (f of findings(); track $index) {
                            <li>
                                {{ f.message }}
                                @if (f.position !== null) {
                                    <button type="button" class="cms-btn cms-btn-sm" (click)="showInRule(f)">Show in rule</button>
                                }
                            </li>
                        }
                    </ul>
                }

                <label class="cms-check">
                    <input type="checkbox" [(ngModel)]="enabled" />
                    <span>Enabled: evaluated on the next membership recompute</span>
                </label>

                <div>
                    <label class="cms-label">Activation journey <em>(optional)</em></label>
                    <select class="cms-input" [(ngModel)]="activationWorkflow">
                        <option value="">None (passive membership)</option>
                        @for (w of workflows(); track w.key) {
                            <option [value]="w.key">{{ w.name }}</option>
                        }
                    </select>
                    <div class="cms-field-hint">
                        Start this workflow for a subject the moment they ENTER the segment.
                        Only deployed workflows are listed.
                    </div>
                </div>

                <div>
                    <label class="cms-label">Description <em>(optional)</em></label>
                    <textarea class="cms-input" rows="2" [(ngModel)]="description"
                              placeholder="What this audience captures and why."></textarea>
                </div>

                @if (error()) {
                    <p class="error">{{ error() }}</p>
                }
            </div>

            <ng-container footer>
                <button type="button" class="cms-btn" (click)="cancel()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary"
                        [disabled]="saving()"
                        (click)="save()">
                    {{ saving() ? 'Saving…' : (isEdit ? 'Save' : 'Create') }}
                </button>
            </ng-container>
        </app-modal>
    `,
    styles: [`
        .fields { display: flex; flex-direction: column; gap: 14px; }
        .error { color: var(--cms-danger-text, #991b1b); margin: 0; font-size: .8125rem; }
        .cms-label em { color: var(--cms-text-muted, #4b5563); font-weight: 400; }
        .cms-check { display: flex; align-items: center; gap: 8px; font-size: .875rem; cursor: pointer; }
        textarea.cms-input { resize: vertical; font-family: var(--cms-font-mono, monospace); }
        .validate-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
        .validate-row .ok  { color: var(--cms-success, #16a34a); font-size: .8125rem; }
        .validate-row .bad { color: var(--cms-danger, #b91c1c); font-size: .8125rem; }
        .findings { margin: 0; padding-left: 18px; color: var(--cms-danger-text); font-size: .8125rem; }
        .findings li + li { margin-top: 6px; }
        code { word-break: break-all; }
    `],
})
export class SegmentEditorDialogComponent implements OnInit {
    private readonly api        = inject(CdpService);
    private readonly definitionsApi = inject(DefinitionsApiService);
    private readonly errors     = inject(ErrorHandlerService);
    readonly dialogRef          = keepsWhatIsTyped(inject<DialogRef<SegmentDto | null>>(DialogRef));
    private readonly destroyRef = inject(DestroyRef);
    private readonly data       = inject<SegmentEditorDialogData | null>(DIALOG_DATA, { optional: true });

    readonly isEdit = this.data?.segment != null;

    name               = '';
    key                = '';
    rule               = '';
    enabled            = true;
    description        = '';
    activationWorkflow = '';

    readonly saving     = signal(false);
    readonly validating = signal(false);
    readonly check      = signal<SegmentRuleCheckDto | null>(null);
    readonly error      = signal<string | null>(null);
    /** What the last check or the refused save found in the rule as it stands; empty after an edit of the rule. */
    readonly findings   = signal<readonly RuleFinding[]>([]);
    private readonly ruleField = viewChild.required<ElementRef<HTMLTextAreaElement>>('ruleField');
    /** Deployed workflows for the activation-journey dropdown. */
    readonly workflows  = signal<WorkflowChoice[]>([]);

    ngOnInit(): void {
        const s = this.data?.segment;
        if (s) {
            this.name               = s.name;
            this.key                = s.key;
            this.rule               = s.rule;
            this.enabled            = s.enabled;
            this.description        = s.description ?? '';
            this.activationWorkflow = s.activationWorkflow ?? '';
        }
        this.loadWorkflows();
    }

    /**
     * Populate the activation-journey dropdown with DEPLOYED workflow definitions
     * (a workflow with no live version can't be started). Best-effort -- a fetch
     * failure just leaves the dropdown with "None". If the segment already names
     * a workflow that isn't in the deployed set (undeployed since, or set via the
     * API), it is preserved as its own option so saving doesn't silently drop it.
     */
    private loadWorkflows(): void {
        this.definitionsApi.listDefinitions({ itemsPerPage: 200 }).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: result => {
                const choices: WorkflowChoice[] = result.items
                    .filter(r => r.module === 'workflow' && r.latestVersion != null && !!r.definitionKey)
                    .map(r => ({ key: r.definitionKey as string, name: r.displayName || (r.definitionKey as string) }))
                    .sort((a, b) => a.name.localeCompare(b.name));

                const current = this.activationWorkflow;
                if (current && !choices.some(c => c.key === current)) {
                    choices.unshift({ key: current, name: `${current} (not deployed)` });
                }
                this.workflows.set(choices);
            },
            error: () => { /* best-effort — dropdown stays "None"-only */ },
        });
    }

    /** A rule edit invalidates the last validate verdict. */
    onRuleChange(): void {
        this.check.set(null);
        this.findings.set([]);
    }

    /** Selects the finding's part of the rule in its field. */
    showInRule(finding: RuleFinding): void {
        const place = placeOf(this.rule, finding);
        if (place === null) return;
        const field = this.ruleField().nativeElement;
        field.focus();
        field.setSelectionRange(place.start, place.end);
    }

    validate(): void {
        // Sent as it stands, as the save does: a trimmed copy would move every finding's place.
        const rule = this.rule;
        if (!rule.trim()) {
            return;
        }
        this.error.set(null);
        this.validating.set(true);
        this.api.validateRule(rule).pipe(
            takeUntilDestroyed(this.destroyRef),
        ).subscribe({
            next: result => {
                this.validating.set(false);
                // The rule was edited while it was checked: this answer is about the earlier one.
                if (this.rule !== rule) return;
                this.check.set(result);
                this.findings.set(findingsOf(result.findings));
            },
            error: () => {
                this.validating.set(false);
                this.error.set('Could not validate the rule.');
            },
        });
    }

    cancel(): void {
        this.dialogRef.close(null);
    }

    save(): void {
        if (this.saving()) {
            return;
        }
        const name = this.name.trim();
        if (name === '') {
            this.error.set('Name is required.');
            return;
        }
        this.error.set(null);
        this.saving.set(true);

        const dto = {
            name,
            rule: this.rule,
            enabled: this.enabled,
            description: this.description.trim() || null,
            activationWorkflow: this.activationWorkflow || null,
        };

        const request$ = this.isEdit
            ? this.api.updateSegment(this.data!.segment!.key, dto)
            : this.api.createSegment({ ...dto, key: this.key.trim() });

        request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: saved => {
                this.saving.set(false);
                this.dialogRef.close(saved);
            },
            error: (e: unknown) => {
                this.saving.set(false);
                const found = this.rule === dto.rule ? findingsOfRefusal(e) : [];
                this.findings.set(found);
                this.check.set(null);
                if (found.length === 0) this.error.set(this.errors.humanize(e));
            },
        });
    }
}
