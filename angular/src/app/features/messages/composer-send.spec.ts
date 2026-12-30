import { describe, expect, it } from 'vitest';
import { composerAction, cursorWithin, SEND_TITLE, sendsMessage } from './composer-send';

const key = (held: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Enter', ...held });

describe('composerAction', () => {
    it('Enter sends, and is the text\'s own in an item of a list and in a block of code', () => {
        expect(composerAction(key({}), null, false)).toBe('send');
        expect(composerAction(key({}), 'list', false)).toBe('newline');
        expect(composerAction(key({}), 'code', false)).toBe('newline');
        expect(composerAction(new KeyboardEvent('keydown', { key: 'a' }), null, false)).toBe('ignore');
    });

    it.each([null, 'list', 'code'] as const)('Ctrl or Cmd with Enter always sends and Shift with Enter never does (%s)', within => {
        expect(composerAction(key({ ctrlKey: true }), within, false)).toBe('send');
        expect(composerAction(key({ metaKey: true }), within, false)).toBe('send');
        expect(composerAction(key({ shiftKey: true }), within, false)).toBe('newline');
    });

    it('on a touch device Enter is always a new line', () => {
        expect(composerAction(key({}), null, true)).toBe('newline');
        expect(composerAction(key({ ctrlKey: true }), null, true)).toBe('newline');
    });

    it('leaves a key to the input method that is composing', () => {
        expect(sendsMessage(key({ isComposing: true }), false)).toBe(false);
        expect(sendsMessage(key({ keyCode: 229 } as KeyboardEventInit), false)).toBe(false);
    });

    it('Send names the key that sends', () => {
        expect(SEND_TITLE).toBe('Send (Enter)');
    });
});

describe('cursorWithin', () => {
    const at = (html: string, selector: string): Node => {
        const body = new DOMParser().parseFromString(html, 'text/html').body;
        return body.querySelector(selector)!.firstChild!;
    };

    it('says the nearest of the two the cursor stands in, and nothing for words of code in a line', () => {
        expect(cursorWithin(at('<ul><li><p>one</p></li></ul>', 'p'))).toBe('list');
        expect(cursorWithin(at('<pre><code>a = 1</code></pre>', 'code'))).toBe('code');
        expect(cursorWithin(at('<ul><li><pre><code>a = 1</code></pre></li></ul>', 'code'))).toBe('code');
        expect(cursorWithin(at('<p>set <code>a</code></p>', 'code'))).toBeNull();
        expect(cursorWithin(null)).toBeNull();
    });
});
