import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, afterNextRender, effect, input, output, viewChild } from '@angular/core';
import { basicSetup } from 'codemirror';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';

/** The MIME types the page's text editor opens. */
export function isTextKind(mimeType: string): boolean {
    return mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'application/xml'
        || mimeType.endsWith('+json') || mimeType.endsWith('+xml');
}

function language(mimeType: string): Extension {
    if (mimeType.includes('json')) return json();
    if (mimeType.includes('markdown')) return markdown();
    return [];
}

/** CodeMirror painted with the design tokens, so the page's light or dark follows Workspace's. */
const tokenTheme = EditorView.theme({
    '&': { backgroundColor: 'var(--cms-surface)', color: 'var(--cms-text)', height: '100%' },
    '.cm-content': { caretColor: 'var(--cms-text)', fontFamily: 'ui-monospace, monospace' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--cms-text)' },
    '.cm-gutters': { backgroundColor: 'var(--cms-surface-muted)', color: 'var(--cms-text-muted)', border: 'none' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'var(--cms-active-bg)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--cms-info-subtle)' },
});

/**
 * The editors page's text editor: a file's text in CodeMirror, read only when the shell says so (switched in place,
 * never reopened), each change handed to the page. Its language follows the file's MIME type.
 */
@Component({
    selector: 'we-text-editor',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `<div class="we-text" #host data-test="we-text-editor"></div>`,
    styles: [`:host { display: block; height: 100%; } .we-text { height: 100%; }`],
})
export class TextEditorComponent implements OnDestroy {
    readonly content = input.required<string>();
    readonly readOnly = input(false);
    readonly mimeType = input('text/plain');
    readonly changed = output<string>();

    private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
    private readonly editable = new Compartment();
    private view: EditorView | null = null;

    constructor() {
        afterNextRender(() => {
            this.view = new EditorView({
                parent: this.host().nativeElement,
                state: EditorState.create({
                    doc: this.content(),
                    extensions: [
                        basicSetup,
                        tokenTheme,
                        language(this.mimeType()),
                        this.editable.of(this.editableExtension(this.readOnly())),
                        EditorView.updateListener.of((update) => {
                            if (update.docChanged) this.changed.emit(update.state.doc.toString());
                        }),
                    ],
                }),
            });
        });
        // Reading and editing switch in place: the same view, its editable flag changed.
        effect(() => {
            const ro = this.readOnly();
            this.view?.dispatch({ effects: this.editable.reconfigure(this.editableExtension(ro)) });
        });
    }

    /** The text as it stands now (what Save sends). */
    text(): string {
        return this.view?.state.doc.toString() ?? this.content();
    }

    ngOnDestroy(): void {
        this.view?.destroy();
        this.view = null;
    }

    private editableExtension(readOnly: boolean): Extension {
        return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
    }
}
