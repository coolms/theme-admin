import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { DraftConflict } from './draft-conflict';
import { EditorNoticeComponent } from './editor-notice.component';

/**
 * A draft that moved on since the page read it, said above the canvas: saved by someone else, or deleted. The edits
 * stay on the canvas, and nothing of the other save was overwritten. Reload reads the draft as it is now, in place of
 * the edits; until then Save and Deploy refuse -- a save never retries on its own and never merges.
 */
@Component({
    selector: 'app-draft-conflict',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [EditorNoticeComponent],
    template: `
        <app-editor-notice>
            @if (kind() === 'deleted') {
                This draft was deleted since you opened it. Your edits are still on the canvas; saving cannot make it again.
            } @else {
                This draft was saved by someone else since you opened it. Your edits are still on the canvas, and nothing of theirs was overwritten.
            }
            <button action type="button" class="cms-btn cms-btn-sm" (click)="reload.emit()">Reload, discarding my edits</button>
        </app-editor-notice>
    `,
})
export class DraftConflictBannerComponent {
    readonly kind = input<DraftConflict>('changed');
    readonly reload = output<void>();
}
