import { Dialog } from '@angular/cdk/dialog';
import type { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { EditorActionContext } from '@coolms/editor-angular';
import { Editor, Node } from '@tiptap/core';
import { Document } from '@tiptap/extension-document';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Text } from '@tiptap/extension-text';
import { NodeSelection } from '@tiptap/pm/state';
import { of } from 'rxjs';
import { LinkWidget } from '../dtmpl/dtmpl-link-node';
import { LinkPickerRecentService } from '../services/link-picker-recent.service';
import type { LinkPickerHostData, LinkPickerHostResult } from '../types/link-picker.types';
import { OpenLinkPickerHandler } from './open-link-picker.handler';

/** A picture between words, and one that is a block of its own. */
const Mark = Node.create({ name: 'mark-picture', group: 'inline', inline: true, atom: true, parseHTML: () => [{ tag: 'i' }], renderHTML: () => ['i'] });
const Figure = Node.create({ name: 'figure-picture', group: 'block', atom: true, parseHTML: () => [{ tag: 'hr' }], renderHTML: () => ['hr'] });

const ADDRESS = 'https://example.test/prices';

describe('the link button of the page editor', () => {
    let editor: Editor;
    let given: LinkPickerHostData | null;
    /** What the author does in the window: closes it, or confirms with this label (null: the one that stood there). */
    let answer: { readonly label: string | null } | null;

    beforeEach(() => {
        given = null;
        answer = { label: null };
        TestBed.configureTestingModule({ providers: [OpenLinkPickerHandler, { provide: LinkPickerRecentService, useValue: { record: vi.fn() } }] });
    });
    afterEach(() => editor.destroy());

    const open = (content: string): void => {
        editor = new Editor({ extensions: [Document, Paragraph, Text, Mark, Figure, LinkWidget], content });
    };
    const select = (words: string): void => {
        let from = -1;
        editor.state.doc.descendants((node, at) => {
            const found = node.isText ? (node.text ?? '').indexOf(words) : -1;
            if (found >= 0 && from < 0) from = at + found;
        });
        if (from < 0) throw new Error(`not in the text: ${words}`);
        editor.commands.setTextSelection({ from, to: from + words.length });
    };
    const press = async (): Promise<void> => {
        const dialog = {
            open: (_: unknown, config: { data: LinkPickerHostData }) => {
                given = config.data;
                const label = answer === null ? '' : answer.label ?? (given.initialConfig?.label || ADDRESS);
                const result: LinkPickerHostResult | null = answer === null ? null
                    : { type: 'url', identifier: ADDRESS, label, target: '_self', rel: null, className: null, routeParams: null, useLatestLabel: false };
                return { closed: of(result) };
            },
        };
        const injector = { get: (token: unknown) => (token === Dialog ? dialog : null) } as unknown as Injector;
        await TestBed.inject(OpenLinkPickerHandler).execute({}, { editor, injector } as unknown as EditorActionContext);
    };
    /** The text as a reader sees it, each link in square brackets, a paragraph a line. */
    const seen = (): string => {
        const lines: string[] = [];
        editor.state.doc.forEach(block => {
            let line = block.type.name === 'figure-picture' ? '(figure)' : '';
            block.forEach(node => {
                line += node.type.name === 'linkWidget' ? `[${String(node.attrs['label'])}]` : node.type.name === 'mark-picture' ? '(picture)' : node.text ?? '';
            });
            lines.push(line);
        });
        return lines.join('\n');
    };

    it('makes the selected word the link', async () => {
        open('<p>Look at the prices before Monday.</p>');
        select('prices');
        await press();
        expect(given?.initialConfig).toEqual({ label: 'prices' });
        expect(seen()).toBe('Look at the [prices] before Monday.');
    });

    it('leaves the spaces selected with the word outside the link', async () => {
        open('<p>Look at the prices before Monday.</p>');
        select(' prices ');
        await press();
        expect(seen()).toBe('Look at the [prices] before Monday.');
    });

    it('takes the label the author writes instead', async () => {
        open('<p>Look at the prices before Monday.</p>');
        select('prices');
        answer = { label: 'new prices' };
        await press();
        expect(seen()).toBe('Look at the [new prices] before Monday.');
    });

    it('changes nothing when the window is closed', async () => {
        open('<p>Look at the prices before Monday.</p>');
        select('prices');
        answer = null;
        await press();
        expect(seen()).toBe('Look at the prices before Monday.');
    });

    it('puts a link where the cursor stands when nothing is selected', async () => {
        open('<p>Look at the prices.</p>');
        editor.commands.setTextSelection(1 + 'Look at '.length);
        await press();
        expect(given?.initialConfig).toBeUndefined();
        expect(seen()).toBe(`Look at [${ADDRESS}]the prices.`);
    });

    it('keeps two paragraphs selected together, and goes behind them', async () => {
        open('<p>First words.</p><p>Last words.</p>');
        editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
        await press();
        expect(given?.initialConfig).toBeUndefined();
        expect(seen()).toBe(`First words.\nLast words.[${ADDRESS}]`);
    });

    it('keeps a picture between the selected words', async () => {
        open('<p>See <i></i> here.</p>');
        editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
        await press();
        expect(seen()).toBe(`See (picture) here.[${ADDRESS}]`);
    });

    it('keeps a picture selected by itself', async () => {
        open('<p>Before.</p><hr><p>After.</p>');
        const at = editor.state.doc.firstChild?.nodeSize ?? 0;
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)));
        await press();
        expect(seen()).toContain('Before.\n(figure)\n');
        expect(seen()).toContain(`[${ADDRESS}]`);
        expect(seen()).toContain('After.');
    });

    it('keeps words with a brace, which the stored link cannot hold', async () => {
        open('<p>Write {name} here.</p>');
        select('{name}');
        await press();
        expect(given?.initialConfig).toBeUndefined();
        expect(seen()).toBe(`Write {name}[${ADDRESS}] here.`);
    });

    it('takes words selected right behind a link for a new one, and a cursor there for that link', async () => {
        open('<p><a data-widget="link" data-target-type="url" data-target-id="https://example.test/old">old</a>prices</p>');
        select('prices');
        await press();
        expect(given?.initialTarget).toBeUndefined();
        expect(seen()).toBe('[old][prices]');

        editor.commands.setTextSelection(2);
        await press();
        expect(given?.initialTarget?.identifier).toBe('https://example.test/old');
        expect(given?.initialConfig?.label).toBe('old');
        expect(seen()).toBe('[old][prices]');
    });
});
