// One term for a section: the words a person sees never call it a "site".
//
// WHAT IT READS: the admin's own text, as check-ui-text reads it (its extractors): the text and the read attributes of
// every template, every string in the code, and the translation catalogues. Specs are left out.
// WHAT IT LEAVES: a string that is one lowercase word or key prefix, or holds a path or an identifier (a key such as 'site', an
// address such as /web/sites, a name such as site-selector), and the phrases listed in ALLOWED, where "site" is
// not a section.
// EXIT: 0 CLEAR; 1 FOUND, each string named with its file and line.

import { dirname, join, relative } from 'node:path';
import { codeStrings, inputDefaults, catalogueStrings, visibleStrings, templates } from './check-ui-text.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

/** Where "site" is not a section: a theme for the public pages, as against the admin's own. */
const ALLOWED = [/\bsite themes?\b/i];

const SITE = /\bsites?\b/i;

/** "site" joined into a name: site-selector, var:site.mainUrl, page_site; a word character on the other side. */
const NAMED = /[\w$]+[-_.]sites?\b|\bsites?[-_.][\w$]+/gi;

/** A key, an address or an alias, not words: one lowercase word or key prefix, a path, or a control-flow alias. */
export function notWords(text) {
    const t = text.trim();
    if (/^[a-z][a-z0-9]*:?$/.test(t)) return true;
    // The template reader leaves an alias in: `@if (activeSite(); as site) {` reads "as site)".
    if (/^as [a-zA-Z_$][\w$]*\)$/.test(t)) return true;
    return /[\/\\]/.test(t) && !/\s/.test(t);
}

/** Whether a string a person reads calls a section a site: the word itself, outside names and the allowed phrases. */
export function saysSite(text) {
    if (notWords(text)) return false;
    let rest = text.replace(NAMED, ' ');
    for (const allowed of ALLOWED) rest = rest.replace(new RegExp(allowed.source, 'gi'), ' ');
    return SITE.test(rest);
}

export function siteFindings(src = SRC, root = ROOT) {
    const out = [];
    for (const [file, tpl, kind] of templates(src)) {
        const at = relative(root, file).split('\\').join('/');
        const strings = kind === 'code' ? [...codeStrings(tpl), ...inputDefaults(tpl)]
            : kind === 'catalogue' ? catalogueStrings(tpl)
                : visibleStrings(tpl);
        for (const s of strings) if (saysSite(s.text)) out.push(`${at}:${s.line ?? '?'}\t${s.text}`);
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
