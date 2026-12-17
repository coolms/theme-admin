import { describe, expect, it } from 'vitest';
import { sendsMessage } from './composer-send';

const key = (held: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Enter', ...held });

describe('sendsMessage', () => {
    it('sends by Ctrl or Cmd with Enter alone', () => {
        expect(sendsMessage(key({ ctrlKey: true }))).toBe(true);
        expect(sendsMessage(key({ metaKey: true }))).toBe(true);
        expect(sendsMessage(key({}))).toBe(false);
        expect(sendsMessage(key({ shiftKey: true }))).toBe(false);
        expect(sendsMessage(key({ altKey: true }))).toBe(false);
        expect(sendsMessage(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }))).toBe(false);
    });

    it('leaves a key to the input method that is composing', () => {
        expect(sendsMessage(key({ ctrlKey: true, isComposing: true }))).toBe(false);
        expect(sendsMessage(key({ ctrlKey: true, keyCode: 229 } as KeyboardEventInit))).toBe(false);
    });
});
