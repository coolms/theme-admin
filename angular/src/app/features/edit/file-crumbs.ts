/**
 * The breadcrumb names of an open file's address, `/content/documents/personal/Walk plans/note.docx`: each folder after
 * the space by its name, leading to that folder, and the file by its name. The space's own key is named by nothing, so
 * the breadcrumb leaves it out: Home / Documents / Walk plans / note.docx.
 */
export function fileCrumbs(base: string, names: readonly string[]): { path: string; label: string }[] {
    const prefix = base.split('/').filter(name => name !== '');
    const crumbs: { path: string; label: string }[] = [];
    for (let i = 1; i < names.length; i++) {
        crumbs.push({ path: '/' + [...prefix, ...names.slice(0, i + 1)].join('/'), label: names[i] });
    }
    return crumbs;
}
