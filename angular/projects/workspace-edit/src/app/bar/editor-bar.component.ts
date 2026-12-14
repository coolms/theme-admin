import { ChangeDetectionStrategy, Component, HostListener, computed, input, output } from '@angular/core';
import { saveBlocked, type EditorMode, type EditorShellState } from '@coolms/ui-client';
import { CmsSplitButtonComponent, type SplitButtonItem } from '@coolms/ui-angular';

/** What a press in the bar asks of the page; the page runs the editor shell core with it. */
export type BarCommand = 'save' | 'save-and-close' | 'save-as' | 'close' | { readonly mode: EditorMode };

/**
 * The editors page's bar: the file's name, why it is read-only when it is, the switch between reading and editing
 * (where the person may edit), Save as a split button (Save and close, Save as behind its arrow, each refusal with
 * its reason), and Close. Esc closes, unless a menu or popup inside the editor takes it first. It draws the editor
 * shell's state and hands every press to the page.
 */
@Component({
    selector: 'we-editor-bar',
    standalone: true,
    imports: [CmsSplitButtonComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <header class="we-bar" data-test="we-bar">
            <span class="we-bar__name" data-test="we-bar-name">{{ state().name }}</span>
            @if (state().reason; as reason) {
                <span class="we-bar__reason" data-test="we-bar-reason">{{ reason }}</span>
            }
            <span class="we-bar__space"></span>
            @if (state().canEdit) {
                <div class="we-bar__mode" role="group" aria-label="Mode">
                    <button type="button" class="cms-btn cms-btn-sm" data-test="we-bar-read"
                            [attr.aria-pressed]="state().mode === 'view'" (click)="command.emit({ mode: 'view' })">Read</button>
                    <button type="button" class="cms-btn cms-btn-sm" data-test="we-bar-edit"
                            [attr.aria-pressed]="state().mode === 'edit'" (click)="command.emit({ mode: 'edit' })">Edit</button>
                </div>
            }
            @if (state().mode !== 'refused') {
                <cms-split-button label="Save" variant="primary" menuLabel="More ways to save"
                                  data-test="we-bar-save"
                                  [items]="saveItems()" [primaryReason]="blocked()" [busy]="state().saving"
                                  (primary)="command.emit('save')" (chosen)="onChosen($event)" />
            }
            <button type="button" class="cms-btn cms-btn-sm we-bar__close" data-test="we-bar-close"
                    aria-label="Close" title="Close" (click)="command.emit('close')">
                <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
        </header>
    `,
    styles: [`
        .we-bar {
            display: flex; align-items: center; gap: 8px; padding: 8px 12px;
            border-bottom: 1px solid var(--cms-border); background: var(--cms-surface);
        }
        .we-bar__name { font-weight: 600; color: var(--cms-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .we-bar__reason { color: var(--cms-text-secondary); font-size: .875rem; }
        .we-bar__space { flex: 1; }
        .we-bar__mode { display: inline-flex; gap: 2px; }
        .we-bar__mode [aria-pressed='true'] { background: var(--cms-selected-light); color: var(--cms-selected-text); }
    `],
})
export class EditorBarComponent {
    readonly state = input.required<EditorShellState>();
    /** Why Save as cannot run with this editor, or null when it can. */
    readonly saveAsReason = input<string | null>(null);
    readonly command = output<BarCommand>();

    /** Why Save cannot run now (the split button's reason), or null. */
    protected readonly blocked = computed(() => saveBlocked(this.state()));
    /** Save and close shares Save's reason; Save as runs wherever the file is read, but not while a save runs. */
    protected readonly saveItems = computed((): SplitButtonItem[] => [
        { id: 'save-close', label: 'Save and close', disabledReason: this.blocked() },
        { id: 'save-as', label: 'Save as...', disabledReason: this.state().saving ? 'Saving...' : this.saveAsReason() },
    ]);

    protected onChosen(id: string): void {
        if (id === 'save-close') this.command.emit('save-and-close');
        if (id === 'save-as') this.command.emit('save-as');
    }

    /** Esc closes, unless something inside took it first (a menu or popup marks the key handled). */
    @HostListener('document:keydown.escape', ['$event'])
    protected onEscape(event: Event): void {
        if (event.defaultPrevented) return;
        event.preventDefault();
        this.command.emit('close');
    }
}
