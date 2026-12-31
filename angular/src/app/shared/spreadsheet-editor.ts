import type { Type } from '@angular/core';

/**
 * The spreadsheet editor, fetched when the first spreadsheet is opened and once. Where an editor is told apart by its
 * component, this function stands for it: the component itself would bring the editor along.
 */
export const loadSpreadsheetEditor = (): Promise<Type<unknown>> =>
    import('@coolms/sheet-editor-angular').then(m => m.SheetEditorDialogComponent);
