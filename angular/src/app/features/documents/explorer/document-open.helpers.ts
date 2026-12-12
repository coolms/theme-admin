import { isEditedAsDocx } from '@coolms/dtmpl-angular';

import type { NodeDto } from '../../vfs/vfs.types';

/**
 * Whether a document of the list opens in its editor: a Word document or template (`.docx`, `.dotx`) is edited in
 * place in the page editor, as the File System opens it, when an editor is registered for its type. Any other file,
 * and a Word file with no editor registered, is shown in the viewer for its format.
 */
export function opensInEditor(
    node: Pick<NodeDto, 'path' | 'mimeType'>,
    hasEditorForMime: (mime: string | null) => boolean,
): boolean {
    return isEditedAsDocx(node.path) && hasEditorForMime(node.mimeType);
}
