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

/** The Bootstrap icon class for a kind's semantic icon id; the plain file icon when the kind names none. */
export function kindIconClass(kinds: ReadonlyMap<string, FileKindRow>, kindId: string | null | undefined): string {
    const icon = kindId ? kinds.get(kindId)?.icon ?? '' : '';
    return /^[a-z0-9-]+$/.test(icon) ? `bi-${icon}` : 'bi-file-earmark';
}
