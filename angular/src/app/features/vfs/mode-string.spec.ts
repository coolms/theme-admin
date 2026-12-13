import { modeString } from './mode-string';

/** A mode as File System shows it, the three special bits in their run places, lower case when that run bit is set. */
describe('modeString', () => {
    const cases: Array<[number, string]> = [
        [0o755, 'rwxr-xr-x'],
        [0o640, 'rw-r-----'],
        [0o2775, 'rwxrwsr-x'],
        [0o2765, 'rwxrwSr-x'],
        [0o4755, 'rwsr-xr-x'],
        [0o4655, 'rwSr-xr-x'],
        [0o1777, 'rwxrwxrwt'],
        [0o1776, 'rwxrwxrwT'],
        [0o7777, 'rwsrwsrwt'],
    ];
    for (const [mode, shown] of cases) {
        it(`shows ${mode.toString(8)} as ${shown}`, () => {
            expect(modeString(mode)).toBe(shown);
        });
    }
});
