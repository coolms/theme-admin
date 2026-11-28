/**
 * A template variable's path as a person reads it: no `@`, words split at dots, dashes, underscores and capitals,
 * the first capitalised. `@invoice` reads "Invoice", `order.customerName` "Order customer name", `recipient`
 * "Recipient".
 */
export function variableLabel(path: string): string {
    const words = path
        .replace(/^@/, '')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .split(/[.\-_\s]+/)
        .filter((w) => w !== '')
        .map((w) => w.toLowerCase());
    const text = words.join(' ');

    return text === '' ? path : text.charAt(0).toUpperCase() + text.slice(1);
}
