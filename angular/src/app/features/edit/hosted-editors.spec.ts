import { TestBed } from '@angular/core/testing';
import { CodeEditorComponent } from '@coolms/ui-angular';
import { DtmplEditorDialogComponent } from '@coolms/dtmpl-angular';
import { SheetEditorDialogComponent } from '@coolms/sheet-editor-angular';
import { CoolmsImageEditorHostComponent } from '@coolms/image-editor-angular';
import { DesignerEditorDialogComponent } from '../designer/designer-editor-dialog.component';
import { HOSTED_EDITORS, REDRAWN_ON_MODE } from './edit.page';

/**
 * The edit page draws the code, document, spreadsheet and image editors and the designer in the page; the rest open as their
 * dialogs. The designer is drawn again when the mode changes; the others switch in place.
 */
describe('the editors the edit page hosts', () => {
    it('are the code, document, spreadsheet and image editors and the designer', () => {
        const hosted = TestBed.inject(HOSTED_EDITORS);
        expect([...hosted]).toEqual([
            CodeEditorComponent, DtmplEditorDialogComponent, SheetEditorDialogComponent, DesignerEditorDialogComponent,
            CoolmsImageEditorHostComponent,
        ]);
    });

    it('the designer alone is drawn again when the mode changes', () => {
        expect([...TestBed.inject(REDRAWN_ON_MODE)]).toEqual([DesignerEditorDialogComponent]);
    });
});
