// Cut from the shell's api/api.service.ts: the DTOs of the VFS (/vfs/*) endpoints, verbatim.

// --- VFS Node DTOs -----------------------------------------------------------

export interface NodeDto {
    '@id':         string;
    id:            string;
    name:          string;
    type:          string;   // 'file' | 'directory' | 'resource' | 'package'
    path:          string;
    mode:          string;   // e.g. '0644'
    modeString:    string;   // e.g. 'rw-r--r--'
    size:          number;
    humanSize:     string;
    mimeType:      string | null;
    extension:     string | null;
    /** The file's kind, an id in the theme config's `fileKinds` table, as the server resolved it. */
    fileKind?:     string | null;
    /** The version of the file's bytes; `v` on its preview addresses. Null for a folder. */
    contentHash?:  string | null;
    uid:           string;
    gid:           string;
    /** The name of its group; the id when the group is gone. */
    gname?:        string;
    /** Whom that group includes, in the server's words, for a person who may change the access; null for anyone else. */
    groupDescription?: string | null;
    createdAt:     string;
    updatedAt:     string;
    /** Display title (real Node column; admin-facing). Distinct from `pageTitle` which is SSR <title> override. */
    title?:        string | null;
    /** Free-text description (real Node column). */
    description?:  string | null;
    /** Module-owned per-node metadata bag (e.g., Content writes `status`, `metaTitle`, `metaDesc`, `ogImage`). */
    extras?:       Record<string, unknown>;
    /**
     * Stored file URL (e.g. an `extras.ogImage`) -> the URL to draw it with for this viewer. No entry for a
     * file the viewer may not read; absent altogether on a server that sends none. Never saved.
     */
    displayUrls?:  Record<string, string> | readonly never[];
    /** What this person may do with it, by the action's declared name (`allowed`, `elevate`, `denied`); absent where the server does not say. */
    capabilities?: Record<string, string> | readonly never[];
    /** Why not, in the server's words, by the same names. */
    capabilityReasons?: Record<string, string> | readonly never[];
    template?: string | null;
    pageTitle?:    string | null;
    /** For resource nodes: { route, routeParams? } */
    pageMeta?:     Record<string, unknown>;
    isRendered?:   boolean;
}

export interface ChmodDto {
    path: string;
    mode: string;  // octal string, e.g. '0644'
}

export interface ChownDto {
    path: string;
    uid:  string;
    gid:  string;
}
