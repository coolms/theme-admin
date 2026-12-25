import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { AppComponent } from './app.component';

const KINDS = ['dragover', 'drop'] as const;

/** Sends a drag event as the browser does; true when the browser was kept from acting on it. */
function drag(at: EventTarget, type: (typeof KINDS)[number], fill: (data: DataTransfer) => void): boolean {
    const dataTransfer = new DataTransfer();
    fill(dataTransfer);

    return !at.dispatchEvent(new DragEvent(type, { bubbles: true, composed: true, cancelable: true, dataTransfer }));
}

const aFile = (data: DataTransfer): void => void data.items.add(new File(['x'], 'a.pdf', { type: 'application/pdf' }));

describe('a file dropped in the admin', () => {
    let app: ComponentFixture<AppComponent>;
    let page: HTMLElement;
    /** Beside the page, where dialogs and menus stand. */
    let overlay: HTMLElement;
    let pointer: MockInstance<(effect: DataTransfer['dropEffect']) => void>;

    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [AppComponent], providers: [provideRouter([])] });
        app = TestBed.createComponent(AppComponent);
        app.detectChanges();
        page = app.nativeElement as HTMLElement;
        overlay = document.body.appendChild(document.createElement('div'));
        pointer = vi.spyOn(DataTransfer.prototype, 'dropEffect', 'set');
    });
    afterEach(() => overlay.remove());

    const put = (parent: HTMLElement, html: string): HTMLElement => {
        parent.insertAdjacentHTML('beforeend', html);

        return parent.lastElementChild as HTMLElement;
    };

    it('does nothing where nothing takes it, in a page and in a dialog, and the pointer says so', () => {
        for (const parent of [page, overlay, document.body]) {
            pointer.mockClear();
            expect(drag(parent, 'dragover', aFile)).toBe(true);
            expect(pointer.mock.calls).toEqual([['none']]);
            expect(drag(parent, 'drop', aFile)).toBe(true);
        }
    });

    it('goes to the place that takes it, in a page and in a dialog', () => {
        for (const parent of [page, overlay]) {
            const zone = put(parent, '<div><i></i></div>');
            const heard: string[] = [];
            for (const type of KINDS) {
                zone.addEventListener(type, event => {
                    event.preventDefault();
                    event.dataTransfer!.dropEffect = 'copy';
                    heard.push(type);
                });
                pointer.mockClear();
                expect(drag(zone.firstElementChild!, type, aFile), type).toBe(true);
                // A drag made by a script does not keep what is set on it, so the setting itself is read.
                expect(pointer.mock.calls, type + ': what it answered, and nothing after it').toEqual([['copy']]);
            }
            expect(heard).toEqual(['dragover', 'drop']);
        }
    });

    it('does nothing where the drag was taken and the drop is not', () => {
        const editor = put(page, '<div></div>');
        editor.addEventListener('dragover', event => event.preventDefault());
        expect(drag(editor, 'dragover', aFile)).toBe(true);
        expect(pointer.mock.calls).toEqual([]);
        expect(drag(editor, 'drop', aFile)).toBe(true);
    });

    it('goes into a field for files, unless the field is off', () => {
        for (const type of KINDS) {
            expect(drag(put(page, '<input type="file">'), type, aFile), type).toBe(false);
            expect(drag(put(page, '<input type="file" disabled>'), type, aFile), type).toBe(true);
            expect(drag(put(page, '<fieldset disabled><input type="file"></fieldset>').firstElementChild!, type, aFile), type).toBe(true);
            expect(drag(put(page, '<input type="text">'), type, aFile), type).toBe(true);
        }
    });

    it('a dragged link or text is no file and is left to the page', () => {
        for (const type of KINDS) {
            expect(drag(page, type, data => data.setData('text/uri-list', 'https://example.test/')), type).toBe(false);
            expect(drag(page, type, data => data.setData('text/plain', 'words')), type).toBe(false);
        }
        expect(pointer.mock.calls).toEqual([]);
    });

    it('a picture of the page itself is left to the page while it is dragged, though it says it is a file', () => {
        const picture = put(page, '<b></b>');
        picture.addEventListener('dragstart', event => event.stopPropagation());
        const start = (): boolean => picture.dispatchEvent(new DragEvent('dragstart', { bubbles: true, composed: true }));
        for (const over of [
            () => picture.dispatchEvent(new DragEvent('dragend', { bubbles: true, composed: true })),
            // Taken out of the page while it was dragged: its end is not told.
            () => document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })),
        ]) {
            start();
            for (const type of KINDS) expect(drag(page, type, aFile), type).toBe(false);
            over();
            for (const type of KINDS) expect(drag(page, type, aFile), type + ' after it').toBe(true);
        }
    });

    it('is the browser\'s again once the admin is gone', () => {
        app.destroy();
        for (const type of KINDS) expect(drag(document.body, type, aFile), type).toBe(false);
    });
});
