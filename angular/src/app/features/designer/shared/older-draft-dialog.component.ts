import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ModalComponent } from '@coolms/ui-angular';

/** What the person chose for a draft older than the deployed version. */
export type OlderDraftChoice = 'rebase' | 'discard' | 'cancel';

/** The versions the question names: the one the draft came from (null when not recorded) and the one deployed. */
export interface OlderDraftDialogData {
    readonly baseVersion: number | null;
    readonly deployedVersion: number | null;
}

/**
 * The question a refused deploy asks when the draft is older than the version deployed now (the product owner,
 * 2026-12-01): keep this draft on top of the deployed version and deploy it (which replaces the newer version's
 * content), or discard the draft and go on from the deployed version. Cancel has the focus, so nothing is lost by
 * Enter; Esc, the X and the backdrop are Cancel.
 */
@Component({
    selector: 'app-older-draft-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent],
    template: `
        <app-modal title="This draft is older than the deployed version">
            <p style="margin: 0 0 8px;">{{ message }}</p>
            <p style="margin: 0;">Keeping your draft and deploying it replaces what changed in {{ deployedName }}. Discarding it
                drops the draft's changes and opens {{ deployedName }} to go on from.</p>
            <div footer>
                <button type="button" class="cms-btn" cdkFocusInitial data-choice="cancel" (click)="close('cancel')">Cancel</button>
                <button type="button" class="cms-btn cms-btn-danger" data-choice="discard" (click)="close('discard')">Discard draft</button>
                <button type="button" class="cms-btn" data-choice="rebase" (click)="close('rebase')">Keep my draft and deploy</button>
            </div>
        </app-modal>
    `,
})
export class OlderDraftDialogComponent {
    private readonly data = inject<OlderDraftDialogData | null>(DIALOG_DATA, { optional: true });
    private readonly dialogRef = inject<DialogRef<OlderDraftChoice>>(DialogRef);

    readonly deployedName = this.data?.deployedVersion ? `version ${this.data.deployedVersion}` : 'the deployed version';
    readonly message = this.data?.baseVersion
        ? `This draft was made from version ${this.data.baseVersion}, and ${this.deployedName} has been deployed since, so it was not deployed.`
        : `This draft was made from an earlier version, and ${this.deployedName} has been deployed since, so it was not deployed.`;

    close(choice: OlderDraftChoice): void {
        this.dialogRef.close(choice);
    }
}
