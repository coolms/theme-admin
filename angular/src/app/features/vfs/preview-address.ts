/**
 * The address of a file's inline preview. With the file's content hash it names that version (`v`), so the browser
 * keeps it and a saved file is a new address; without one the server is asked every time.
 */
export function previewAddress(apiBase: string, path: string, contentHash?: string | null): string {
    const at = `${apiBase}/vfs/files/preview?path=${encodeURIComponent(path)}`;
    return contentHash ? `${at}&v=${encodeURIComponent(contentHash)}` : at;
}

/** A rendition address (a PDF preview) naming the version it shows, as `previewAddress` does; null stays null. */
export function withVersion(address: string | null, contentHash?: string | null): string | null {
    if (address === null || !contentHash) return address;
    return `${address}${address.includes('?') ? '&' : '?'}v=${encodeURIComponent(contentHash)}`;
}
