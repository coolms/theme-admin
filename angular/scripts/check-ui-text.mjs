#!/usr/bin/env node
// The words a person sees use no dash as a separator (Dmitry, 2026-11-27).
//
// WHY. The Generate document wizard said "Upload CSV -- Coming soon." and "This template has no user references -- only
// Single mode is available." UI text joins its parts with two short sentences, a comma or a colon; an en dash only
// stands in an unspaced numeric range (1–5).
//
// WHAT IT READS: only text a person sees, in every component template under src/ (a `template:` literal, or an .html
// file): the text between tags, the static attributes a person reads (title, placeholder, alt, aria-label, and any
// input named like a label, a title, a text, a hint, a help or a description), the quoted strings inside an
// interpolation {{ ... }} or inside such an attribute bound ([placeholder]="'Any ' + label"), and, in the code, the
// default of an input named that way (placeholder = input('Select')), and a page's title set in code (the
// breadcrumb's leaf and the tab: titleSvc.set('Segments'), title.set(`Decision: ${key}`)) or computed for the header
// (readonly subtitle = computed(() => `...`), any computed named like a title, a subtitle, a label or a heading). Never
// other code, CSS or comments: an Angular
// block (@if, @for ...), an HTML comment and a <style> are left out, so a custom property such as --cms-space-4 cannot
// trip it. The words live in the templates and the inputs' defaults; there are no translation files.
//
// A string that is only a dash (an empty cell's mark) separates nothing, and passes.
//
// WHAT FAILS (FOUND), in a string not on the grandfather list (widened 2026-12-03: mid-sentence too, not only as a
// separator): an em dash, spaced or not; "--"; a spaced hyphen (" - "); an en dash anywhere but in an unspaced
// numeric range (1–5). Allowed: hyphens in words, unspaced numeric ranges, a lone dash in an empty cell.
//
// THE GRANDFATHER LIST (scripts/check-ui-text.baseline.json): the strings that broke the rule when the check began,
// fixed as they are touched. It may only shrink: an entry whose string no longer breaks the rule is FOUND as stale
// (remove it), and with --base <git ref> an entry the base's list does not hold is FOUND as added.
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no template read, or the base's list unreadable).
//
// Run:  node scripts/check-ui-text.mjs [--base origin/develop] [--write-baseline] [--root <an angular/ folder>]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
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

/** The string and template literals in a piece of code, a template literal's ${...} parts written as `${…}`. */
function codeLiterals(expr) {
    const out = [];
    for (const m of expr.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\[\s\S])*)`/g)) {
        const v = (m[1] ?? m[2] ?? m[3].replace(/\$\{[^}]*\}/g, '${…}')).trim();
        if (/[A-Za-z]/.test(v.replace(/\$\{…\}/g, ''))) out.push({ text: v, at: m.index });
    }
    return out;
}

/** From `open` (an opening parenthesis) to its closing one, quotes and template literals skipped. */
function balanced(code, open) {
    let depth = 0;
    for (let i = open; i < code.length; i++) {
        const c = code[i];
        if (c === "'" || c === '"' || c === '`') {
            for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++;
            continue;
        }
        if (c === '(') depth++;
        else if (c === ')' && --depth === 0) return code.slice(open + 1, i);
    }
    return code.slice(open + 1);
}

/** A page's titles set or computed in its code: the title service's set(...) and title-like computed(...) bodies. */
export function codeTitles(code) {
    const out = [];
    const lineAt = (i) => code.slice(0, i).split('\n').length;
    const calls = /\b(?:titleSvc|pageTitle|pageTitleSvc|title)\.set\(|\breadonly\s+\w*(?:[Tt]itle|[Ll]abel|[Hh]eading)\w*\s*=\s*computed\(/g;
    for (const m of code.matchAll(calls)) {
        const open = m.index + m[0].length - 1;
        const body = balanced(code, open);
        for (const v of codeLiterals(body)) out.push({ text: v.text, line: lineAt(open + 1 + v.at) });
    }
    return out;
}

/** What breaks the rule in one string: the reasons, empty when none. */
export function breaks(raw) {
    // A dash written as its escape in the source ('\u2014') is the same dash on screen.
    const text = raw.replace(/\\u2014/gi, '—').replace(/\\u2013/gi, '–');
    const out = [];
    if (/^\s*[—–-]\s*$/.test(text)) return out;
    if (text.includes('—')) out.push('an em dash');
    if (text.includes('--')) out.push('"--"');
    if (/\s-\s|^-\s|\s-$/.test(text)) out.push('a spaced hyphen');
    // An en dash only as an unspaced numeric range (1–5, 09:00–17:00); anywhere else it is a dash in a sentence.
    for (let i = text.indexOf('–'); i !== -1; i = text.indexOf('–', i + 1)) {
        if (!(i > 0 && /[0-9]/.test(text[i - 1]) && i + 1 < text.length && /[0-9]/.test(text[i + 1]))) {
            out.push('an en dash not in a numeric range');
            break;
        }
    }
    return out;
}

/** The strings a person sees in one template, each with its line in the template. */
export function visibleStrings(template) {
    let t = template;
    const blank = (s) => s.replace(/[^\n]/g, ' ');
    t = t.replace(/<!--[\s\S]*?-->/g, blank);
    t = t.replace(/<style[\s\S]*?<\/style>/gi, blank);
    const out = [];
    const lineAt = (i) => t.slice(0, i).split('\n').length;
    // The quoted strings inside each interpolation, then the interpolations left out.
    for (const m of t.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
        for (const v of literals(m[1])) out.push({ text: v, line: lineAt(m.index) });
    }
    t = t.replace(/\{\{[\s\S]*?\}\}/g, blank);
    // Static attributes a person reads, inside each tag.
    for (const tag of t.matchAll(TAG)) {
        for (const a of tag[0].matchAll(/\s([a-zA-Z][\w.-]*)=(?:"([^"]*)"|'([^']*)')/g)) {
            const value = (a[2] ?? a[3]).trim();
            if (READ_ATTRS.test(a[1]) && value !== '') out.push({ text: value, line: lineAt(tag.index) });
        }
        for (const a of tag[0].matchAll(/\s(\[[a-zA-Z][\w.-]*\])="([^"]*)"/g)) {
            const name = a[1].match(BOUND_READ_ATTR);
            if (name && READ_ATTRS.test(name[1])) for (const v of literals(a[2])) out.push({ text: v, line: lineAt(tag.index) });
        }
    }
    // The text between tags, Angular blocks taken out.
    const textOnly = t.replace(TAG, blank).replace(/<\/[a-zA-Z][^<>]*>/g, blank)
        .replace(/@(if|else if|else|for|switch|case|default|empty|defer|placeholder|loading|error|let)\b[^{\n;]*[{;]?/g, blank)
        .replace(/[{}]/g, ' ');
    for (const m of textOnly.matchAll(/[^\n]+/g)) {
        const s = m[0].replace(/\s+/g, ' ').trim();
        if (/[A-Za-z]/.test(s)) out.push({ text: s, line: lineAt(m.index) });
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
            else if (name.endsWith('.ts')) {
                const code = readFileSync(p, 'utf8');
                for (const m of code.matchAll(/\btemplate:\s*`((?:[^`\\]|\\[\s\S])*)`/g)) out.push([p, m[1]]);
                out.push([p, code, 'code']);
            }
        }
    };
    walk(src);
    return out;
}

/** The strings that break the rule, as `file<TAB>text` keys, each with where it stands. */
export function findings(src = SRC, root = ROOT) {
    const out = new Map();
    for (const [file, tpl, kind] of templates(src)) {
        for (const s of kind === 'code' ? [...inputDefaults(tpl), ...codeTitles(tpl)] : visibleStrings(tpl)) {
            const why = breaks(s.text);
            if (why.length) out.set(`${relative(root, file)}\t${s.text}`, why.join(', '));
        }
    }
    return out;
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
    const list = join(root, 'scripts', 'check-ui-text.baseline.json');
    const found = findings(src, root);
    if (templates(src).filter(([, , kind]) => kind !== 'code').length === 0) { console.log('UNEVALUABLE -- no template read under src/'); return 2; }
    if (write) {
        writeFileSync(list, JSON.stringify([...found.keys()].sort(), null, 1) + '\n');
        console.log(`baseline written: ${found.size} grandfathered string(s)`);
        return 0;
    }
    const baseline = readBaseline(readFileSync(list, 'utf8'));
    const held = new Set(baseline);
    const fresh = [...found.keys()].filter((k) => !held.has(k));
    const stale = baseline.filter((k) => !found.has(k));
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
        added = baseline.filter((k) => !before.has(k));
    }
    const say = (k) => { const [f, t] = k.split('\t'); return `${f}: "${t}"`; };
    if (fresh.length || stale.length || added.length) {
        console.log('FOUND -- UI text joins its parts with a dash:');
        for (const k of fresh) console.log(`  ${say(k)} -- ${found.get(k)}; say it with two sentences, a comma or a colon`);
        for (const k of stale) console.log(`  stale on the grandfather list (remove it): ${say(k)}`);
        for (const k of added) console.log(`  added to the grandfather list, which may only shrink: ${say(k)}`);
        return 1;
    }
    console.log(`CLEAR -- no new dash in the words a person sees; ${baseline.length} grandfathered string(s) left to fix${begins ? ` (the list begins here: ${base} holds none)` : ''}`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
