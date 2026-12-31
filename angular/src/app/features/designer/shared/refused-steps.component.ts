import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { EditorNoticeComponent } from './editor-notice.component';

/** One reason a step cannot be deployed, with the step named as the diagram names it. */
export interface RefusedStep {
    readonly elementId: string;
    readonly name: string;
    readonly message: string;
}

/** The steps a deploy refused, above the canvas; a step's name selects it, so its form opens beside the reason. */
@Component({
    selector: 'app-refused-steps',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [EditorNoticeComponent],
    template: `
        <app-editor-notice>
            <p>Not deployed. These steps have to be changed first:</p>
            <ul>
                @for (step of steps(); track $index) {
                    <li>
                        <button type="button" class="cms-btn cms-btn-sm" (click)="chosen.emit(step.elementId)">{{ step.name }}</button>
                        <span>{{ step.message }}</span>
                    </li>
                }
            </ul>
            <button action type="button" class="cms-btn cms-btn-sm" (click)="closed.emit()">Close</button>
        </app-editor-notice>
    `,
    styles: [`
        p { margin: 0; }
        ul { display: grid; gap: 4px; margin: 4px 0 0; padding: 0; list-style: none; }
        li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    `],
})
export class RefusedStepsComponent {
    readonly steps = input.required<ReadonlyArray<RefusedStep>>();
    readonly chosen = output<string>();
    readonly closed = output<void>();
}
