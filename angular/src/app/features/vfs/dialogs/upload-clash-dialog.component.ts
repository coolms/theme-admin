import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpErrorResponse } from '@angular/common/http';

/** The three answers to an upload whose name is taken (Dmitry, 2026-11-29): replace it, keep both, or cancel. */
export type UploadClashAnswer = 'replace' | 'keepBoth' | 'cancel';

export interface UploadClashDialogData {
    readonly name: string;
    /** How many more files of this upload are still to go: offers "the same for the rest" when there are some. */
    readonly remaining: number;
    /** Whether Replace is offered: false where the upload cannot write over a file (then Keep both or Cancel). */
    readonly canReplace?: boolean;
}

export interface UploadClashResult {
    readonly answer: UploadClashAnswer;
    readonly forTheRest: boolean;
}

/** Whether an upload was refused because a file of that name is already there (409). */
export function isNameAlreadyTaken(err: unknown): boolean {
    return err instanceof HttpErrorResponse && err.status === 409;
}

/**
 * A file of that name is already in the folder: Replace it, Keep both (the upload takes the next free numbered name,
 * "Offer (2).docx", chosen by the server), or Cancel this file. With more files to go, the answer may stand for them.
 */
@Component({
    selector: 'app-upload-clash-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="cms-dialog ucd" role="dialog" aria-labelledby="ucd-title">
            <div class="cms-dialog-header">
                <i class="bi bi-files" aria-hidden="true"></i>
                <span id="ucd-title">"{{ data.name }}" is already here</span>
                <button type="button" class="cms-dialog-close" (click)="answer('cancel')" aria-label="Close">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>
            <div class="cms-dialog-body">
                <p class="ucd__text">
                    @if (data.canReplace !== false) { Replace it with the file you are uploading, or keep both: the upload then gets a numbered name. }
                    @else { Keep both: the upload gets a numbered name. Or leave this file out. }
                </p>
                @if (data.remaining > 0) {
                    <label class="ucd__rest">
                        <input type="checkbox" [checked]="forTheRest()" (change)="forTheRest.set(!forTheRest())"
                               data-test="clash-for-the-rest" />
                        Do the same for the other files of this upload
                    </label>
                }
            </div>
            <div class="cms-dialog-footer">
                <button type="button" class="cms-btn cms-btn-sm" data-test="clash-cancel" (click)="answer('cancel')">Cancel</button>
                @if (data.canReplace !== false) {
                    <button type="button" class="cms-btn cms-btn-sm" data-test="clash-replace" (click)="answer('replace')">Replace</button>
                }
                <button type="button" class="cms-btn cms-btn-primary cms-btn-sm" data-test="clash-keep-both"
                        (click)="answer('keepBoth')">Keep both</button>
            </div>
        </div>
    `,
    styles: [`
        .ucd { width: 460px; max-width: 94vw; }
        .ucd__text { margin: 0 0 8px; }
        .ucd__rest { display: flex; align-items: center; gap: 8px; }
    `],
})
export class UploadClashDialogComponent {
    protected readonly ref = inject<DialogRef<UploadClashResult>>(DialogRef);
    protected readonly data = inject<UploadClashDialogData>(DIALOG_DATA);
    protected readonly forTheRest = signal(false);

    protected answer(answer: UploadClashAnswer): void {
        this.ref.close({ answer, forTheRest: this.data.remaining > 0 && this.forTheRest() });
    }
}
