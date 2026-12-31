import * as editor from '@coolms/sheet-editor-angular';
import { describe, expect, it } from 'vitest';
import { loadSpreadsheetEditor } from './spreadsheet-editor';
import * as formats from './spreadsheet-formats';

/** The admin names the spreadsheet's formats without the editor, whose own they are. */
describe('the spreadsheet formats the admin names', () => {
    it('are the ones the spreadsheet editor names', () => {
        const names = Object.keys(formats) as (keyof typeof formats)[];
        expect(names.length).toBe(4);
        for (const name of names) expect(formats[name], name).toBe(editor[name]);
    });

    it('open in that editor', async () => {
        expect(await loadSpreadsheetEditor()).toBe(editor.SheetEditorDialogComponent);
    });
});
