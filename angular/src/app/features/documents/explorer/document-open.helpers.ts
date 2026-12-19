import type { NodeDto } from '../../vfs/vfs.types';

/**
 * Whether a document of the list opens in an editor: when one is registered for its type, the file opens there, as the
 * File System opens it (a Word document or template, a native document, a spreadsheet, a template body). A kind the
 * list can create therefore opens where it was made. Any other file (a PDF, an image, a presentation) is shown in the
 * viewer for its format.
 */
export function opensInEditor(
    node: Pick<NodeDto, 'mimeType'>,
    hasEditorForMime: (mime: string | null) => boolean,
): boolean {
    return hasEditorForMime(node.mimeType);
}

/** Whether a path names a Word document or template, which is read in the editor's own page. */
export function isWordFile(path: string): boolean {
    return /\.(docx|dotx)$/i.test(path);
}
