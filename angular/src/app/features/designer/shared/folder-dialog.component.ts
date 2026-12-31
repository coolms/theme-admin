import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { CmsDirectoryPickerComponent, ModalComponent } from '@coolms/ui-angular';

export interface FolderDialogData {
    readonly title: string;
    /** The folder chosen now; empty for none. */
    readonly value: string;
}

/** Chooses a folder. Answers its path, or nothing when it was left: the choice made before then stays. */
@Component({
    selector: 'app-folder-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ModalComponent, CmsDirectoryPickerComponent],
    template: `
        <app-modal [title]="data.title" [width]="640">
            <cms-directory-picker [value]="path() || null" height="360px" (valueChange)="path.set($event)" />
            <div footer>
                <button type="button" class="cms-btn" (click)="close()">Cancel</button>
                <button type="button" class="cms-btn cms-btn-primary" data-test="choose-folder" [disabled]="!path()"
                        (click)="close(path())">Choose</button>
            </div>
        </app-modal>
    `,
})
export class FolderDialogComponent {
    readonly data = inject<FolderDialogData>(DIALOG_DATA);
    private readonly dialogRef = inject<DialogRef<string | undefined>>(DialogRef);
    readonly path = signal(this.data.value);

    close(path?: string): void {
        this.dialogRef.close(path);
    }
}
