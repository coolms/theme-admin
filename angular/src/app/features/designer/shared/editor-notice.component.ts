import { ChangeDetectionStrategy, Component } from '@angular/core';

/** The frame of a notice above the canvas: what is said, and what can be done about it (`[action]`) at its end. */
@Component({
    selector: 'app-editor-notice',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'alert' },
    template: `
        <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>
        <div class="said"><ng-content /></div>
        <ng-content select="[action]" />
    `,
    styles: [`
        :host {
            display: flex; align-items: center; gap: 10px; padding: 8px 16px; margin: 0 0 8px;
            max-height: 30vh; overflow-y: auto;
            background: var(--cms-warning-light); color: var(--cms-warning-text);
            border: 1px solid var(--cms-border); border-radius: var(--cms-radius-sm); font-size: .8125rem;
        }
        .said { flex: 1; min-width: 0; }
    `],
})
export class EditorNoticeComponent {}
