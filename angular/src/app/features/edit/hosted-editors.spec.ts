import { TestBed } from '@angular/core/testing';
import { CodeEditorComponent } from '@coolms/ui-angular';
import { DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { SheetEditorDialogComponent } from '@coolms/sheet-editor-angular';
import { HOSTED_EDITORS } from './edit.page';

/** The edit page draws the code, document and spreadsheet editors in the page; the rest open as their dialogs. */
describe('the editors the edit page hosts', () => {
    it('are the code, document and spreadsheet editors', () => {
        const hosted = TestBed.inject(HOSTED_EDITORS);
        expect([...hosted]).toEqual([CodeEditorComponent, DtmplEditorDialogComponent, SheetEditorDialogComponent]);
    });
});
