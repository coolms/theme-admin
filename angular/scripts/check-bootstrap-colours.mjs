#!/usr/bin/env node
// Every colour Bootstrap draws in the admin comes from a --cms-* token.
//
// WHAT FAILS (FOUND): a Bootstrap colour variable that a Bootstrap class the admin uses draws with, built by Bootstrap
// from a literal colour (#hex, rgb()/rgba(), hsl(), a named colour), and not bound by the admin's styles to a value
// naming a --cms-* token where it applies. A variable is followed through the variables it is built from; bound on the
// way down, it passes. A binding counts on :root, html or body, or on a selector sharing a class with the Bootstrap rule
// that draws the colour or the one that defines the variable (a variable Bootstrap scopes per component, such as
// --bs-border-color on .table and on .card, is bound per component). A class counts as used when it appears as a whole
// word in a template or source (.html, .ts) of the admin or of a package it draws; a Bootstrap selector counts when every
// class in it is used. Bootstrap's dark definitions count only when a source sets data-bs-theme.
//
// KNOWN (in this script): the variables still to be bound, each in its own change with shots. They are listed on each
// run and do not fail; one no longer found fails until it is struck off. The list is code, so adding to it is a change
// a reviewer reads, and a test holds it to a subset of the first list.
//
// WHAT IT CANNOT SEE: an admin rule that paints the element directly instead of binding the variable (the variable is
// still reported); a literal colour a used Bootstrap rule writes straight into a colour property, not through a --bs-*
// variable; and a class built at run time from pieces.
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no Bootstrap stylesheet, a source folder missing, no source read, or no used
// Bootstrap class found).
// Run: node scripts/check-bootstrap-colours.mjs [--bootstrap <bootstrap.css>] [--styles <dir>] <source-dir>...
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The Bootstrap colour variables still to be bound (see KNOWN above). Only ever struck off. */
export const KNOWN = Object.freeze([
    '--bs-btn-active-bg', '--bs-btn-active-border-color', '--bs-btn-active-color', '--bs-btn-bg', '--bs-btn-border-color',
    '--bs-btn-close-color', '--bs-btn-color', '--bs-btn-disabled-bg', '--bs-btn-disabled-border-color',
    '--bs-btn-disabled-color', '--bs-btn-hover-bg', '--bs-btn-hover-border-color', '--bs-btn-hover-color',
    '--bs-progress-bar-bg', '--bs-progress-bar-color', '--bs-table-border-color', '--bs-table-hover-bg',
    '--bs-table-hover-color', '--bs-toast-bg',
]);

/** A property that paints a colour, or a custom property whose name says it holds one. */
const COLOUR_PROP = /^(color|background(-color)?|border(-(top|right|bottom|left))?(-color)?|box-shadow|outline(-color)?|fill|stroke|text-decoration-color|caret-color|accent-color|--bs-[a-z0-9-]*(color|bg|border|shadow|accent|emphasis|striped|hover|active)[a-z0-9-]*)$/;
const NAMED = /\b(white|black|red|blue|green|gray|grey|yellow|orange|purple|pink|silver|navy)\b/;
/** A colour Bootstrap writes itself: a hex, a colour function (even one built from its own -rgb variables), a name. */
export function literalColourIn(value) {
    const v = value.replace(/var\(\s*--[a-z0-9-]+\s*(,[^()]*)?\)/gi, (m) => m.replace(/[a-z]/gi, 'x'));
    const hex = value.match(/#[0-9a-f]{3,8}\b/i);
    if (hex) return hex[0];
    const fn = value.match(/\b(rgba?|hsla?)\((?:[^()]|\([^()]*\))*\)/i);
    if (fn) return fn[0];
    const named = v.match(NAMED);
    return named ? named[0] : null;
}

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, ' ');

/** Every style rule in a stylesheet, @media and @supports opened, @keyframes and @font-face left out. */
export function rules(css) {
    const out = [];
    const src = stripComments(css);
    const walk = (text) => {
        let i = 0;
        while (i < text.length) {
            const open = text.indexOf('{', i);
            if (open < 0) break;
            const head = text.slice(i, open).trim();
            let depth = 1;
            let k = open + 1;
            while (depth > 0 && k < text.length) {
                if (text[k] === '{') depth += 1;
                else if (text[k] === '}') depth -= 1;
                k += 1;
            }
            const body = text.slice(open + 1, k - 1);
            if (/^@(media|supports|layer|container)\b/.test(head)) walk(body);
            else if (!head.startsWith('@')) {
                const decls = [];
                for (const d of body.split(';')) {
                    const c = d.indexOf(':');
                    if (c > 0) decls.push({ prop: d.slice(0, c).trim(), value: d.slice(c + 1).trim().replace(/\s*!important$/, '') });
                }
                out.push({ selectors: head.split(/,(?![^(]*\))/).map((s) => s.trim()), decls });
            }
            i = k;
        }
    };
    walk(src);
    return out;
}

const classesOf = (selector) => [...selector.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)].map((m) => m[1]);

function files(dir, keep) {
    const out = [];
    if (!existsSync(dir)) throw new Error(`no such folder: ${dir}`);
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...files(p, keep));
        else if (keep(name)) out.push(p);
    }
    return out;
}

/** The Bootstrap classes the sources use, each with the first file it is seen in. */
export function usedClasses(bootstrapClasses, sources) {
    const used = new Map();
    for (const { file, text } of sources) {
        for (const word of text.matchAll(/[A-Za-z][A-Za-z0-9_-]*/g)) {
            const w = word[0];
            if (bootstrapClasses.has(w) && !used.has(w)) used.set(w, file);
        }
    }
    return used;
}

/** The variables a value is built from. */
const varsIn = (value) => [...value.matchAll(/var\(\s*(--bs-[a-z0-9-]+)/gi)].map((m) => m[1]);

/**
 * The FOUND rows: for each colour variable a used Bootstrap selector draws with, followed down to where Bootstrap builds
 * it from a literal colour, unless the admin binds it (or one on the way) to a --cms-* token.
 */
export function judge({ bootstrap, adminStyles, used, darkTheme = false }) {
    // Each --bs-* variable the admin binds to a token, with the selectors it binds it on.
    const bindings = new Map();
    for (const r of adminStyles) {
        for (const d of r.decls) {
            if (!d.prop.startsWith('--bs-') || !/var\(\s*--cms-/.test(d.value)) continue;
            if (!bindings.has(d.prop)) bindings.set(d.prop, []);
            bindings.get(d.prop).push(...r.selectors);
        }
    }
    /** Bound where it applies: on :root, html or body, or on a selector sharing a class with the rules in play. */
    const boundFor = (name, classes) => (bindings.get(name) ?? []).some((sel) =>
        /^(:root|html|body)\b/.test(sel.trim()) || classesOf(sel).some((c) => classes.has(c)));
    const isUsed = (selector) => {
        const cs = classesOf(selector);
        return cs.length > 0 && cs.every((c) => used.has(c));
    };
    const definitions = new Map();
    // Bootstrap's dark definitions apply only under data-bs-theme="dark", which the admin never sets (its dark mode is
    // its own tokens); they count only when a source sets it.
    const darkOnly = (r) => r.selectors.every((s) => /data-bs-theme=["']?dark/.test(s));
    for (const r of bootstrap) {
        if (!darkTheme && darkOnly(r)) continue;
        const base = r.selectors.some((s) => /^(:root|\[data-bs-theme=[^\]]*\]|:root\[data-bs-theme=[^\]]*\])$/.test(s));
        const live = base || r.selectors.some(isUsed);
        if (!live) continue;
        for (const d of r.decls) {
            if (!d.prop.startsWith('--bs-')) continue;
            if (!definitions.has(d.prop)) definitions.set(d.prop, []);
            definitions.get(d.prop).push({ value: d.value, selector: r.selectors.join(', ') });
        }
    }
    const found = new Map();
    const follow = (name, via, seen) => {
        if (seen.has(name)) return;
        seen.add(name);
        for (const def of definitions.get(name) ?? []) {
            const classes = new Set([...classesOf(via.selector), ...classesOf(def.selector)]);
            if (boundFor(name, classes)) continue;
            const literal = literalColourIn(def.value);
            if (literal !== null && !found.has(name)) {
                found.set(name, { variable: name, bootstrap: def.value, in: def.selector, via });
            }
            for (const v of varsIn(def.value)) follow(v, via, seen);
        }
    };
    for (const r of bootstrap) {
        const sel = r.selectors.filter(isUsed);
        if (sel.length === 0) continue;
        for (const d of r.decls) {
            if (!COLOUR_PROP.test(d.prop)) continue;
            const via = { selector: sel[0], uses: classesOf(sel[0]).map((c) => `${c} (${used.get(c)})`) };
            for (const v of varsIn(d.value)) follow(v, via, new Set());
        }
    }
    return [...found.values()].sort((a, b) => a.variable.localeCompare(b.variable));
}

function main(argv) {
    let bootstrapPath = join(ROOT, 'node_modules/bootstrap/dist/css/bootstrap.css');
    let stylesDir = join(ROOT, 'src');
    const dirs = [];
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--bootstrap') bootstrapPath = resolve(argv[++i]);
        else if (argv[i] === '--styles') stylesDir = resolve(argv[++i]);
        else dirs.push(resolve(argv[i]));
    }
    if (dirs.length === 0) dirs.push(join(ROOT, 'src'));
    if (!existsSync(bootstrapPath)) { console.log(`UNEVALUABLE -- no Bootstrap stylesheet at ${bootstrapPath}`); return 2; }
    // A folder named but missing (a package renamed or not cloned) would drop its classes out unseen.
    for (const d of [...dirs, stylesDir]) if (!existsSync(d)) { console.log(`UNEVALUABLE -- no such folder: ${d}`); return 2; }
    const bootstrap = rules(readFileSync(bootstrapPath, 'utf8'));
    const adminStyles = files(stylesDir, (n) => /\.(s?css)$/.test(n)).flatMap((f) => rules(readFileSync(f, 'utf8')));
    const sources = dirs.flatMap((d) => files(d, (n) => /\.(html|ts)$/.test(n) && !/\.spec\.ts$/.test(n)))
        .map((f) => ({ file: relative(process.cwd(), f), text: readFileSync(f, 'utf8') }));
    if (sources.length === 0) { console.log('UNEVALUABLE -- no source read'); return 2; }
    const bootstrapClasses = new Set(bootstrap.flatMap((r) => r.selectors.flatMap(classesOf)));
    const used = usedClasses(bootstrapClasses, sources);
    if (used.size === 0) { console.log('UNEVALUABLE -- no Bootstrap class found in the sources'); return 2; }
    const darkTheme = sources.some((s) => /data-bs-theme/.test(s.text));
    const found = judge({ bootstrap, adminStyles, used, darkTheme });
    // KNOWN only shrinks: an
    // entry no longer found fails too, until it is removed.
    const known = KNOWN;
    const fresh = found.filter((f) => !known.includes(f.variable));
    const stale = known.filter((v) => !found.some((f) => f.variable === v));
    for (const f of found.filter((x) => known.includes(x.variable))) console.log(`  known: ${f.variable}: Bootstrap's ${f.bootstrap} (drawn by ${f.via.selector})`);
    if (fresh.length === 0 && stale.length === 0) {
        console.log(`CLEAR -- every Bootstrap colour the ${used.size} used Bootstrap classes draw is bound to a --cms-* token, but the ${known.length} known (${sources.length} sources)`);
        return 0;
    }
    if (fresh.length > 0) {
        console.log(`FOUND -- ${fresh.length} Bootstrap colour variable(s) drawn in the admin and bound to no --cms-* token:`);
        for (const f of fresh) console.log(`  ${f.variable}: Bootstrap's ${f.bootstrap} (in ${f.in}); drawn by ${f.via.selector}, used: ${f.via.uses.join(', ')}`);
    }
    for (const v of stale) console.log(`FOUND -- ${v} is bound now (or no longer drawn): strike it from KNOWN in this script`);
    return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
