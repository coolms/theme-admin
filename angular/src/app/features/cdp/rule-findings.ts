import { HttpErrorResponse } from '@angular/common/http';

/** One thing the server found wrong in a rule: the name it is about, where it starts, and a sentence. */
export interface RuleFinding {
    readonly name: string;
    /** 0-based, in BYTES of the rule as UTF-8; null when the server cannot say where. */
    readonly position: number | null;
    readonly message: string;
}

/** A finding's place in the rule as the browser counts it, for a text field's selection. */
export interface RulePlace {
    readonly start: number;
    readonly end: number;
}

const REFUSED = '/errors/analytics/segment-rule-refused';

/** The findings of an answer, whatever its shape: an entry without a sentence is left out. */
export function findingsOf(raw: unknown): readonly RuleFinding[] {
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((x: unknown) => {
        const f = (x ?? {}) as { name?: unknown; position?: unknown; message?: unknown };
        if (typeof f.message !== 'string' || f.message === '') return [];
        const position = typeof f.position === 'number' && Number.isInteger(f.position) && f.position >= 0 ? f.position : null;
        return [{ name: typeof f.name === 'string' ? f.name : '', position, message: f.message }];
    });
}

/** The findings of a refused save; empty for every other failure. */
export function findingsOfRefusal(e: unknown): readonly RuleFinding[] {
    if (!(e instanceof HttpErrorResponse)) return [];
    const body = e.error as { type?: unknown; findings?: unknown } | null;
    return body !== null && typeof body === 'object' && body.type === REFUSED ? findingsOf(body.findings) : [];
}

/**
 * Where a finding stands in the rule. The server counts bytes and a text field counts UTF-16 units, so the two differ after the
 * first letter outside ASCII. A quoted value is marked with its quotes; without a name, the one character at the place.
 */
export function placeOf(rule: string, finding: RuleFinding): RulePlace | null {
    if (finding.position === null) return null;
    const start = indexOfByte(rule, finding.position);
    if (start >= rule.length) return { start: rule.length, end: rule.length };
    const quoted = rule[start] === "'" || rule[start] === '"';
    const name = quoted && finding.name !== '' ? rule[start] + finding.name + rule[start] : finding.name;
    const length = name !== '' && rule.startsWith(name, start) ? name.length : (String.fromCodePoint(rule.codePointAt(start) ?? 32)).length;
    return { start, end: start + length };
}

/** The UTF-16 index of the character that holds the given byte; the rule's length when the byte is past its end. */
function indexOfByte(text: string, byte: number): number {
    let bytes = 0;
    let index = 0;
    for (const c of text) {
        const code = c.codePointAt(0) ?? 0;
        bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        if (bytes > byte) return index;
        index += c.length;
    }
    return text.length;
}
