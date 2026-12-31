/**
 * The spreadsheet formats the admin names before a spreadsheet is opened: which files the editor is for, and what a new
 * template is called. They are `@coolms/sheet-editor-angular`'s, written here because one import from that package's
 * entry puts the whole editor into the admin's first load. The spec holds them to the package's own.
 */
export const SHEET_DOCUMENT_MIME = 'application/x-coolms-sheet+json';
export const SHEET_DOCUMENT_EXT = '.dsheet';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const XLTX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.template';
