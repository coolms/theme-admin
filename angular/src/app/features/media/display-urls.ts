/**
 * Display URLs the server sends beside stored file URLs: `{ "<stored url>": "<url for this viewer>" }`.
 * An entry exists for a file the viewer may read (a signed URL for a private file, the path itself for a
 * public one); a file the viewer may not read, or one that is gone, has no entry. The stored URL is what
 * is saved; a display URL is only ever drawn.
 */
export type DisplayUrlMap = Readonly<Record<string, string>>;

/**
 * The URL to draw for a stored file URL.
 *
 * - map present with an entry: that entry;
 * - no map at all (a server that sends none): the stored URL itself, as before;
 * - map present without an entry: null, so the caller draws its placeholder.
 */
export function displayUrlFor(stored: string | null | undefined, displayUrls: unknown): string | null {
    if (typeof stored !== 'string' || stored === '') return null;
    const map = displayUrlMapOf(displayUrls);
    if (map === null) return stored;
    const display = Object.prototype.hasOwnProperty.call(map, stored) ? map[stored] : undefined;

    return typeof display === 'string' && display !== '' ? display : null;
}

/**
 * A field widget config carrying a display URL map as `displayUrls`, the key the `image` field widget
 * previews through. The config itself when there is no map (a server that sends none), so a widget reads
 * exactly what it read before.
 */
export function withDisplayUrls(config: Record<string, unknown> | null | undefined, displayUrls: unknown): Record<string, unknown> {
    const base = config ?? {};
    if (displayUrls === null || displayUrls === undefined) return base;

    return { ...base, displayUrls };
}

/**
 * A display URL map read off an untyped value (a widget config entry, an API answer), or null when there is
 * none. An empty map can arrive as a JSON list (`[]`); it is a map with no entries, not a missing one.
 */
export function displayUrlMapOf(value: unknown): DisplayUrlMap | null {
    if (value === null || value === undefined || typeof value !== 'object') return null;
    if (Array.isArray(value)) return {};

    return value as DisplayUrlMap;
}
