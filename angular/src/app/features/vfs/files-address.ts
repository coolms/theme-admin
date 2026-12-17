/** Where File System stands in the admin: `/admin/files` is its root, `/admin/files/personal/docs` a folder in it. */
export const FILES_PATH = '/files';

/** Where Documents stands in the admin; its folders have the same names after it as in File System. */
export const DOCUMENTS_PATH = '/content/documents';

/** A space of the server's (`GET /vfs/spaces`): its key is the first name of an address, its root the folder it means. */
export interface FilesSpace {
    readonly key: string;
    readonly rootPath: string;
}

/** The first name of an address that goes on from the root itself, for a folder there with the name of a space. */
const FROM_ROOT = '~';

const namesOf = (path: string): string[] => path.split('/').filter(name => name !== '');

/**
 * The router commands for a folder, by its whole path: from the space it lies in (`/files/personal/docs`; the space with
 * the longest root wins), else from the root (`/files/content/default`). The person's own folder is `personal`, so the
 * account's id never stands in an address. The router encodes each name. `base` is the page the folder is shown on.
 */
export function filesCommands(path: string, spaces: readonly FilesSpace[], base = FILES_PATH): string[] {
    const names = namesOf(path);
    let inside: { key: string; depth: number } | null = null;
    for (const space of spaces) {
        const root = namesOf(space.rootPath);
        if (root.length > (inside?.depth ?? 0) && root.every((name, i) => names[i] === name)) inside = { key: space.key, depth: root.length };
    }
    if (inside !== null) return [base, inside.key, ...names.slice(inside.depth)];
    const taken = names.length > 0 && (names[0] === FROM_ROOT || spaces.some(space => space.key === names[0]));
    return taken ? [base, FROM_ROOT, ...names] : [base, ...names];
}

/**
 * The whole path an address names, as {@link filesCommands} writes it, from the names after `/files`. A space is read
 * before a folder of the root with its name. Null for a name that is no name (`.`, `..`, or one hiding a separator). The
 * server still decides whether the folder may be read.
 */
export function filesPath(names: readonly string[], spaces: readonly FilesSpace[]): string | null {
    // eslint-disable-next-line no-control-regex
    if (names.some(name => name === '' || name === '.' || name === '..' || /[\\/\u0000-\u001f\u007f]/.test(name))) return null;
    const [first, ...rest] = names;
    if (first === FROM_ROOT) return '/' + rest.join('/');
    const space = spaces.find(s => s.key === first);
    if (space === undefined) return '/' + names.join('/');
    return '/' + [...namesOf(space.rootPath), ...rest].join('/');
}
