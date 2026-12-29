/** The files other people shared: a place of its own in the Drive section, with no folders in it. */
const SHARED = 'shared-with-me';

/** The words of the host's sections, by the segment of the address that names them. */
const SECTIONS: Readonly<Record<string, string>> = { documents: 'Documents', drive: 'Drive' };

/**
 * Where the open file lives, from the folder address the host passed (`returnTo`, under its base, each segment
 * percent-encoded): Home, the section (leading to the space the file is in, where the person's files are), then each
 * folder by its name, leading to that folder. The space's own key is named by nothing, as in the admin's trail.
 * Files somebody shared lie in no folder of the person's: there the trail is Home and that place.
 * Empty when there is no such address, or it names no section this page knows.
 *
 *   /workspace/documents/own/Offers%202027/Signed  ->  Home / Documents / Offers 2027 / Signed
 */
export function editorTrail(returnTo: string | null, base: string): { label: string; href: string }[] {
    if (returnTo === null || !returnTo.startsWith(base)) return [];
    const segments = returnTo.slice(base.length).split(/[?#]/, 1)[0]!.split('/').filter(s => s !== '');
    const section = SECTIONS[segments[0] ?? ''];
    if (section === undefined || segments.length < 2) return [];

    const at = (count: number): string => base + segments.slice(0, count).join('/');
    if (segments[1] === SHARED) return [{ label: 'Home', href: base }, { label: 'Shared with me', href: at(2) }];
    const trail = [{ label: 'Home', href: base }, { label: section, href: at(2) }];
    for (let i = 2; i < segments.length; i++) {
        let label: string;
        try {
            label = decodeURIComponent(segments[i]!);
        } catch {
            label = segments[i]!;
        }
        trail.push({ label, href: at(i + 1) });
    }

    return trail;
}
