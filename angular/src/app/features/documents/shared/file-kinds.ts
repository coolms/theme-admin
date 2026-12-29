/**
 * The file-kind table the server serves in the theme config (`fileKinds`): one row per kind, the same table every
 * surface reads, so a kind's icon and its badge are declared once. A listed node names its kind by id (`fileKind`),
 * so a row is looked up, never guessed from a name.
 */
export interface FileKindRow {
    readonly id: string;
    readonly label: string;
    /** A semantic icon id (e.g. `file-word`, `file-template`). */
    readonly icon: string;
    /** The kind's badge id (`template`), or null for most kinds. */
    readonly badge: string | null;
    /** The badge's words in English (`Template`), shown beside the name, never the badge alone. */
    readonly badgeLabel: string | null;
}

/** The kinds of the theme config's `fileKinds` table, by id; empty when the answer carries none. */
export function fileKindsOf(manifest: unknown): ReadonlyMap<string, FileKindRow> {
    const table = manifest !== null && typeof manifest === 'object' ? (manifest as Record<string, unknown>)['fileKinds'] : null;
    const kinds = table !== null && typeof table === 'object' ? (table as Record<string, unknown>)['kinds'] : null;
    const rows = new Map<string, FileKindRow>();
    if (!Array.isArray(kinds)) return rows;
    for (const k of kinds) {
        if (k === null || typeof k !== 'object') continue;
        const o = k as Record<string, unknown>;
        if (typeof o['id'] !== 'string' || o['id'] === '') continue;
        const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
        rows.set(o['id'], {
            id: o['id'],
            label: text(o['label']) ?? o['id'],
            icon: text(o['icon']) ?? '',
            badge: text(o['badge']),
            badgeLabel: text(o['badgeLabel']),
        });
    }
    return rows;
}

/**
 * The file-kind table as the server answers it: a property of the theme config itself (`fileKinds`, beside
 * `manifest`), never inside the manifest. Read from the config first; the manifest only as a fallback.
 */
export function fileKindsOfConfig(config: unknown): ReadonlyMap<string, FileKindRow> {
    const fromConfig = fileKindsOf(config);
    if (fromConfig.size > 0) return fromConfig;
    const manifest = config !== null && typeof config === 'object' ? (config as Record<string, unknown>)['manifest'] : null;
    return fileKindsOf(manifest);
}

/** A kind's badge as drawn: the badge id and its words; null when the kind has none, or no words for it. */
export function badgeOf(kinds: ReadonlyMap<string, FileKindRow>, kindId: string | null | undefined): { id: string; label: string } | null {
    const row = kindId ? kinds.get(kindId) : undefined;
    return row?.badge && row.badgeLabel ? { id: row.badge, label: row.badgeLabel } : null;
}

/** The template badge as the catalogue words it, for a template known as one (one under `.templates/`); null without. */
export function templateBadgeOf(kinds: ReadonlyMap<string, FileKindRow>): { id: string; label: string } | null {
    for (const row of kinds.values()) {
        if (row.badge === 'template' && row.badgeLabel) return { id: row.badge, label: row.badgeLabel };
    }
    return null;
}

/** The plain file: an icon id this admin does not know, or none. */
const PLAIN_FILE = 'bi-file-earmark';

/** The server's icon ids, each with the Bootstrap icon that draws it; the ids are names of their own, not Bootstrap's. */
const DRAWN: Readonly<Record<string, string>> = {
    'file':              PLAIN_FILE,
    'file-image':        'bi-file-earmark-image',
    'file-pdf':          'bi-file-earmark-pdf',
    'file-word':         'bi-file-earmark-word',
    'file-spreadsheet':  'bi-file-earmark-spreadsheet',
    'file-presentation': 'bi-file-earmark-slides',
    'file-document':     'bi-file-earmark-richtext',
    'file-sheet':        'bi-file-earmark-ruled',
    'file-template':     'bi-file-earmark-break',
    'file-archive':      'bi-file-earmark-zip',
    'file-text':         'bi-file-earmark-text',
    'file-code':         'bi-file-earmark-code',
    'file-audio':        'bi-file-earmark-music',
    'file-video':        'bi-file-earmark-play',
    'file-email':        'bi-envelope',
    'file-web':          'bi-globe2',
};

/** The Bootstrap icon class that draws one of the server's icon ids; the plain file for none, or one not known here. */
export function drawnIcon(icon: string | null | undefined): string {
    return icon && Object.hasOwn(DRAWN, icon) ? DRAWN[icon] : PLAIN_FILE;
}

/** The Bootstrap icon class that draws a kind, by the icon id its row in the table carries. */
export function kindIconClass(kinds: ReadonlyMap<string, FileKindRow>, kindId: string | null | undefined): string {
    return drawnIcon(kindId ? kinds.get(kindId)?.icon : null);
}
