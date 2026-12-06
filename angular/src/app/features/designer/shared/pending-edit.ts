/** A form control whose edit is committed on its `change` event. */
type EditControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const isControl = (el: unknown): el is EditControl =>
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

/**
 * The edit still in a focused field of an editor.
 *
 * Every designer editor (its property panel, the decision table) commits a field on the field's `change` event:
 * when the person leaves the field or presses Enter. A value typed and not yet left has made no command, so the page
 * is not unsaved yet, and closing the editor by Esc, a route change or closing the tab asked nothing. Before any of
 * those asks whether there are unsaved changes, {@link commit} commits the focused field as leaving it would: only
 * when its value differs from the one it had on focus, so a field merely visited changes nothing.
 */
export class PendingEdit {
    /** The value a field had on focus, and again each time it committed (Enter, a choice), so a commit is sent once. */
    private readonly remember = (ev: Event): void => {
        if (isControl(ev.target)) this.started.set(ev.target, ev.target.value);
    };
    private readonly started = new WeakMap<EditControl, string>();

    constructor(private readonly root: HTMLElement) {
        root.addEventListener('focusin', this.remember);
        root.addEventListener('change', this.remember);
    }

    /** Commits the focused field's edit, if it holds one. */
    commit(): void {
        const active = this.root.ownerDocument.activeElement;
        if (!isControl(active) || !this.root.contains(active)) return;
        const before = this.started.get(active);
        if (before === undefined || before === active.value) return;
        this.started.set(active, active.value);
        active.dispatchEvent(new Event('change', { bubbles: true }));
    }

    dispose(): void {
        this.root.removeEventListener('focusin', this.remember);
        this.root.removeEventListener('change', this.remember);
    }
}
