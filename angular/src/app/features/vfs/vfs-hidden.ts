/**
 * The nodes of a folder this person is shown: everything to an administrator, who sees a hidden node marked as
 * hidden; to anyone else, the folder without its hidden nodes (a module's service folders: chat uploads, mail
 * attachments, temporary files). Hidden changes no permission: a hidden node is only left out of the list.
 */
export function listedFor<T extends { readonly isHidden?: boolean }>(nodes: ReadonlyArray<T>, administrator: boolean): T[] {
    return administrator ? [...nodes] : nodes.filter(n => n.isHidden !== true);
}
