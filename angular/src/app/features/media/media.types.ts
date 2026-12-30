import { ExplorerViewMode } from '@coolms/ui-angular';

export type MediaStatus = 'pending' | 'ready' | 'failed';
export type MediaMimeCategory = 'image' | 'video' | 'audio' | 'document' | 'other';
/**
 * Media's rendering is now the SHARED explorer vocabulary.
 *
 * Was `'large' | 'medium' | 'small' | 'list'`. Only the last name changed --
 * that mode is a wide row with a thumbnail, a name and a detail line, which is
 * `content` everywhere else; `list` was Media's word for it while Pages used
 * the same word for the table. Stored preferences carrying the old value are
 * migrated on read in `MediaPageStateService`.
 */
export type MediaViewMode = ExplorerViewMode;

export interface MediaThumbnailVariant {
    vfsNodeId: string;
    format:    string;
    width:     number;
    height:    number;
    url?:      string;
    error?:    string;
}

/** Never-expiring URLs of an asset's variants, for saving into content. */
export interface MediaStableUrls {
    original:  string | null;
    thumbnail: string | null;
    presets?:  Record<string, string>;
}

export interface MediaAssetDto {
    id:               string;
    mimeType:         string;
    /** The file kind the server's catalogue names for it (its icon is the catalogue's); absent on an older server. */
    fileKind?:        string | null;
    fileSize:         number;
    colorspace:       string;
    status:           MediaStatus;
    originalFilename: string;
    /** Materialized VFS path of the original ('/media/...' or '/home/{user}/media/...').
     *  Populated by MediaAssetProvider; null when VFS lookup failed (e.g., fresh
     *  upload response). Used by the picker for `bindValue: 'path'` mode. */
    path?:            string | null;
    dimensions:       { width: number; height: number; exif?: unknown[] } | null;
    focalPoint:       [number, number];
    /** Display name / alt text resolved for the requested locale (Node.title column
     *  + `extras.i18n.title` overrides). Editable; distinct from originalFilename.
     *  In the merged media model the title IS the image's alt text. */
    title:            string | null;
    /** Description / caption resolved for the requested locale (same model as title). */
    description:      string | null;
    /** Alt text -- a READ-ONLY derived alias of {@link title} (kept so renderers /
     *  picker pre-fill that read `alt` keep working). Write via `title`. */
    alt:              string | null;
    /** Caption -- a READ-ONLY derived alias of {@link description}. Write via `description`. */
    caption:          string | null;
    taxonomy:         string[];
    tags:             string[];
    variants:         Record<string, MediaThumbnailVariant>;
    thumbnailUrl:      string | null;
    originalUrl:       string | null;
    /** Resolved per-preset URLs (small/medium/large/print etc) populated from the
     *  asset's variants. Only presets whose variant has been generated appear. */
    presetUrls?:       Record<string, string>;
    /** Never-expiring references to the same variants: the strings saved content
     *  stores. The display fields above may be signed URLs that stop working
     *  after a while; these never do. Null or left out exactly where the display
     *  URL is. Absent on servers that predate it. */
    stableUrls?:       MediaStableUrls | null;
    permissionPreset:  string | null;
    createdAt:         string;
    updatedAt:         string;
    /** Human-readable owner of the asset (the uploader's identifier). Since uploads
     *  are creator-owned, this is the uploading user, not the media_library system
     *  user. Falls back to a short uid when the owner can't be resolved. */
    owner?:            string | null;
    /** Whom the group of its file includes, in the server's words, for a person who may change the access; null for
     *  anyone else, absent on an older server. */
    groupDescription?: string | null;
}

export interface MediaListResponse {
    member:     MediaAssetDto[];
    totalItems: number;
    page:       number;
    limit:      number;
}

export interface MediaPermissionsRequest {
    preset?:   string;                 // named preset (e.g. 'public', 'members', 'private')
    mode?:     number;                 // octal mode
    groups?:   string[];               // group names to set as file group
    variants?: string[];               // which variants to apply to
    custom?:   Record<string, number>; // per-variant custom modes
}

export interface UploadProgress {
    file:     File;
    progress: number;
    status:   'uploading' | 'done' | 'error';
    assetId?: string;
    error?:   string;
}

/** A VFS node's localized title/description, resolved for one locale. */
export interface NodeMetaDto {
    title:       string | null;
    description: string | null;
    /** Whether the current user may write this node (drives the panel's Save gate). */
    canWrite:    boolean;
}

/** Raw NodeResource fields the collection panel reads (subset of the wire shape). */
export interface NodeMetaWire {
    title?:       string | null;
    description?: string | null;
    permissions?: { write?: boolean };
}

// -- Collection tree node (used by sidebar, grid, context menus) ---------------
export interface CollectionNode {
    path:     string;
    name:     string;
    depth:    number;
    children: CollectionNode[];
}


/**
 * Where the image editor reads a media asset's own bytes WITH their version (the response's ETag): the
 * authenticated preview of its file. The replace then names that version -- one read for pixels and version, never
 * the public URL (which names none). Undefined without a path: the editor then shows the public URL and keeps Save off.
 */
export function mediaAssetSourceUrl(apiBase: string, path: string | null | undefined): string | undefined {
    return path ? `${apiBase}/vfs/files/preview?path=${encodeURIComponent(path)}` : undefined;
}

/**
 * The URL to SAVE for an asset's original (falling back to its thumbnail): the
 * stable reference when the server sends one, else the display URL (an older
 * server, whose display URLs never expire). Never a signed display URL.
 */
export function mediaStoredOriginalUrl(asset: MediaAssetDto): string | null {
    if (asset.stableUrls) {
        return asset.stableUrls.original ?? asset.stableUrls.thumbnail ?? null;
    }
    return asset.originalUrl ?? asset.thumbnailUrl ?? null;
}

/** The URL to SAVE for an asset's thumbnail (falling back to its original); see {@link mediaStoredOriginalUrl}. */
export function mediaStoredThumbnailUrl(asset: MediaAssetDto): string | null {
    if (asset.stableUrls) {
        return asset.stableUrls.thumbnail ?? asset.stableUrls.original ?? null;
    }
    return asset.thumbnailUrl ?? asset.originalUrl ?? null;
}
