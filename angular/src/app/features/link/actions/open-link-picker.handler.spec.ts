import { Dialog } from '@angular/cdk/dialog';
import type { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { EditorActionContext } from '@coolms/editor-angular';
import { Editor, Node } from '@tiptap/core';
import { Bold } from '@tiptap/extension-bold';
import { Document } from '@tiptap/extension-document';
import { Link } from '@tiptap/extension-link';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Table } from '@tiptap/extension-table';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableRow } from '@tiptap/extension-table-row';
import { Text } from '@tiptap/extension-text';
import { NodeSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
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
    /** What happens to the text while the window is open. */
    let meanwhile: () => void;

    beforeEach(() => {
        given = null;
        answer = { label: null };
        meanwhile = () => undefined;
        TestBed.configureTestingModule({ providers: [OpenLinkPickerHandler, { provide: LinkPickerRecentService, useValue: { record: vi.fn() } }] });
    });
    afterEach(() => editor.destroy());

    const open = (content: string): void => {
        editor = new Editor({ extensions: [Document, Paragraph, Text, Bold, Link, Table, TableRow, TableHeader, TableCell, Mark, Figure, LinkWidget], content });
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
                meanwhile();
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

    it('keeps the words of the cells selected in a table', async () => {
        open('<table><tbody><tr><td><p>One</p></td><td><p>Two</p></td></tr></tbody></table><p>After.</p>');
        const cells: number[] = [];
        editor.state.doc.descendants((node, at) => void (node.type.name === 'tableCell' && cells.push(at)));
        editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[1])));
        await press();
        expect(given?.initialConfig).toBeUndefined();
        const texts: string[] = [];
        editor.state.doc.descendants(node => void (node.type.name === 'tableCell' && texts.push(node.textContent)));
        expect(texts).toEqual(['One', 'Two']);
        expect(editor.getHTML().split('data-widget="link"').length - 1).toBe(1);
    });

    it('takes the words where they stand by then, when the text before them grew while the window was open', async () => {
        open('<p>Look at the prices before Monday.</p>');
        select('prices');
        meanwhile = () => editor.view.dispatch(editor.state.tr.insertText('Now: ', 1));
        await press();
        expect(seen()).toBe('Now: Look at the [prices] before Monday.');
    });

    it('writes the link in bold where all of the words are bold, and not where one is', async () => {
        open('<p>Look at <strong>the prices</strong> before Monday.</p>');
        select('prices');
        await press();
        expect(editor.getHTML()).toMatch(/<strong>the <a [^>]*data-widget="link"[^>]*>prices<\/a><\/strong> before/);

        editor.commands.setContent('<p>Look at <strong>the</strong> prices.</p>');
        editor.commands.setTextSelection({ from: 1 + 'Look at '.length, to: 1 + 'Look at the prices'.length });
        await press();
        expect(seen()).toBe('Look at [the prices].');
        expect(editor.getHTML()).not.toContain('<strong>');
    });

    it('puts the new link beside an ordinary one it is made in, never inside, so the words around keep their address', async () => {
        const addresses = (): string[] => {
            const found: string[] = [];
            editor.state.doc.descendants(node => {
                const old = node.marks.find(mark => mark.type.name === 'link')?.attrs['href'];
                if (node.isInline) found.push(`${node.isText ? node.text ?? '' : String(node.attrs['label'])}: ${String(old ?? node.attrs['targetId'] ?? 'none')}`);
            });
            return found;
        };
        open('<p>Our <a href="https://example.test/old">new <strong>prices</strong> today</a>.</p>');
        select('prices');
        await press();
        const wanted = ['Our : none', 'new : https://example.test/old', `prices: ${ADDRESS}`, ' today: https://example.test/old', '.: none'];
        expect(addresses()).toEqual(wanted);
        expect(editor.getHTML()).toMatch(/<strong><a [^>]*data-widget="link"[^>]*>prices<\/a><\/strong>/);

        editor.commands.setContent(editor.getHTML());
        expect(addresses()).toEqual(wanted);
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
