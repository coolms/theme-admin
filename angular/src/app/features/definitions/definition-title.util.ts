import type { DefinitionCatalogDto } from './definitions.types';

/**
 * An editor's title for a definition opened from the list: its kind, then the name a person gave it; the key only
 * when it has no name.
 */
export function definitionTitle(kind: string, row: Pick<DefinitionCatalogDto, 'displayName' | 'definitionKey'>): string {
    const name = row.displayName?.trim() || row.definitionKey?.trim() || '';
    return `${kind}: ${name}`;
}
