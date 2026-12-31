import { describe, expect, it } from 'vitest';
import { invitedWords } from './invited-words';

describe('what is said after an invitation', () => {
    const ann = { email: 'ann@example.test', mailed: true, kept: false };

    it('is on its way when the mail goes out, and says no more than that', () => {
        expect(invitedWords(ann)).toEqual({ type: 'success', message: 'The invitation is on its way to ann@example.test' });
    });

    it('is a warning when the mail stays on the machine', () => {
        const said = invitedWords({ ...ann, kept: true });
        expect(said.type).toBe('warning');
        expect(said.message).toContain('stays on this machine');
    });

    it('is an error when the mail could not be handed over, whatever else is said', () => {
        expect(invitedWords({ ...ann, mailed: false }).type).toBe('error');
        expect(invitedWords({ ...ann, mailed: false, kept: true }).type).toBe('error');
    });
});
