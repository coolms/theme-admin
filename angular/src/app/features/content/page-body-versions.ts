import { Injectable } from '@angular/core';

import { TextRunDto } from './page-versions';

/**
 * The version of each language body one page editor read or saved, by path: its saves name it (If-Match), so a body
 * saved elsewhere meanwhile answers 412 and is not overwritten. Provided by the page editor, so each open editor
 * names the version it read itself, never one another editor of the same page read.
 */
@Injectable()
export class PageBodyVersions {
    private readonly versions = new Map<string, string>();

    of(path: string): string | undefined {
        return this.versions.get(path);
    }

    set(path: string, version: string): void {
        this.versions.set(path, version);
    }

    forget(path: string): void {
        this.versions.delete(path);
    }
}

/** Above this many line pairs the texts are shown as one taken out and one put in, not compared line by line. */
const MOST_LINE_PAIRS = 4_000_000;

/**
 * Two texts as runs of lines, the older one's taken out and the newer one's put in, the lines both keep in order
 * between them: what a person compares when a save of theirs found a newer version.
 */
export function lineRuns(older: string, newer: string): TextRunDto[] {
    const a = older.split('\n');
    const b = newer.split('\n');
    if (older === newer) return [{ op: 'equal', text: older }];
    if (a.length * b.length > MOST_LINE_PAIRS) {
        return [{ op: 'delete', text: older }, { op: 'insert', text: newer }];
    }
    // The longest run of lines both keep, by the usual table, read from the end.
    const keep: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1]);
        }
    }
    const runs: TextRunDto[] = [];
    const push = (op: TextRunDto['op'], line: string): void => {
        const last = runs[runs.length - 1];
        if (last !== undefined && last.op === op) runs[runs.length - 1] = { op, text: `${last.text}\n${line}` };
        else runs.push({ op, text: line });
    };
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { push('equal', a[i]); i++; j++; }
        else if (keep[i + 1][j] >= keep[i][j + 1]) { push('delete', a[i]); i++; }
        else { push('insert', b[j]); j++; }
    }
    while (i < a.length) push('delete', a[i++]);
    while (j < b.length) push('insert', b[j++]);
    return runs;
}
