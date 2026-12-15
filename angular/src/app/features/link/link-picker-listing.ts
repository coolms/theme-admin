/**
 * The nodes of a folder as the link picker lists them: folders first, then by name; hidden nodes kept (a person's
 * published files live in a hidden folder of their home, and the admin is for administrators, who see hidden nodes
 * marked); names starting with a dot left out (configuration, never a link target).
 */
export function pickerListing<T extends { readonly name: string; readonly type: string }>(nodes: ReadonlyArray<T>): T[] {
    return nodes
        .filter(n => !n.name.startsWith('.'))
        .sort((a, b) => {
            if (a.type === 'directory' && b.type !== 'directory') return -1;
            if (a.type !== 'directory' && b.type === 'directory') return 1;
            return a.name.localeCompare(b.name);
        });
}
