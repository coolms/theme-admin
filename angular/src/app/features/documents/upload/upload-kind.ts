/**
 * How the files of one upload are kept, as template or as document (Dmitry, 2026-12-11). The server inspects each file
 * first and stores nothing: whether it holds template tags, the errors in them with their places, and whether this
 * person may keep it as a template in this folder (the authoring right and write on the folder). One question covers
 * the whole batch; a person without the right is never asked, and their files are kept as documents.
 */

/** Where in the file a tag error stands, as the server names it. */
export interface TagErrorPlace {
    readonly part?: string;
    readonly line?: number;
    readonly column?: number;
    readonly cell?: string;
}

export interface TagError {
    readonly message: string;
    readonly place?: TagErrorPlace | null;
}

/** One file as the server found it, before anything was stored. */
export interface InspectedFile {
    readonly name: string;
    readonly kind: string;
    readonly tags: number;
    readonly suggested: 'template' | 'document';
    readonly errors: readonly TagError[];
    readonly asTemplate: {
        readonly allowed: boolean;
        readonly reason?: string | null;
        /** The name the template is stored under: the Office template name (Offer.dotx). */
        readonly storedName: string;
        /** What keeping it as a template would drop; empty for the Office pairs. */
        readonly losses?: readonly { readonly what: string; readonly count: number; readonly reason?: string }[];
    };
}

/** The one answer to the batch's question. */
export type UploadChoice = 'suggested' | 'documents' | 'templates';

/** Each file's way of being kept, by its name, for a choice; a template only where the person may keep one. */
export function keptAs(files: readonly InspectedFile[], choice: UploadChoice): Record<string, 'template' | 'document'> {
    const out: Record<string, 'template' | 'document'> = {};
    for (const f of files) {
        const wanted = choice === 'documents' ? 'document' : choice === 'templates' ? 'template' : f.suggested;
        out[f.name] = wanted === 'template' && f.asTemplate.allowed ? 'template' : 'document';
    }
    return out;
}

/** Whether to ask at all: only when the person may keep at least one of the files as a template. */
export function asksTheQuestion(files: readonly InspectedFile[]): boolean {
    return files.some(f => f.asTemplate.allowed);
}

/** Whether "all as templates" can be offered: every file may be kept as one. */
export function allMayBeTemplates(files: readonly InspectedFile[]): boolean {
    return files.length > 0 && files.every(f => f.asTemplate.allowed);
}

/** A tag error's place in words: "part word/document.xml, line 12, column 4", "cell B7", or nothing known. */
export function placeInWords(place: TagErrorPlace | null | undefined): string {
    if (!place) return '';
    const bits = [
        place.cell ? `cell ${place.cell}` : null,
        place.part ? `in ${place.part}` : null,
        typeof place.line === 'number' ? `line ${place.line}` : null,
        typeof place.column === 'number' ? `column ${place.column}` : null,
    ].filter((b): b is string => b !== null);
    return bits.join(', ');
}

/** The server's answer, whatever its envelope: a list, `files`, or a Hydra `member`; anything else is no answer. */
export function inspectedFrom(body: unknown): InspectedFile[] | null {
    const list = Array.isArray(body) ? body
        : Array.isArray((body as { files?: unknown } | null)?.files) ? (body as { files: unknown[] }).files
        : Array.isArray((body as { member?: unknown } | null)?.member) ? (body as { member: unknown[] }).member
        : null;
    if (list === null) return null;
    return list.filter((x): x is InspectedFile => {
        const f = x as Partial<InspectedFile> | null;
        return !!f && typeof f.name === 'string' && (f.suggested === 'template' || f.suggested === 'document')
            && !!f.asTemplate && typeof f.asTemplate.allowed === 'boolean';
    }).map(f => ({ ...f, errors: Array.isArray(f.errors) ? f.errors : [], tags: typeof f.tags === 'number' ? f.tags : 0 }));
}
