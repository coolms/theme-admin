import { describe, expect, it } from 'vitest';
import { composerAction, sendTitle, sendsMessage } from './composer-send';

const key = (held: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Enter', ...held });

describe('composerAction', () => {
    it('with the bar closed: Enter sends, Shift+Enter is a new line', () => {
        expect(composerAction(key({}), false, false)).toBe('send');
        expect(composerAction(key({ shiftKey: true }), false, false)).toBe('newline');
        expect(composerAction(key({ ctrlKey: true }), false, false)).toBe('send');
        expect(composerAction(key({ altKey: true }), false, false)).toBeNull();
        expect(composerAction(new KeyboardEvent('keydown', { key: 'a' }), false, false)).toBeNull();
    });

    it('with the bar open: Enter is a new line, Ctrl or Cmd with Enter sends', () => {
        expect(composerAction(key({}), true, false)).toBe('newline');
        expect(composerAction(key({ shiftKey: true }), true, false)).toBe('newline');
        expect(composerAction(key({ ctrlKey: true }), true, false)).toBe('send');
        expect(composerAction(key({ metaKey: true }), true, false)).toBe('send');
    });

    it('on a touch device Enter is always a new line', () => {
        expect(composerAction(key({}), false, true)).toBe('newline');
        expect(composerAction(key({ ctrlKey: true }), true, true)).toBe('newline');
    });

    it('leaves a key to the input method that is composing', () => {
        expect(sendsMessage(key({ isComposing: true }), false, false)).toBe(false);
        expect(sendsMessage(key({ keyCode: 229 } as KeyboardEventInit), false, false)).toBe(false);
    });

    it('Send names the key that sends', () => {
        expect(sendTitle(false)).toBe('Send (Enter)');
        expect(sendTitle(true)).toBe('Send (Ctrl+Enter)');
    });
});
