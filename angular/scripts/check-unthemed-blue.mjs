#!/usr/bin/env node
// No unthemed blue in the admin (decided 2026-12-03).
//
// WHY. "+ Add space" in Documents showed Bootstrap's default blue: it was a `btn-link`, and nothing gave Bootstrap's
// link colour the theme's. A themed or dark admin then shows a blue that belongs to no theme.
//
// WHAT FAILS (FOUND):
//  1. A hard-coded primary blue (Bootstrap's or the old informational one, as hex or rgb) in the admin's code or
//     styles. A token's fallback inside var(--cms-..., #...) is not counted: check-token-fallbacks holds those equal to
//     the token.
//  2. A Bootstrap class whose whole job is Bootstrap's blue, in a class list: btn-link, btn-primary (the kit's is
//     cms-btn-primary), btn-outline-primary, link-primary, text-bg-primary. Use the kit's button or link.
//  3. Unmapped: a Bootstrap component whose own CSS carries Bootstrap's blue (read from the installed bootstrap.css),
//     used in a class list, and given no theme colour in src/styles.scss. The plain link colour is one of these.
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no source read, or Bootstrap's CSS not found).
// Run:  node scripts/check-unthemed-blue.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Bootstrap's primary blues (5.3, light and dark), and the old informational blue, as written in code. */
export const BLUE = /#(?:0d6efd|0b5ed7|0a58ca|0a53be|3d8bfd|6ea8fe|86b7fe|9ec5fe|cfe2ff|2563eb|1d4ed8|3b82f6)\b|rgba?\(\s*(?:13\s*,\s*110\s*,\s*253|10\s*,\s*88\s*,\s*202|37\s*,\s*99\s*,\s*235)\b/gi;

/** Classes that are nothing but Bootstrap's blue. */
export const BLUE_CLASSES = ['btn-link', 'btn-primary', 'btn-outline-primary', 'link-primary', 'text-bg-primary'];

/**
 * A Bootstrap component that carries the blue, and the selector in styles.scss that gives it the theme's colour. A
 * component met here and missing from this list is FOUND as unknown: map it in styles.scss and name it here.
 */
export const MAPPED_BY = {
    'btn-link': '.btn-link', 'dropdown-item': '.dropdown-menu', 'dropdown-menu': '.dropdown-menu',
    'progress': '.progress', 'progress-bar': '.progress', 'progress-stacked': '.progress-stacked',
    'nav': '.nav', 'nav-link': '.nav', 'pagination': '.pagination', 'page-link': '.pagination',
    'form-check-input': '.form-check-input', 'form-control': '.form-control', 'form-select': '.form-select',
    'btn-close': '.btn-close',
};

/** Strip comments, so a blue named in a note does not count. */
export function withoutComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, p) => p + m.slice(p.length).replace(/[^\n]/g, ' '))
        .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** Hard-coded blues in one file's text: each with its line; a var(--x, #blue) fallback is skipped. */
export function hardCodedBlues(text) {
    const t = withoutComments(text).replace(/var\(\s*--[\w-]+\s*,[^()]*(?:\([^()]*\)[^()]*)*\)/g, (m) => m.replace(/[^\n]/g, ' '));
    const out = [];
    const lines = t.split('\n');
    for (const m of t.matchAll(BLUE)) {
        const line = t.slice(0, m.index).split('\n').length;
        // A terminal's ANSI palette names its blue: that is the colour called blue, not the theme's primary.
        if (/^\s*(blue|brightBlue)\s*:/.test(lines[line - 1])) continue;
        out.push({ text: m[0], line });
    }
    return out;
}

/** The classes named in class lists: class="...", [class]="'...'", and class strings in code. */
export function classesUsed(text) {
    const t = withoutComments(text);
    const out = new Set();
    for (const m of t.matchAll(/\bclass="([^"]*)"|\bclass='([^']*)'|\[class\]="([^"]*)"|\[ngClass\]="([^"]*)"|\[class\.([\w-]+)\]/g)) {
        const v = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
        for (const c of v.split(/[\s'"{}:,?]+/)) if (/^[a-z][\w-]*$/.test(c)) out.add(c);
    }
    return out;
}

/** The Bootstrap classes whose own rules carry the blue, read from Bootstrap's CSS. */
export function blueComponents(css) {
    const out = new Set();
    const blue = new RegExp(BLUE.source, 'i');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!blue.test(m[2])) continue;
        for (const sel of m[1].split(',')) {
            const first = sel.match(/\.([a-zA-Z][\w-]*)/);
            if (first) out.add(first[1]);
        }
    }
    return out;
}

function sources(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { out.push(...sources(p)); continue; }
        if (name.endsWith('.spec.ts') || name === 'tokens.generated.scss') continue;
        if (/\.(ts|html|scss|css)$/.test(name)) out.push(p);
    }
    return out;
}

function main() {
    const src = join(ROOT, 'src');
    const files = sources(src);
    if (files.length === 0) { console.log('UNEVALUABLE -- no source read under src/'); return 2; }
    let bootstrapCss;
    try {
        bootstrapCss = readFileSync(createRequire(join(ROOT, 'package.json')).resolve('bootstrap/dist/css/bootstrap.css'), 'utf8');
    } catch {
        console.log('UNEVALUABLE -- bootstrap/dist/css/bootstrap.css not found (install the dependencies)');
        return 2;
    }
    const styles = withoutComments(readFileSync(join(src, 'styles.scss'), 'utf8'));
    const blueCss = blueComponents(bootstrapCss);
    const found = [];
    const used = new Map();
    for (const f of files) {
        const text = readFileSync(f, 'utf8');
        const rel = relative(ROOT, f);
        for (const b of hardCodedBlues(text)) found.push(`${rel}:${b.line}: hard-coded blue ${b.text}; use the token that means it`);
        for (const c of classesUsed(text)) {
            if (BLUE_CLASSES.includes(c)) found.push(`${rel}: class ${c} is Bootstrap's blue; use the kit's button or link`);
            if (blueCss.has(c)) used.set(c, rel);
        }
    }
    const mapped = (selector) => new RegExp(`(^|[\\s,}])${selector.replace('.', '\\.')}\\b[^{]*\\{`, 'm').test(styles);
    for (const [c, where] of used) {
        const by = MAPPED_BY[c];
        if (by === undefined) found.push(`${where}: ${c} carries Bootstrap's blue and is not known here; give it the theme's colour in styles.scss and name it in MAPPED_BY`);
        else if (!mapped(by)) found.push(`${where}: ${c} carries Bootstrap's blue and styles.scss gives ${by} no theme colour`);
    }
    if (!/(^|[\s,}])a\s*\{[^}]*color:\s*var\(--cms-/m.test(styles)) found.push('src/styles.scss: the plain link colour (a { color }) is not mapped to a theme token');
    if (found.length) {
        console.log('FOUND -- unthemed blue:');
        for (const f of found) console.log(`  ${f}`);
        return 1;
    }
    console.log(`CLEAR -- no unthemed blue in ${files.length} files; ${used.size} Bootstrap component(s) that carry it are mapped`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
