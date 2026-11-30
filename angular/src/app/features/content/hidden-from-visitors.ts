/**
 * A file a saved body shows that a visitor with no account may not read, from the body save answer
 * (`PUT /vfs/files/content` -> `hiddenFromVisitors`). `reference` is the media id or the URL as written,
 * `name` the file name.
 */
export interface HiddenFromVisitorsFile {
    readonly reference: string;
    readonly name: string;
}

/** The answer's list as an array (absent on a server that sends none, or on a file visitors do not see). */
export function hiddenFromVisitorsOf(answer: unknown): HiddenFromVisitorsFile[] {
    const list = (answer as { hiddenFromVisitors?: unknown } | null | undefined)?.hiddenFromVisitors;
    if (!Array.isArray(list)) return [];

    return list.filter((f): f is HiddenFromVisitorsFile =>
        f !== null && typeof f === 'object' && typeof (f as HiddenFromVisitorsFile).reference === 'string');
}

/**
 * The warning shown after a save whose body shows files visitors may not read, naming them, e.g.
 * "2 files on this page are private, so visitors won't see them: photo.jpg, plan.png." or "1 file on this page is
 * private, so visitors won't see it: photo.jpg.". Null when there are none.
 */
export function hiddenFromVisitorsMessage(files: readonly HiddenFromVisitorsFile[] | null | undefined): string | null {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const f of files ?? []) {
        if (seen.has(f.reference)) continue;
        seen.add(f.reference);
        names.push(typeof f.name === 'string' && f.name !== '' ? f.name : f.reference);
    }
    if (names.length === 0) return null;
    return names.length === 1
        ? `1 file on this page is private, so visitors won't see it: ${names[0]}.`
        : `${names.length} files on this page are private, so visitors won't see them: ${names.join(', ')}.`;
}
