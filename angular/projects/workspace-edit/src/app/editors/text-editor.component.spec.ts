import { Component, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { isTextKind, TextEditorComponent } from './text-editor.component';

@Component({
    standalone: true,
    imports: [TextEditorComponent],
    template: `<we-text-editor [content]="'hello'" [readOnly]="ro()" mimeType="text/plain" (changed)="got.push($event)" />`,
})
class HostComponent {
    readonly ro = signal(false);
    readonly got: string[] = [];
    readonly editor = viewChild.required(TextEditorComponent);
}

/** The page's text editor shows the file's text, hands each change on, and switches to reading in place. */
describe('the editors page text editor', () => {
    let fixture: ComponentFixture<HostComponent>;
    const view = (): EditorView => EditorView.findFromDOM(
        (fixture.nativeElement as HTMLElement).querySelector('.cm-editor') as HTMLElement,
    )!;

    beforeEach(async () => {
        TestBed.configureTestingModule({ imports: [HostComponent] });
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
    });
    afterEach(() => fixture.destroy());

    it('opens text-like kinds only', () => {
        expect(['text/plain', 'text/markdown', 'application/json', 'application/ld+json', 'image/svg+xml'].every(isTextKind)).toBe(true);
        expect(['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png'].some(isTextKind)).toBe(false);
    });

    it('shows the text and hands each change on', () => {
        expect(view().state.doc.toString()).toBe('hello');
        view().dispatch({ changes: { from: 5, insert: ' world' } });
        expect(fixture.componentInstance.got).toEqual(['hello world']);
        expect(fixture.componentInstance.editor().text()).toBe('hello world');
    });

    it('switches to reading in place: the same view, no longer editable', () => {
        const before = view();
        fixture.componentInstance.ro.set(true);
        fixture.detectChanges();
        expect(view()).toBe(before);
        expect(before.state.readOnly).toBe(true);
        expect(before.contentDOM.getAttribute('contenteditable')).toBe('false');
    });
});
