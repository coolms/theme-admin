import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A card on a detail page: a framed box with a title, an optional icon and count, room for the header's own controls
 * (`[card-actions]`), and its body. Its look lives here, once: a card drawn by repeating the card's class names in
 * another component's template gets none of it, because a component's styles reach only its own template.
 *
 * Usage:
 *   <app-detail-card title="Members" icon="people" [count]="members().length">
 *       <button card-actions class="cms-btn cms-btn-sm">...</button>
 *       ...body...
 *   </app-detail-card>
 */
@Component({
    selector: 'app-detail-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    // The title input is drawn as the card's heading; a title attribute left on the host would be a tooltip over it.
    host: { '[attr.title]': 'null' },
    template: `
        <section class="card">
            <header class="card__head">
                <h2 class="card__title">
                    @if (icon()) {<i class="bi" [class]="'bi bi-' + icon()" aria-hidden="true"></i>}
                    {{ title() }}
                </h2>
                <span class="card__end">
                    @if (count() !== null) {<span class="card__count" data-part="card-count">{{ count() }}</span>}
                    <ng-content select="[card-actions]" />
                </span>
            </header>
            <div class="card__body"><ng-content /></div>
        </section>
    `,
    styles: [`
        :host { display: block; min-width: 0; }
        .card {
            height: 100%;
            background: var(--cms-surface);
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-md);
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }
        .card__head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 12px 16px;
            border-bottom: 1px solid var(--cms-border);
            background: var(--cms-surface-muted);
        }
        .card__title {
            margin: 0;
            font-size: .9rem;
            font-weight: 600;
            color: var(--cms-text);
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .card__end { display: flex; align-items: center; gap: 8px; }
        .card__count {
            font-size: .8rem;
            color: var(--cms-text-muted);
            background: var(--cms-surface);
            border-radius: var(--cms-radius-lg);
            padding: 1px 8px;
        }
        .card__body { padding: 12px 16px; flex: 1; }
    `],
})
export class DetailCardComponent {
    readonly title = input.required<string>();
    /** A Bootstrap icon's name, without the "bi-": "people". */
    readonly icon = input<string>('');
    /** How many things the card lists, shown beside its title; null shows none. */
    readonly count = input<number | null>(null);
}
