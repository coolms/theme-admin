import type { Mark } from '@tiptap/pm/model';
import { TextSelection, type EditorState } from '@tiptap/pm/state';

/** Where a new link goes: the part of the text it takes the place of, and the words that stood there. */
export interface LinkPlace {
    readonly from: number;
    readonly to: number;
    /** What the link says unless the author writes something else; empty when no words were selected. */
    readonly label: string;
    /**
     * How all of the words are written, as bold: the link in their place is written the same. An ordinary link on them is
     * not taken along: a link inside a link would end it there, and the words behind would lose their address on the next load.
     */
    readonly marks: readonly Mark[];
}

/**
 * Words selected inside one paragraph become the link: it takes their place and says the same, and the spaces at either
 * end stay outside it. Whatever else is selected (a picture, cells of a table, several paragraphs) stays, and the link
 * goes behind it; so do words with a brace, which the stored form of a link cannot hold.
 */
export function linkPlaceOf({ doc, selection }: EditorState): LinkPlace {
    const { $from, $to, from, to } = selection;
    const behind: LinkPlace = { from: to, to, label: '', marks: [] };
    if (!(selection instanceof TextSelection) || !$from.sameParent($to)) return behind;

    let onlyWords = true;
    let marks: readonly Mark[] | null = null;
    doc.nodesBetween(from, to, node => {
        if (!node.isInline) return;
        if (!node.isText) onlyWords = false;
        marks = (marks ?? node.marks).filter(mark => mark.type.name !== 'link' && mark.isInSet(node.marks));
    });
    if (!onlyWords) return behind;

    const selected = doc.textBetween(from, to);
    const label = selected.trim();
    if (label === '' || /[{}]/.test(label)) return behind;
    const start = from + selected.indexOf(label);
    return { from: start, to: start + label.length, label, marks: marks ?? [] };
}
