import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { changed, openEditor, type EditorFacts, type EditorShellState } from '@coolms/ui-client';
import { EditorBarComponent, type BarCommand } from './editor-bar.component';
import { tellFrame } from './frame-messages';

const FACTS: EditorFacts = {
    path: '/home/u/Offer.docx', name: 'Offer.docx',
    rights: { read: true, write: true }, opensWith: { editor: 'document', viewer: null }, version: 'v1',
};

@Component({
    standalone: true,
    imports: [EditorBarComponent],
    template: `<we-editor-bar [state]="state()" (command)="got.push($event)" />`,
})
class HostComponent {
    readonly state = signal<EditorShellState>(openEditor(FACTS));
    readonly got: BarCommand[] = [];
}

/**
 * The editors page's bar draws the editor shell's state and hands each press to the page: the switch only where the
 * person may edit, Save refused with its reason until something changed, Close and Esc; and the frame is told only
 * when the page is framed, only to its own origin.
 */
describe('EditorBarComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;
    const q = (t: string): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector(`[data-test="${t}"]`);

    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [HostComponent] });
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        fixture.detectChanges();
    });
    afterEach(() => fixture.destroy());

    it('names the file; a file the person may edit has the switch, and Save is refused until something changed', () => {
        expect(q('we-bar-name')!.textContent!.trim()).toBe('Offer.docx');
        expect(q('we-bar-edit')!.getAttribute('aria-pressed')).toBe('true');
        const save = q('split-primary') as HTMLButtonElement;
        expect(save.getAttribute('aria-disabled')).toBe('true');
        expect(save.title).toBe('No changes to save.');
        host.state.set(changed(host.state()));
        fixture.detectChanges();
        expect(save.getAttribute('aria-disabled')).toBeNull();
        save.click();
        expect(host.got).toEqual(['save']);
    });

    it('a file read only says why and has no switch', () => {
        host.state.set(openEditor({ ...FACTS, rights: { read: true, write: false } }));
        fixture.detectChanges();
        expect(q('we-bar-reason')!.textContent!.trim()).toBe('You can read this file.');
        expect(q('we-bar-edit')).toBeNull();
    });

    it('the switch, Close and Esc are handed to the page; Esc taken by something inside is not', () => {
        (q('we-bar-read') as HTMLButtonElement).click();
        (q('we-bar-close') as HTMLButtonElement).click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        taken.preventDefault();
        document.dispatchEvent(taken);
        expect(host.got).toEqual([{ mode: 'view' }, 'close', 'close']);
    });

    it('a file nothing opens has no Save, only Close', () => {
        host.state.set(openEditor({ ...FACTS, rights: { read: false, write: false } }));
        fixture.detectChanges();
        expect(q('we-bar-save')).toBeNull();
        expect(q('we-bar-close')).not.toBeNull();
    });
});

describe('tellFrame', () => {
    it('tells the parent, to its own origin, only when framed', () => {
        const sent: Array<[unknown, string]> = [];
        const parent = { postMessage: (m: unknown, o: string) => void sent.push([m, o]) };
        const framed = { parent, location: { origin: 'https://example.test' } };
        expect(tellFrame(framed, { type: 'coolms.editor.ready', path: '/a.txt' })).toBe(true);
        expect(sent).toEqual([[{ type: 'coolms.editor.ready', path: '/a.txt' }, 'https://example.test']]);

        const standalone = { parent: null as unknown as typeof parent, location: { origin: 'https://example.test' } };
        expect(tellFrame(standalone, { type: 'coolms.editor.ready', path: '/a.txt' })).toBe(false);
        const own: { parent: unknown; location: { origin: string } } = { parent: null, location: { origin: 'https://example.test' } };
        own.parent = own;
        expect(tellFrame(own as never, { type: 'coolms.editor.ready', path: '/a.txt' })).toBe(false);
        expect(sent).toHaveLength(1);
    });
});
