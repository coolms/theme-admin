#!/usr/bin/env node
// The words a person sees use no dash as a separator.
//
// WHY. The Generate document wizard said "Upload CSV -- Coming soon." and "This template has no user references -- only
// Single mode is available." UI text joins its parts with two short sentences, a comma or a colon; an en dash only
// stands between two values (1–5, Mon–Fri).
//
// WHAT IT READS: the text a person sees, wherever it is written.
//   * Every component template (a `template:` literal, or an .html file): the text between tags, HTML entities decoded
//     (`&mdash;` is an em dash), the static attributes a person reads (title, placeholder, alt, aria-label, and any
//     input named like a label, a title, a text, a hint, a help or a description), the quoted strings inside an
//     interpolation {{ ... }} or inside such an attribute bound ([placeholder]="'Any ' + label"). A value shown beside
//     a dash is a word: "&mdash; {{ name }}" reads "— X". Angular blocks, HTML comments and <style> are left out.
//   * Every string in the code: each quoted string and each template literal's fixed parts, so a title
//     built as `Edit User — ${name}` or as 'Edit User — ' + name is read as "Edit User — X". Comments, regex
//     literals and `styles` are left out; in code only a spaced "--" is a dash (--cms-space-4 names a property).
//   * Translation catalogues (JSON under i18n/, locale(s)/, translations/, or messages*.json): every value.
//   * The packages the admin draws, given with --also (in CI: every Angular sibling and the designer).
// Server-declared text (YAML, PHP) is the backend's own check.
//
// A string that is only a dash (an empty cell's mark) separates nothing, and passes.
//
// WHAT FAILS (FOUND), in a string not on the grandfather list: an em dash; "--"; a spaced hyphen (" - "); an en dash
// anywhere but between two values with no spaces.
//
// THE GRANDFATHER LISTS: scripts/check-ui-text.baseline.json, the strings of the admin's templates, and
// scripts/check-ui-text.everywhere.baseline.json, those in code, entities, catalogues and the packages; fixed as
// they are touched. They may only shrink: an entry whose string no longer breaks the rule is FOUND as stale
// (remove it), and with --base <git ref> an entry the base's list does not hold is FOUND as added.
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no template read, a folder given that is missing, or the base's list
// unreadable).
//
// Run:  node scripts/check-ui-text.mjs [--base origin/develop] [--write-baseline] [--root <an angular/ folder>] [--also <package>]...
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SRC = join(ROOT, 'src');
/** A start tag, its quoted attribute values allowed to hold < and >. */
const TAG = /<[a-zA-Z](?:[^<>"'`]|"[^"]*"|'[^']*')*>/g;
const READ_ATTRS = /^(title|label|placeholder|alt|aria-label|[a-z][a-zA-Z]*(Label|Title|Text|Hint|Help|Description|Placeholder))$/;
/** A bound attribute a person reads: [title], [attr.aria-label], [placeholder] ... */
const BOUND_READ_ATTR = /^\[(?:attr\.)?([a-zA-Z][\w-]*)\]$/;
/** The quoted strings in an expression, each with letters in it. */
function literals(expr) {
    const out = [];
    for (const m of expr.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) {
        const v = (m[1] ?? m[2]).trim();
        if (/[A-Za-z]/.test(v) || /^[—–-]+$/.test(v) === false && /[—–]|--/.test(v)) out.push(v);
    }
    return out;
}
/**
 * An expression that joins strings with `+` read as the sentence it shows, each value an X: `data.slug + ' — ' +
 * data.path` reads "X — X". Null when it joins no quoted string.
 */
export function composed(expr) {
    if (!/\+/.test(expr) || !/'[^']*'|"[^"]*"/.test(expr)) return null;
    // Top-level `+` only: parts inside brackets stay whole.
    const parts = [];
    let depth = 0;
    let cur = '';
    let quote = null;
    for (const ch of expr) {
        if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
        if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
        if ('([{'.includes(ch)) depth += 1;
        if (')]}'.includes(ch)) depth -= 1;
        if (ch === '+' && depth === 0) { parts.push(cur); cur = ''; continue; }
        cur += ch;
    }
    parts.push(cur);
    if (parts.length < 2) return null;
    const text = parts.map((p) => {
        const m = p.trim().match(/^'((?:[^'\\]|\\.)*)'$|^"((?:[^"\\]|\\.)*)"$/);
        return m ? (m[1] ?? m[2]) : 'X';
    }).join('').replace(/\s+/g, ' ').trim();
    return /[—–]|\s-\s|--/.test(text) ? text : null;
}

/** A theme's or a package's words shown in the UI: theme.yaml's label and description, a manifest's description. */
export function descriptionStrings(file, text) {
    const out = [];
    if (/theme\.ya?ml$/.test(file)) {
        for (const m of text.matchAll(/^(label|description|title):\s*(.+)$/gm)) {
            const v = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
            if (/[A-Za-z]/.test(v)) out.push({ text: v, line: text.slice(0, m.index).split('\n').length });
        }
    } else if (/(composer|package)\.json$/.test(file)) {
        try {
            const d = JSON.parse(text).description;
            if (typeof d === 'string' && /[A-Za-z]/.test(d)) out.push({ text: d.trim(), line: 'description' });
        } catch { /* not JSON: nothing shown */ }
    }
    return out;
}

/** The defaults of the inputs a person reads, in a component's code: placeholder = input<string>('Select'). */
export function inputDefaults(code) {
    const out = [];
    for (const m of code.matchAll(/\b([a-zA-Z_]\w*)\s*=\s*input(?:<[^>()]*>)?\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
        if (!READ_ATTRS.test(m[1])) continue;
        const v = (m[2] ?? m[3]).trim();
        if (v !== '') out.push({ text: v, line: code.slice(0, m.index).split('\n').length });
    }
    return out;
}

/** What breaks the rule in one string: the reasons, empty when none. */
export function breaks(said) {
    const out = [];
    const text = decodeEscapes(said);
    if (/^\s*[—–-]\s*$/.test(text)) return out;
    if (text.includes('—')) out.push('an em dash');
    // A "--" glued to a word on both sides, or opening a name (xn--, --cms-space-4, cms-badge--success), names a
    // thing; spaced on either side ("soon --.", "a -- b"), it is a dash.
    if (/(^|\s)--(?![A-Za-z0-9])|--(\s|$)/.test(text)) out.push('"--"');
    if (/\s-\s|^-\s|\s-$/.test(text)) out.push('a spaced hyphen');
    for (let i = text.indexOf('–'); i !== -1; i = text.indexOf('–', i + 1)) {
        if (!(i > 0 && /\S/.test(text[i - 1]) && i + 1 < text.length && /\S/.test(text[i + 1]))) {
            out.push('an en dash not between two values');
            break;
        }
    }
    return out;
}

/** A dash written as a code escape is the dash a person sees (`' \u2014 needs'` in a title is an em dash). An
 * escaped backslash before it (`\\u2014`) shows a backslash and the letters, so it is not read as one. */
export function decodeEscapes(text) {
    return text
        .replace(/(?<!\\)\\u(?:2014|\{2014\})/g, '—')
        .replace(/(?<!\\)\\u(?:2013|\{2013\})/g, '–');
}

/** A dash written as an HTML entity is the dash a person sees (`&mdash;` in a dialog title is an em dash). */
export function decodeEntities(text) {
    return text
        .replace(/&mdash;|&#8212;|&#x2014;/gi, '—')
        .replace(/&ndash;|&#8211;|&#x2013;/gi, '–')
        .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
        .replace(/&amp;/g, '&');
}

/**
 * Every string in a source file's code, comments and style blocks left out: each quoted string and each template
 * literal's fixed parts (a title built as `Edit User — ${name}`, or as 'Edit User — ' + name), with its line. A string
 * with no letters in it says nothing. Component templates are read as templates, not here.
 */
export function codeStrings(code) {
    const blank = (s) => s.replace(/[^\n]/g, ' ');
    let t = code;
    // Templates and styles are read elsewhere or not at all.
    t = t.replace(/\btemplate:\s*`(?:[^`\\]|\\[\s\S])*`/g, blank);
    t = t.replace(/\bstyles:\s*\[(?:[^\]`]|`(?:[^`\\]|\\[\s\S])*`)*\]/g, blank);
    t = t.replace(/\bstyles:\s*`(?:[^`\\]|\\[\s\S])*`/g, blank);
    const out = [];
    const lineAt = (i) => t.slice(0, i).split('\n').length;
    // One pass over the code: comments skipped, strings read, a regex literal never mistaken for one.
    let i = 0;
    while (i < t.length) {
        const c = t[i];
        if (c === '/' && t[i + 1] === '/') { const e = t.indexOf('\n', i); i = e === -1 ? t.length : e; continue; }
        if (c === '/' && t[i + 1] === '*') { const e = t.indexOf('*/', i + 2); i = e === -1 ? t.length : e + 2; continue; }
        // A regex literal (after an operator, a bracket, a comma or a keyword): skipped whole, its quotes not strings.
        if (c === '/') {
            const before = t.slice(0, i).trimEnd();
            if (before === '' || /[(,=:[!&|?{};+\-*%<>~^]$/.test(before) || /\b(return|typeof|case|in|of|void|delete)$/.test(before)) {
                let j = i + 1;
                let inClass = false;
                while (j < t.length && t[j] !== '\n') {
                    if (t[j] === '\\') { j += 2; continue; }
                    if (t[j] === '[') inClass = true;
                    else if (t[j] === ']') inClass = false;
                    else if (t[j] === '/' && !inClass) break;
                    j += 1;
                }
                i = j + 1;
                continue;
            }
        }
        if (c === "'" || c === '"') {
            let j = i + 1;
            while (j < t.length && t[j] !== c && t[j] !== '\n') j += t[j] === '\\' ? 2 : 1;
            const s = t.slice(i + 1, j);
            if (/[A-Za-z]/.test(s)) out.push({ text: s.trim(), line: lineAt(i) });
            i = j + 1;
            continue;
        }
        if (c === '`') {
            let j = i + 1;
            let part = '';
            const start = i;
            while (j < t.length && t[j] !== '`') {
                if (t[j] === '\\') { part += t.slice(j, j + 2); j += 2; continue; }
                if (t[j] === '$' && t[j + 1] === '{') {
                    // The value put in reads as a word in the sentence: `Edit User — ${name}` says "Edit User — X".
                    let depth = 1;
                    j += 2;
                    while (j < t.length && depth > 0) { if (t[j] === '{') depth += 1; else if (t[j] === '}') depth -= 1; j += 1; }
                    part += 'X';
                    continue;
                }
                part += t[j];
                j += 1;
            }
            const s = part.replace(/\s+/g, ' ').trim();
            if (/[A-Za-z]{2,}/.test(s.replace(/X/g, ''))) out.push({ text: s, line: lineAt(start) });
            i = j + 1;
            continue;
        }
        i += 1;
    }
    return out;
}

/** In code a "--" is a dash only between words (spaced); `'--cms-space-4'` and `'--force'` name things. */
export function codeBreaks(said) {
    const out = [];
    const text = decodeEscapes(said);
    if (/^\s*[—–-]\s*$/.test(text)) return out;
    // Markup whose words are only a dash (`<li>&ndash;</li>`) is an empty mark too.
    if (/^\s*[—–-]\s*$/.test(decodeEntities(text).replace(/<[^>]*>/g, ''))) return out;
    if (text.includes('—')) out.push('an em dash');
    if (/(^|\s)--(\s|$)/.test(text)) out.push('"--"');
    if (/\s-\s/.test(text)) out.push('a spaced hyphen');
    if (/\s–\s|^–\s|\s–$/.test(text)) out.push('an en dash not between two values');
    return out;
}

/** The values of a translation catalogue (a JSON object of words, nested or flat), with their keys. */
export function catalogueStrings(json) {
    const out = [];
    const walk = (v, key) => {
        if (typeof v === 'string') { if (/[A-Za-z]/.test(v)) out.push({ text: v.trim(), line: key }); return; }
        if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k);
    };
    walk(JSON.parse(json), '');
    return out;
}

/** The strings a person sees in one template, each with its line in the template. */
export function visibleStrings(template) {
    let t = decodeEntities(template);
    const blank = (s) => s.replace(/[^\n]/g, ' ');
    t = t.replace(/<!--[\s\S]*?-->/g, blank);
    t = t.replace(/<style[\s\S]*?<\/style>/gi, blank);
    const out = [];
    const lineAt = (i) => t.slice(0, i).split('\n').length;
    // The quoted strings inside each interpolation, then the interpolations left out.
    for (const m of t.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
        for (const v of literals(m[1])) out.push({ text: v, line: lineAt(m.index) });
        const c = composed(m[1]);
        if (c !== null) out.push({ text: c, line: lineAt(m.index) });
    }
    // The same text with each interpolation as a word (X), the same length: where the text alone leaves a lone dash,
    // `&mdash; {{ name }}` reads "— X", a dash between two parts, not an empty cell's mark.
    const tX = t.replace(/\{\{[\s\S]*?\}\}/g, (m) => 'X' + blank(m.slice(1)));
    t = t.replace(/\{\{[\s\S]*?\}\}/g, blank);
    // Static attributes a person reads, inside each tag.
    for (const tag of t.matchAll(TAG)) {
        for (const a of tag[0].matchAll(/\s([a-zA-Z][\w.-]*)=(?:"([^"]*)"|'([^']*)')/g)) {
            const value = (a[2] ?? a[3]).trim();
            if (READ_ATTRS.test(a[1]) && value !== '') out.push({ text: value, line: lineAt(tag.index) });
        }
        for (const a of tag[0].matchAll(/\s(\[[a-zA-Z][\w.-]*\])="([^"]*)"/g)) {
            const name = a[1].match(BOUND_READ_ATTR);
            if (name && READ_ATTRS.test(name[1])) {
                for (const v of literals(a[2])) out.push({ text: v, line: lineAt(tag.index) });
                const c = composed(a[2]);
                if (c !== null) out.push({ text: c, line: lineAt(tag.index) });
            }
        }
    }
    // The text between tags, Angular blocks taken out.
    const textOf = (x) => x.replace(TAG, blank).replace(/<\/[a-zA-Z][^<>]*>/g, blank)
        .replace(/@(if|else if|else|for|switch|case|default|empty|defer|placeholder|loading|error|let)\b[^{\n;]*[{;]?/g, blank)
        .replace(/[{}]/g, ' ');
    const textOnly = textOf(t);
    const textOnlyX = textOf(tX);
    for (const m of textOnly.matchAll(/[^\n]+/g)) {
        const s = m[0].replace(/\s+/g, ' ').trim();
        if (/[A-Za-z]/.test(s)) out.push({ text: s, line: lineAt(m.index) });
        else if (/^[—–]$/.test(s)) {
            const withValues = textOnlyX.slice(m.index, m.index + m[0].length).replace(/\s+/g, ' ').trim();
            if (/X/.test(withValues)) out.push({ text: withValues, line: lineAt(m.index) });
        }
    }
    return out;
}

/** Every template under src/: [file, template text]. */
export function templates(src = SRC) {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) { walk(p); continue; }
            if (name.endsWith('.spec.ts')) continue;
            if (name.endsWith('.html')) out.push([p, readFileSync(p, 'utf8')]);
            else if (name.endsWith('.json') && /(^|[\\/])(i18n|locale|locales|translations)[\\/]|^messages[.\w-]*\.json$/.test(relative(src, p).split('\\').join('/')) || /^messages[.\w-]*\.json$/.test(name)) {
                out.push([p, readFileSync(p, 'utf8'), 'catalogue']);
            } else if (name.endsWith('.ts')) {
                const code = readFileSync(p, 'utf8');
                for (const m of code.matchAll(/\btemplate:\s*`((?:[^`\\]|\\[\s\S])*)`/g)) out.push([p, m[1]]);
                out.push([p, code, 'code']);
            }
        }
    };
    walk(src);
    return out;
}

/**
 * The strings that break the rule, as `file<TAB>text` keys, each with why: in templates (entities decoded), in the
 * inputs' defaults, in every string of the code (composed titles included) and in translation catalogues. `prefix`
 * names a package read beside the admin (`ui-angular/`), so its keys say whose they are.
 */
export function findings(src = SRC, root = ROOT, prefix = '') {
    const out = new Map();
    for (const [file, tpl, kind] of templates(src)) {
        const at = `${prefix}${relative(root, file).split('\\').join('/')}`;
        // A template's and an input default's words are judged as UI text; a string in code by the code rule, where
        // only a spaced "--" is a dash.
        const judged = kind === 'code'
            ? [...codeStrings(tpl).map((s) => [s, codeBreaks(s.text)]), ...inputDefaults(tpl).map((s) => [s, breaks(s.text)])]
            : kind === 'catalogue' ? catalogueStrings(tpl).map((s) => [s, codeBreaks(s.text)])
                : visibleStrings(tpl).map((s) => [s, breaks(s.text)]);
        for (const [s, why] of judged) if (why.length) out.set(`${at}\t${s.text}`, why.join(', '));
    }
    return out;
}

/**
 * The list's entries whose string no longer breaks the rule, where this run read: the admin's own and its themes'
 * (`own`, FOUND: remove them in the change that fixed them) apart from a package's (`packageStale`): a package is
 * read at its develop head, so its fix lands there before this list can drop the entry, and the run only says so.
 */
export function staleEntries(baseline, found, ownPrefixes, packagePrefixes) {
    const gone = (k) => !found.has(k);
    const stale = baseline.filter((k) => ownPrefixes.some((p) => k.startsWith(p)) && gone(k));
    const packageStale = baseline.filter((k) => packagePrefixes.some((p) => k.startsWith(p)) && gone(k));
    return { stale, packageStale };
}

function readBaseline(text) {
    const list = JSON.parse(text);
    if (!Array.isArray(list)) throw new Error('the baseline is not a list');
    return list;
}

function main(argv) {
    const write = argv.includes('--write-baseline');
    const b = argv.indexOf('--base');
    const base = b !== -1 ? argv[b + 1] : null;
    const r = argv.indexOf('--root');
    const root = r !== -1 ? resolve(argv[r + 1]) : ROOT;
    const src = join(root, 'src');
    // The packages the admin draws, read beside it (each a folder holding src/): their keys start with the folder name.
    const also = argv.flatMap((a, i) => (a === '--also' ? [resolve(argv[i + 1])] : []));
    const list = join(root, 'scripts', 'check-ui-text.baseline.json');
    // The second list: the strings in code, decoded entities, catalogues and the packages. It too only shrinks.
    const list2 = join(root, 'scripts', 'check-ui-text.everywhere.baseline.json');
    for (const dir of argv.flatMap((a, i) => (a === '--also' || a === '--themes' ? [resolve(argv[i + 1])] : []))) {
        if (!existsSync(dir)) { console.log(`UNEVALUABLE -- ${dir} is missing`); return 2; }
    }
    for (const pkg of also) if (!existsSync(join(pkg, 'src'))) { console.log(`UNEVALUABLE -- ${pkg} has no src/`); return 2; }
    const found = findings(src, root);
    for (const pkg of also) for (const [k, v] of findings(join(pkg, 'src'), pkg, `${pkg.split(/[\\/]/).pop()}/`)) found.set(k, v);
    // The themes' and packages' own words the admin shows (the Themes page, the package lists): theme.yaml's label and
    // description, a manifest's description. Given with --themes <folder> (a theme's or a package's root).
    const themes = argv.flatMap((a, i) => (a === '--themes' ? [resolve(argv[i + 1])] : []));
    for (const dir of [...themes, ...also]) {
        const name = dir.split(/[\\/]/).pop();
        for (const f of ['theme.yaml', 'theme.yml', 'composer.json', 'package.json']) {
            const p = join(dir, f);
            let text;
            try { text = readFileSync(p, 'utf8'); } catch { continue; }
            for (const s of descriptionStrings(f, text)) {
                const why = codeBreaks(s.text);
                if (why.length) found.set(`${name}/${f}\t${s.text}`, why.join(', '));
            }
        }
    }
    if (templates(src).filter(([, , kind]) => kind !== 'code').length === 0) { console.log('UNEVALUABLE -- no template read under src/'); return 2; }
    for (const pkg of also) if (templates(join(pkg, 'src')).length === 0) { console.log(`UNEVALUABLE -- nothing read under ${pkg}/src`); return 2; }
    const first = readBaseline(readFileSync(list, 'utf8'));
    if (write) {
        // Only the second list is written: the first only shrinks, as its strings are fixed.
        const keep = new Set(first);
        const rest = [...found.keys()].filter((k) => !keep.has(k)).sort();
        writeFileSync(list2, JSON.stringify(rest, null, 1) + '\n');
        console.log(`second list written: ${rest.length} grandfathered string(s)`);
        return 0;
    }
    let second = [];
    try { second = readBaseline(readFileSync(list2, 'utf8')); } catch { second = []; }
    const baseline = [...first, ...second];
    const held = new Set(baseline);
    const fresh = [...found.keys()].filter((k) => !held.has(k));
    const prefixOf = (p) => `${p.split(/[\\/]/).pop()}/`;
    const { stale, packageStale } = staleEntries(baseline, found, ['src/', ...themes.map(prefixOf)], also.map(prefixOf));
    let added = [];
    let begins = false;
    const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    let listInGit = null;
    if (base) {
        try {
            listInGit = relative(git(['rev-parse', '--show-toplevel']).trim(), list).split('\\').join('/');
        } catch {
            console.log('UNEVALUABLE -- not inside a git work tree');
            return 2;
        }
    }
    if (base) {
        try {
            git(['rev-parse', '--verify', `${base}^{commit}`]);
        } catch {
            console.log(`UNEVALUABLE -- the base ${base} is not a commit here`);
            return 2;
        }
        try {
            git(['cat-file', '-e', `${base}:${listInGit}`]);
        } catch {
            begins = true;
        }
    }
    if (base && !begins) {
        let before;
        try {
            before = new Set(readBaseline(git(['show', `${base}:${listInGit}`])));
        } catch {
            console.log(`UNEVALUABLE -- the grandfather list at ${base} could not be read`);
            return 2;
        }
        added = first.filter((k) => !before.has(k));
    }
    // The second list against its own copy at the base; where the base has none, it begins here.
    if (base) {
        const list2InGit = listInGit.replace(/check-ui-text\.baseline\.json$/, 'check-ui-text.everywhere.baseline.json');
        let before2 = null;
        try { before2 = new Set(readBaseline(git(['show', `${base}:${list2InGit}`]))); } catch { before2 = null; }
        if (before2 !== null) added = [...added, ...second.filter((k) => !before2.has(k))];
    }
    const say = (k) => { const [f, t] = k.split('\t'); return `${f}: "${t}"`; };
    if (fresh.length || stale.length || added.length) {
        console.log('FOUND -- UI text joins its parts with a dash:');
        for (const k of fresh) console.log(`  ${say(k)} -- ${found.get(k)}; say it with two sentences, a comma or a colon`);
        for (const k of stale) console.log(`  stale on the grandfather list (remove it): ${say(k)}`);
        for (const k of added) console.log(`  added to the grandfather list, which may only shrink: ${say(k)}`);
        for (const k of packageStale) console.log(`  fixed in its package, remove it from the list: ${say(k)}`);
        return 1;
    }
    for (const k of packageStale) console.log(`note: fixed in its package, remove it from the list: ${say(k)}`);
    console.log(`CLEAR -- no new dash in the words a person sees; ${baseline.length} grandfathered string(s) left to fix${begins ? ` (the list begins here: ${base} holds none)` : ''}`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
