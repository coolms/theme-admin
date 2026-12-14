/**
 * A form field that cannot be changed looks unlike one that can, under the global styles: a muted surface and muted
 * text, and a cursor that says no. Every input and select class the admin's forms use (the dynamic form draws
 * `form-control cms-input`).
 */
describe('a form field that cannot be changed', () => {
    const drawn: HTMLElement[] = [];
    afterEach(() => drawn.splice(0).forEach(e => e.remove()));

    /** The look of a field of this kind, changeable or not. */
    function look(tag: 'input' | 'select', className: string, disabled: boolean): { background: string; color: string; cursor: string } {
        const field = document.createElement(tag);
        field.className = className;
        field.disabled = disabled;
        document.body.appendChild(field);
        drawn.push(field);
        const style = getComputedStyle(field);
        return { background: style.backgroundColor, color: style.color, cursor: style.cursor };
    }

    const kinds: Array<['input' | 'select', string]> = [
        ['input', 'cms-input'],
        ['input', 'form-control cms-input'],
        ['input', 'form-control'],
        ['select', 'cms-select'],
        ['select', 'form-select'],
    ];
    for (const [tag, className] of kinds) {
        it(`looks unlike a changeable one: ${tag}.${className.replace(' ', '.')}`, () => {
            const changeable = look(tag, className, false);
            const fixed = look(tag, className, true);
            expect(fixed.background, 'its surface').not.toBe(changeable.background);
            expect(fixed.color, 'its text').not.toBe(changeable.color);
            expect(fixed.cursor).toBe('not-allowed');
        });
    }
});
