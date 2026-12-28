import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { STATE_WORDS, stateOf, type Stated } from './conversation-state';

/**
 * The state of a visitor's conversation as a small label, the same in the list, above the conversation and in the
 * panel of the top bar. A state the server did not say shows nothing.
 */
@Component({
    selector: 'app-conversation-state',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (state(); as is) {
            <span class="state" [attr.data-state]="is" [title]="words[is].title">{{ words[is].label }}</span>
        }
    `,
    styles: [`
        :host { display: inline-flex; flex-shrink: 0; }
        .state {
            font-size: .6875rem;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: .02em;
            padding: 1px 7px;
            border-radius: 999px;
            background: var(--cms-border-light);
            color: var(--cms-text-secondary);
        }
        /* The two a visitor waits in stand out, the one nobody has taken most. */
        .state[data-state='new']     { background: var(--cms-selected);      color: var(--cms-selected-fg); }
        .state[data-state='waiting'] { background: var(--cms-warning-light); color: var(--cms-warning-text); }
    `],
})
export class ConversationStateComponent {
    readonly conversation = input.required<Stated>();
    protected readonly words = STATE_WORDS;
    protected readonly state = computed(() => stateOf(this.conversation()));
}
