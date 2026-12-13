import { rangeOfText } from './quote-range';

/** Quoted words are found in a message as it is drawn, across its elements, read as a reader reads it. */
describe('rangeOfText', () => {
    function drawn(html: string): HTMLElement {
        const el = document.createElement('span');
        el.innerHTML = html;
        return el;
    }

    it('finds words within one run of text', () => {
        const el = drawn('Let us meet at ten.');
        expect(rangeOfText(el, 'meet at ten')?.toString()).toBe('meet at ten');
    });

    it('finds words that run through a link and bold, as a reader reads them', () => {
        const el = drawn('See <a href="#">this page</a>, then <b>call</b>!');
        expect(rangeOfText(el, 'this page, then')?.toString()).toBe('this page, then');
        expect(rangeOfText(el, 'call!')?.toString()).toBe('call!');
    });

    it('reads runs of space as one and case aside', () => {
        const el = drawn('One\n\n  two   THREE');
        expect(rangeOfText(el, 'one two three')?.toString()).toBe('One\n\n  two   THREE');
    });

    it('finds nothing for words the message no longer holds, or for none', () => {
        const el = drawn('Let us meet at eleven.');
        expect(rangeOfText(el, 'at ten')).toBeNull();
        expect(rangeOfText(el, '   ')).toBeNull();
    });
});
