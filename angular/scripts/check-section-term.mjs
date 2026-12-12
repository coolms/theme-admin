// One term for a section: the words a person sees never call it a "site".
//
// WHAT IT READS: the admin's own text, as check-ui-text reads it (its extractors): the text and the read attributes of
// every template, every string in the code, and the translation catalogues. Specs are left out.
// WHAT IT LEAVES: in code, a string that is one lowercase word or key prefix ('site'); anywhere, a path with no
// whitespace (/web/sites), a name joined by : or . (var:site.mainUrl), a name joined by - or _ in a string with no
// whitespace (site-selector), and the phrases listed in ALLOWED, where "site" is not a section. In prose a hyphen
// compound ("per-site") is the word.
// EXIT: 0 CLEAR; 1 FOUND, each string named with its file and line.

import { dirname, join, relative } from 'node:path';
import { codeStrings, inputDefaults, catalogueStrings, visibleStrings, templates } from './check-ui-text.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

/** Where "site" is not a section: a theme for the public pages, as against the admin's own; a search made on the public pages. */
const ALLOWED = [/\bsite themes?\b/i, /\bon-site search(es)?\b/i];

const SITE = /\bsites?\b/i;

/** "site" joined by `:` or `.` into a name, anywhere: var:site.mainUrl, site.mainUrl (a word character on the other side). */
const JOINED = /[\w$]+[:.]sites?\b|\bsites?[:.][\w$]+/gi;
/** "site" joined by `-` or `_`: a name only in a string with no whitespace (site-selector); in prose ("per-site") a word. */
const HYPHENED = /[\w$]+[-_]sites?\b|\bsites?[-_][\w$]+/gi;

/**
 * A key, an address or an alias, not words: in code, one lowercase word or key prefix ('site', 'site:'); anywhere, a path
 * with no whitespace, or the control-flow alias the template reader leaves (`@if (activeSite(); as site)` reads "as site)").
 */
export function notWords(text, { code = false } = {}) {
    const t = text.trim();
    if (code && /^[a-z][a-z0-9]*:?$/.test(t)) return true;
    if (/^as [a-zA-Z_$][\w$]*\)$/.test(t)) return true;
    return /[\/\\]/.test(t) && !/\s/.test(t);
}

/** Whether a string a person reads calls a section a site: the word itself, outside names and the allowed phrases. */
export function saysSite(text, { code = false } = {}) {
    if (notWords(text, { code })) return false;
    let rest = text.replace(JOINED, ' ');
    if (!/\s/.test(text.trim())) rest = rest.replace(HYPHENED, ' ');
    for (const allowed of ALLOWED) rest = rest.replace(new RegExp(allowed.source, 'gi'), ' ');
    return SITE.test(rest);
}

export function siteFindings(src = SRC, root = ROOT) {
    const out = [];
    for (const [file, tpl, kind] of templates(src)) {
        const at = relative(root, file).split('\\').join('/');
        // A string in the code may be a key; a template's text, an input's default and a catalogue value are words.
        const strings = kind === 'code' ? [...codeStrings(tpl).map((s) => [s, true]), ...inputDefaults(tpl).map((s) => [s, false])]
            : kind === 'catalogue' ? catalogueStrings(tpl).map((s) => [s, false])
                : visibleStrings(tpl).map((s) => [s, false]);
        for (const [s, code] of strings) if (saysSite(s.text, { code })) out.push(`${at}:${s.line ?? '?'}\t${s.text}`);
    }
    return [...new Set(out)].sort();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const found = siteFindings();
    if (found.length === 0) {
        console.log('CLEAR -- no word a person sees calls a section a site');
        process.exit(0);
    }
    console.error(`FOUND -- ${found.length} string(s) call a section a site; say "section":`);
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
}
