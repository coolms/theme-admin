import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { OverlayContainer } from '@angular/cdk/overlay';
import { UnsavedChangesService } from '@coolms/ui-angular';
import { closesAsItsClose } from './closes-as-its-close';

@Component({ standalone: true, template: '<input>' })
class TypedIntoComponent {
    readonly ref = inject(DialogRef);
    typed = false;
    asked = 0;

    constructor() {
        closesAsItsClose(this.ref, () => this.close(), () => this.typed);
    }

    /** Asks over what was typed; here the question is only counted. */
    close(): void {
        if (this.typed) this.asked++;
        else this.ref.close();
    }
}

/** A window with something typed is not closed by Escape or by a click beside it: both do what its Close does. */
describe('closesAsItsClose', () => {
    const opened = (): { ref: DialogRef<unknown, TypedIntoComponent>; dialog: TypedIntoComponent } => {
        const ref = TestBed.inject(Dialog).open<unknown, unknown, TypedIntoComponent>(TypedIntoComponent);
        return { ref, dialog: ref.componentInstance as TypedIntoComponent };
    };
    const container = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
    const escape = (taken = false): void => {
        const event = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
        if (taken) event.preventDefault();
        document.body.dispatchEvent(event);
    };
    const clickBeside = (): void => container().querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();

    afterEach(() => TestBed.inject(Dialog).closeAll());

    it.each([['Escape', () => escape()], ['a click beside it', () => clickBeside()]])('asks on %s when something was typed', (_what, leave) => {
        const { ref, dialog } = opened();
        dialog.typed = true;
        let closed = false;
        ref.closed.subscribe(() => (closed = true));

        leave();

        expect(dialog.asked).toBe(1);
        expect(closed).toBe(false);
    });

    it.each([['Escape', () => escape()], ['a click beside it', () => clickBeside()]])('closes on %s when nothing was typed', (_what, leave) => {
        const { ref } = opened();
        let closed = false;
        ref.closed.subscribe(() => (closed = true));

        leave();

        expect(closed).toBe(true);
    });

    it('leaves an Escape that something inside took for itself', () => {
        const { dialog } = opened();
        dialog.typed = true;

        escape(true);

        expect(dialog.asked).toBe(0);
    });

    it('is asked about when the page or the tab is left, for as long as it is open', () => {
        const unsaved = TestBed.inject(UnsavedChangesService);
        const { ref, dialog } = opened();
        expect(unsaved.anyDirty()).toBe(false);

        dialog.typed = true;
        expect(unsaved.anyDirty()).toBe(true);

        ref.close();
        expect(unsaved.anyDirty()).toBe(false);
    });
});
