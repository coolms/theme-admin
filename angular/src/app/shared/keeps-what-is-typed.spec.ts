import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { OverlayContainer } from '@angular/cdk/overlay';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ConfirmDialogService, UnsavedChangesService } from '@coolms/ui-angular';
import { keepsWhatIsTyped } from './keeps-what-is-typed';

@Component({ standalone: true, template: '<input><select><option>one</option></select>' })
class FormWindowComponent {
    readonly ref = keepsWhatIsTyped(inject<DialogRef<string>>(DialogRef));
}

/** The window of a form keeps what was typed in it when Escape is pressed or a click lands beside it. */
describe('keepsWhatIsTyped', () => {
    let agrees: boolean;
    let closed: number;
    const confirmDiscard = vi.fn(() => of(agrees));

    function opened(disableClose = false): DialogRef<string, FormWindowComponent> {
        agrees = false;
        closed = 0;
        confirmDiscard.mockClear();
        TestBed.configureTestingModule({ providers: [{ provide: ConfirmDialogService, useValue: { confirmDiscard } }] });
        const ref = TestBed.inject(Dialog).open<string, unknown, FormWindowComponent>(FormWindowComponent, { disableClose });
        ref.closed.subscribe(() => closed++);
        return ref;
    }
    const container = (): HTMLElement => TestBed.inject(OverlayContainer).getContainerElement();
    const type = (event = 'input', field = 'input'): void => {
        container().querySelector(field)!.dispatchEvent(new Event(event, { bubbles: true }));
    };
    const escape = (taken = false): void => {
        const event = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
        if (taken) event.preventDefault();
        document.body.dispatchEvent(event);
    };
    const clickBeside = (): void => container().querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();

    afterEach(() => TestBed.inject(Dialog).closeAll());

    it.each([
        ['Escape', 'typed', () => escape(), () => type()],
        ['a click beside it', 'typed', () => clickBeside(), () => type()],
        ['Escape', 'chosen from a list', () => escape(), () => type('change', 'select')],
    ])('asks on %s when something was %s, and closes only when told to', (_how, _what, leave, fill) => {
        opened();
        fill();

        leave();
        expect(confirmDiscard).toHaveBeenCalledOnce();
        expect(closed).toBe(0);

        agrees = true;
        leave();
        expect(closed).toBe(1);
    });

    it.each([['Escape', () => escape()], ['a click beside it', () => clickBeside()]])('closes at once on %s with nothing typed', (_how, leave) => {
        opened();

        leave();

        expect(confirmDiscard).not.toHaveBeenCalled();
        expect(closed).toBe(1);
    });

    it('does not ask on its own Cancel', () => {
        const ref = opened();
        type();

        ref.componentInstance!.ref.close();

        expect(confirmDiscard).not.toHaveBeenCalled();
        expect(closed).toBe(1);
    });

    it('leaves an Escape that something inside took, and a window that says itself how it closes', () => {
        opened();
        type();
        escape(true);
        expect(confirmDiscard).not.toHaveBeenCalled();
        TestBed.inject(Dialog).closeAll();
        TestBed.resetTestingModule();

        opened(true);
        type();
        escape();
        expect(confirmDiscard).not.toHaveBeenCalled();
        expect(closed).toBe(0);
    });

    it('is asked about when the page or the tab is left, from the first key until it is closed', () => {
        const ref = opened();
        const unsaved = TestBed.inject(UnsavedChangesService);
        expect(unsaved.anyDirty()).toBe(false);

        type();
        type();
        expect(unsaved.anyDirty()).toBe(true);

        ref.close();
        expect(unsaved.anyDirty()).toBe(false);
    });
});
