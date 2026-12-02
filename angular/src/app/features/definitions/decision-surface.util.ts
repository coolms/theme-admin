/**
 * Which editor a decision definition opens in: its decision carries a `<decisionTable>` -> the table editor
 * (`dmn-table`); none -> it is a decision requirements diagram (`dmn-drd`), opened in the diagram editor. The body is
 * DMN XML; elements are matched by local name, whatever their namespace prefix. A body that cannot be read opens in the
 * table editor, which says what is wrong with it.
 */
export type DecisionSurface = 'dmn-table' | 'dmn-drd';

export function decisionSurfaceOf(xml: string): DecisionSurface {
    let doc: Document;
    try {
        doc = new DOMParser().parseFromString(xml, 'application/xml');
    } catch {
        return 'dmn-table';
    }
    if (doc.getElementsByTagName('parsererror').length > 0) {
        return 'dmn-table';
    }
    const decision = Array.from(doc.getElementsByTagNameNS('*', 'decision'))[0];
    if (decision === undefined) {
        return 'dmn-table';
    }
    return decision.getElementsByTagNameNS('*', 'decisionTable').length > 0 ? 'dmn-table' : 'dmn-drd';
}
