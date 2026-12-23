import { answeredRows, type EditorRow } from './translation-detail.component';

/**
 * A translation save answers with every row of the catalogue. The rows are shown as stored, save for those typed in
 * after they were sent: their words stay, unsaved.
 */
describe('the translation rows a save answers', () => {
    const row = (key: string, override: string, serverOverride: string | null = null): EditorRow =>
        ({ key, baseline: `${key} in words`, serverOverride, override, dirty: override !== (serverOverride ?? '') });
    const stored = (key: string, override: string | null) => ({ key, baseline: `${key} in words`, override });

    it('are the stored ones, clean, when nothing was typed since', () => {
        const shown = [row('a', 'New'), row('b', '')];
        const sent = new Map(shown.map(r => [r.key, r.override]));
        expect(answeredRows([stored('a', 'New'), stored('b', null)], shown, sent)).toEqual([
            { key: 'a', baseline: 'a in words', serverOverride: 'New', override: 'New', dirty: false },
            { key: 'b', baseline: 'b in words', serverOverride: null, override: '', dirty: false },
        ]);
    });

    it('keep what was typed since they were sent, unsaved over the ones just stored', () => {
        const sent = new Map([['a', 'New'], ['b', ''], ['c', 'Third']]);
        const shown = [row('a', 'New words'), row('b', 'Typed'), row('c', '')];
        const rows = answeredRows([stored('a', 'New'), stored('b', null), stored('c', 'Third')], shown, sent);
        expect(rows.map(r => [r.override, r.serverOverride, r.dirty])).toEqual([
            ['New words', 'New', true],
            ['Typed', null, true],
            ['', 'Third', true],
        ]);
    });

    it('a plain read shows what is stored, whatever stood in the fields', () => {
        expect(answeredRows([stored('a', 'Stored')], [row('a', 'Typed')], null)[0]).toMatchObject({ override: 'Stored', dirty: false });
    });
});
