import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * The one card a workflow shipped by a module opens on, however it is opened (Dmitry, 2026-12-11): what it is, and the
 * ways on. With no draft of its own: view the deployed version, read only, or make an editable copy. With a draft (an
 * editable copy made before): view the deployed version, or open the draft. The tag is the neutral one the Definitions
 * list uses for DRAFT.
 */
@Component({
    selector: 'app-module-shipped-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="msc" role="region" aria-labelledby="msc-title" data-test="module-shipped-card">
            <h2 class="msc__title" id="msc-title">
                <span class="cms-badge cms-badge--muted">Shipped by module</span>
                <span>{{ name() }}</span>
            </h2>
            <p class="msc__body">{{ message() }}</p>
            <div class="msc__actions">
                @if (version() !== null) {
                    <button type="button" class="cms-btn cms-btn-primary" data-choice="view" (click)="view.emit(version()!)">
                        View version {{ version() }} (read-only)
                    </button>
                }
                @if (hasDraft()) {
                    <button type="button" class="cms-btn" data-choice="open-draft" (click)="openDraft.emit()">Open draft</button>
                } @else {
                    <button type="button" class="cms-btn" data-choice="copy" [disabled]="busy()" (click)="copy.emit()">
                        {{ busy() ? 'Making a copy…' : 'Make an editable copy' }}
                    </button>
                }
                <button type="button" class="cms-btn" data-choice="close" (click)="closed.emit()">{{ closeLabel() }}</button>
            </div>
        </div>
    `,
    styles: [`
        :host { display: flex; flex: 1; align-items: center; justify-content: center; padding: 24px; }
        .msc {
            max-width: 576px;
            padding: 24px 28px;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            background: var(--cms-surface);
            color: var(--cms-text);
        }
        .msc__title { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; font-size: 1.125rem; font-weight: 600; }
        .msc__body { margin: 0 0 16px; color: var(--cms-text-secondary); }
        .msc__actions { display: flex; flex-wrap: wrap; gap: 8px; }
    `],
})
export class ModuleShippedCardComponent {
    /** The definition's display name, or its key. */
    readonly name = input.required<string>();
    /** The version the module deployed; null when none is deployed. */
    readonly version = input<number | null>(null);
    /** An editable copy was made before: its draft is kept. */
    readonly hasDraft = input<boolean>(false);
    /** The version that draft was made from, when known. */
    readonly draftBase = input<number | null>(null);
    /** True while the copy is being made. */
    readonly busy = input<boolean>(false);
    readonly closeLabel = input<string>('Close');

    readonly view = output<number>();
    readonly copy = output<void>();
    readonly openDraft = output<void>();
    readonly closed = output<void>();

    protected readonly message = computed((): string => {
        if (this.hasDraft()) {
            const from = this.draftBase() ? `, made from version ${this.draftBase()}` : '';
            return `This workflow is shipped by a module. Your editable copy is kept as a draft${from}.`;
        }
        return this.version() !== null
            ? 'This workflow is shipped by a module, so it has no editable draft. You can view the deployed version read-only, or make an editable copy to change it.'
            : 'This workflow is shipped by a module, so it has no editable draft. Make an editable copy to change it.';
    });
}
