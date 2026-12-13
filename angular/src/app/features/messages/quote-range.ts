/**
 * Where quoted words stand in a message as it is drawn: the range of the first place its text holds them, read as a
 * reader reads it (every run of spaces one space, case aside), across the elements the words run through; null when
 * the text no longer holds them.
 */
export function rangeOfText(root: Node, words: string): Range | null {
    const needle = words.replace(/\s+/g, ' ').trim().toLowerCase();
    if (needle === '') {
        return null;
    }
    // The text as read, one character per source character, with where each came from.
    let read = '';
    const from: { node: Text; offset: number }[] = [];
    let afterSpace = true;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
        const text = n as Text;
        for (let i = 0; i < text.data.length; i++) {
            const ch = text.data[i];
            if (/\s/.test(ch)) {
                if (afterSpace) continue;
                read += ' ';
                from.push({ node: text, offset: i });
                afterSpace = true;
                continue;
            }
            for (const lower of ch.toLowerCase()) {
                read += lower;
                from.push({ node: text, offset: i });
            }
            afterSpace = false;
        }
    }
    const at = read.indexOf(needle);
    if (at < 0) {
        return null;
    }
    const first = from[at];
    const last = from[at + needle.length - 1];
    const range = document.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset + 1);
    return range;
}
