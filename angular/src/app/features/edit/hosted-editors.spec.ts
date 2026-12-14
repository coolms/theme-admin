import { TestBed } from '@angular/core/testing';
import { CodeEditorComponent } from '@coolms/ui-angular';
import { DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { HOSTED_EDITORS } from './edit.page';

/** The edit page draws the code editor and the document editor in the page; the rest open as their dialogs. */
describe('the editors the edit page hosts', () => {
    it('are the code editor and the document editor', () => {
        const hosted = TestBed.inject(HOSTED_EDITORS);
        expect([...hosted]).toEqual([CodeEditorComponent, DtmplEditorDialogComponent]);
    });
});
