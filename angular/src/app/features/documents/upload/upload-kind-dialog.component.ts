import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { allMayBeTemplates, placeInWords, type InspectedFile, type UploadChoice } from './upload-kind';

export interface UploadKindDialogData {
    readonly files: readonly InspectedFile[];
}

/**
 * One question for the whole upload: keep the files as the server suggests (template where it found tags, document
 * where it found none), all as documents, or all as templates when every file may be one. Each file shows its
 * suggestion, the tag errors with their places, and what keeping it as a template would drop. The answer is the
 * choice; null is Cancel, and then nothing is stored.
 */
@Component({
    selector: 'app-upload-kind-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="cms-dialog ukd" role="dialog" aria-labelledby="ukd-title">
            <div class="cms-dialog-header">
                <i class="bi bi-upload" aria-hidden="true"></i>
                <span id="ukd-title">Keep as template or as document</span>
                <button type="button" class="cms-dialog-close" (click)="ref.close(null)" aria-label="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>
            <div class="cms-dialog-body ukd__body">
                <ul class="ukd__files" data-test="upload-files">
                    @for (f of data.files; track f.name) {
                        <li class="ukd__file">
                            <div class="ukd__name">
                                <span>{{ f.name }}</span>
                                <span class="ukd__suggestion" [attr.data-suggested]="f.suggested">
                                    {{ f.suggested === 'template' ? 'Suggested: template' : 'Suggested: document' }}
                                </span>
                            </div>
                            <div class="cms-field-hint">
                                {{ f.tags === 0 ? 'No template tags found.' : f.tags === 1 ? '1 template tag found.' : f.tags + ' template tags found.' }}
                                @if (f.asTemplate.allowed && f.asTemplate.storedName !== f.name) {
                                    As a template it is kept as {{ f.asTemplate.storedName }}.
                                }
                                @if (!f.asTemplate.allowed && f.asTemplate.reason) {
                                    {{ f.asTemplate.reason }}
                                }
                            </div>
                            @for (l of f.asTemplate.losses ?? []; track $index) {
                                <div class="ukd__loss" data-test="upload-loss">
                                    As a template this drops {{ l.count }} {{ l.what }}@if (l.reason) {: {{ l.reason }}}.
                                </div>
                            }
                            @for (e of f.errors; track $index) {
                                <div class="ukd__error" data-test="upload-error">
                                    {{ e.message }}@if (placeInWords(e.place)) { ({{ placeInWords(e.place) }})}
                                </div>
                            }
                        </li>
                    }
                </ul>
                @if (anyErrors()) {
                    <div class="cms-field-hint">A template with errors is still kept, so it can be fixed here.</div>
                }
                <fieldset class="ukd__choice">
                    <legend class="cms-label">Keep them</legend>
                    <label><input type="radio" name="ukd" value="suggested" [checked]="choice() === 'suggested'"
                                  (change)="choice.set('suggested')" data-test="choice-suggested" /> As suggested</label>
                    <label><input type="radio" name="ukd" value="documents" [checked]="choice() === 'documents'"
                                  (change)="choice.set('documents')" data-test="choice-documents" /> All as documents</label>
                    @if (everyMay()) {
                        <label><input type="radio" name="ukd" value="templates" [checked]="choice() === 'templates'"
                                      (change)="choice.set('templates')" data-test="choice-templates" /> All as templates</label>
                    }
                </fieldset>
            </div>
            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn cms-btn-sm" (click)="ref.close(null)">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary cms-btn-sm" (click)="ref.close(choice())"
                        data-test="upload-confirm">Upload</button>
            </div>
        </div>
    `,
    styles: [`
        .ukd { width: 560px; max-width: 94vw; }
        .ukd__body { display: flex; flex-direction: column; gap: 12px; max-height: 70vh; overflow: auto; }
        .ukd__files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
        .ukd__file { border: 1px solid var(--cms-border); border-radius: var(--cms-radius); padding: 8px 10px; }
        .ukd__name { display: flex; justify-content: space-between; gap: 8px; font-weight: 600; overflow-wrap: anywhere; }
        .ukd__suggestion { font-weight: 400; color: var(--cms-text-muted); white-space: nowrap; }
        .ukd__error { color: var(--cms-danger-text); font-size: .8125rem; }
        .ukd__loss { color: var(--cms-warning-text); font-size: .8125rem; }
        .ukd__choice { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
        .ukd__choice label { display: flex; align-items: center; gap: 8px; }
    `],
})
export class UploadKindDialogComponent {
    protected readonly ref = inject<DialogRef<UploadChoice | null>>(DialogRef);
    protected readonly data = inject<UploadKindDialogData>(DIALOG_DATA);
    protected readonly choice = signal<UploadChoice>('suggested');
    protected readonly placeInWords = placeInWords;

    protected everyMay(): boolean {
        return allMayBeTemplates(this.data.files);
    }

    protected anyErrors(): boolean {
        return this.data.files.some(f => f.errors.length > 0);
    }
}
