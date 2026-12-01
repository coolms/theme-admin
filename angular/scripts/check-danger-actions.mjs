/**
 * Every action that deletes a stored object is declared danger, in the action bar and the context menu alike.
 *
 * The rule (2026-12-01): danger marks an action that deletes a stored object -- a file, a record, a definition, an
 * account: what no editor's own undo brings back. It is drawn in the danger style wherever it appears, from its one
 * declaration: `danger: true` beside its id. Editing commands inside an editor (delete a row, a column, a table, a
 * paragraph) are content edits the editor undoes; they stay normal.
 *
 * Read here: the actions the admin and the kits declare in code. An action is an object literal drawn as a button or a
 * menu item -- an `id` or `action` and an `icon` -- that is not an editor command (an editor command names the
 * `command` it runs on the content). It deletes a stored object when its operation, the `id` or `action` it runs, says
 * delete, remove, purge, erase, destroy or wipe; the words on its button do not decide. The actions declared in the
 * server's navigation trees are checked by the backend's own test, on the same rule.
 *
 * Scanned: the admin's src/app and the sibling packages' src/ (not specs).
 *
 * Run: npm run lint:danger
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ADMIN = join(HERE, '..');
const PACKAGES = join(HERE, '..', '..', '..');
const ROOTS = [
    join(ADMIN, 'src', 'app'),
    ...['ui-angular', 'core-angular', 'editor-angular', 'dtmpl-angular', 'sheet-editor-angular', 'image-editor-angular', 'document-viewer-angular']
        .map((p) => join(PACKAGES, p, 'src')),
];

/**
 * The words that delete, as a verb or its act: delete, deleted, deleting; remove, removed, removing, removal; purge,
 * erase, destroy, wipe and their forms. A noun naming a list of them ("deletions", the Deletions page's tab) runs no
 * delete.
 */
const DELETING_WORD = /^(delet(e|ed|es|ing)|remov(e|ed|es|ing|al)|purg(e|ed|es|ing)|eras(e|ed|es|ing)|destroy(ed|s|ing)?|wip(e|ed|es|ing))$/;
/** A first word that brings a deleted object back, or shows one: undelete, restore-deleted, show-removed. */
const UNDOES_OR_SHOWS = new Set(['un', 'undelete', 'unremove', 'restore', 'recover', 'undo', 'show', 'view', 'list']);

/** An operation's words: split at `-`, `_`, spaces and camelCase, lower case ("deleteViewer" -> delete, viewer). */
export function wordsOf(operation) {
    return operation.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.toLowerCase());
}

/**
 * Whether an operation, by its name, deletes a stored object: one of its words starts as a deleting word does, and its
 * first word does not bring a deleted object back or show one.
 */
export function deletes(operation) {
    const words = wordsOf(operation);
    return words.some((w) => DELETING_WORD.test(w)) && !UNDOES_OR_SHOWS.has(words[0] ?? '');
}
const OPERATION = /\b(id|action)\s*:\s*(['"`])([^'"`]*)\2/g;

/** The object literal around position `at`: from the nearest unclosed `{` before it to its matching `}`. */
function enclosingObject(source, at) {
    let i = at;
    let depth = 0;
    while (i > 0) {
        i -= 1;
        if (source[i] === '}') depth += 1;
        else if (source[i] === '{') {
            if (depth === 0) break;
            depth -= 1;
        }
    }
    let j = at;
    depth = 0;
    while (j < source.length) {
        if (source[j] === '{') depth += 1;
        else if (source[j] === '}') {
            if (depth === 0) break;
            depth -= 1;
        }
        j += 1;
    }
    return source.slice(i, j + 1);
}

/** The actions in one source that delete a stored object: [{ line, operation, danger }]. */
export function deletingActions(source) {
    const out = [];
    const seen = new Set();
    for (const m of source.matchAll(OPERATION)) {
        if (!deletes(m[3])) continue;
        const obj = enclosingObject(source, m.index);
        if (seen.has(obj)) continue;
        seen.add(obj);
        if (!/\bicon\s*:/.test(obj)) continue;
        if (/\bcommand\s*:/.test(obj)) continue;
        out.push({ line: source.slice(0, m.index).split('\n').length, operation: m[3], danger: /\bdanger\s*:\s*true\b/.test(obj) });
    }
    return out;
}

/** The actions in one source that delete a stored object without `danger: true`: [{ line, operation }]. */
export function missingDanger(source) {
    return deletingActions(source).filter((a) => !a.danger).map(({ line, operation }) => ({ line, operation }));
}

function sources(dir) {
    if (!existsSync(dir)) return [];
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (name !== 'node_modules') out.push(...sources(p));
        } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
            out.push(p);
        }
    }
    return out;
}

function main() {
    const problems = [];
    let scanned = 0;
    let read = 0;
    for (const root of ROOTS) {
        for (const file of sources(root)) {
            scanned += 1;
            const source = readFileSync(file, 'utf8');
            read += deletingActions(source).length;
            for (const { line, operation } of missingDanger(source)) {
                problems.push(`${relative(PACKAGES, file)}:${line}: "${operation}" deletes a stored object but is not declared danger (danger: true)`);
            }
        }
    }
    if (problems.length > 0) {
        console.error(`FOUND: ${problems.length} action(s) in ${scanned} source(s):`);
        for (const p of problems) console.error('  ' + p);
        process.exit(1);
    }
    // The admin draws most of its actions from the server's navigation trees, which the backend's test reads; a count
    // of 0 here says none is declared in code today.
    console.log(`CLEAR: ${read} action(s) declared in code delete a stored object, every one declared danger (${scanned} source(s) read)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
