#!/usr/bin/env node
// No Bootstrap default colour in the admin that the theme has not overridden (decided 2026-12-03).
//
// WHY. The admin loads Bootstrap's stylesheet under its own theme, and Bootstrap carries a whole palette of its own:
// "+ Add space" in Documents showed Bootstrap's blue (a `btn-link`, with nothing giving the link colour the theme's),
// and every inline <code> showed Bootstrap's pink (#d63384), because nothing set --bs-code-color. Each such colour
// belongs to no theme: a themed or dark admin then shows it unchanged. The first version of this check refused only
// the blue; this one refuses any of Bootstrap's default colours, blue, pink and the rest, read from the installed
// bootstrap.css, so a colour Bootstrap adds or changes is found without a list here to keep up.
//
// WHAT FAILS (FOUND):
//  a. A hard-coded Bootstrap default colour in the admin's own code or styles: Bootstrap's primary blues and the old
//     informational blue (BLUE), and every colour literal of Bootstrap's `:root, [data-bs-theme=light]` palette (the
//     pink #d63384, the reds, greens, greys ...), as hex, rgb() or rgba(). White and black are not counted: they are
//     no palette's own colour (check-hardcoded-colors ratchets those). A token's fallback inside var(--cms-..., #...)
//     and a comment are not counted: check-token-fallbacks holds fallbacks equal to the token.
//  b. A Bootstrap class whose whole job is a default colour, in a class list (DEFAULT_CLASSES): btn-link, btn-primary
//     (the kit's is cms-btn-primary), btn-outline-primary, link-primary, text-bg-*. Use the kit's button, link or badge.
//  c. Unmapped, read from Bootstrap's CSS:
//     c1. Bootstrap's rules for plain ELEMENT selectors (body, a, code, mark, kbd, caption ...) read colour-valued
//         --bs-* variables of its root block, directly or through other root variables. Each must be set in a :root
//         rule of src/styles.scss. A variable that cannot carry a token (an `-rgb` triplet, as `a` reads) counts as
//         mapped when styles.scss gives that element's property a theme value instead (`a { color: var(--cms-...) }`).
//     c2. A Bootstrap component class used in a class list, whose own rules (every class of the selector used here
//         too) carry a colour literal, or read a colour-valued root variable that is not mapped (c1's rule), must
//         be named in MAPPED_BY, and styles.scss must give that property a theme value on the component's class or
//         on the selector MAPPED_BY names, in a rule that also names the Bootstrap selector's other classes and states
//         (`.form-control.is-invalid`, `:indeterminate`). A component variable counts only while something live
//         reads it (a property the theme has not replaced, or another live variable).
//     The check reads whether the theme gives each such property a value, not the cascade's order: a mapping that
//     loses on specificity is a bug for review and the browser, not for this check. Bootstrap's dark block
//     ([data-bs-theme=dark]) is not read: the admin does not set data-bs-theme; its own dark tokens follow --cms-*.
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no source read, Bootstrap's CSS not found, or no root palette read in it).
// Run:  node scripts/check-bootstrap-defaults.mjs   (npm run lint:bootstrap; lint:blue is the same script)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Bootstrap's primary blues (5.3, light and dark), and the old informational blue, as written in code. */
export const BLUE = /#(?:0d6efd|0b5ed7|0a58ca|0a53be|3d8bfd|6ea8fe|86b7fe|9ec5fe|cfe2ff|2563eb|1d4ed8|3b82f6)\b|rgba?\(\s*(?:13\s*,\s*110\s*,\s*253|10\s*,\s*88\s*,\s*202|37\s*,\s*99\s*,\s*235)\b/gi;

/** Classes that are nothing but a Bootstrap default colour. */
export const DEFAULT_CLASSES = [
    'btn-link', 'btn-primary', 'btn-outline-primary', 'link-primary',
    'text-bg-primary', 'text-bg-secondary', 'text-bg-success', 'text-bg-danger', 'text-bg-warning', 'text-bg-info',
    'text-bg-light', 'text-bg-dark',
];

/**
 * A Bootstrap component that carries a default colour, and the selector(s) in styles.scss that give it the theme's
 * (besides its own class). A component met here and missing from this list is FOUND as unknown: map it in
 * styles.scss and name it here.
 */
export const MAPPED_BY = {
    'btn-link': '.btn-link', 'dropdown-item': '.dropdown-menu', 'dropdown-menu': '.dropdown-menu',
    'progress': '.progress', 'progress-bar': '.progress', 'progress-stacked': '.progress-stacked',
    'nav': '.nav', 'nav-link': '.nav', 'pagination': '.pagination', 'page-link': '.pagination',
    'form-check-input': '.form-check-input', 'form-control': '.form-control', 'form-select': '.form-select',
    'btn-close': '.btn-close', 'btn': '.btn', 'badge': '.badge', 'card': '.card', 'modal': '.modal',
    'table': '.table', 'table-light': '.table-light', 'breadcrumb': '.breadcrumb', 'shadow': ':root',
    'border': ':root', 'border-top': ':root', 'border-bottom': ':root', 'text-muted': ':root',
    'alert-danger': '.alert-danger', 'alert-info': '.alert-info', 'alert-success': '.alert-success',
    'alert-warning': '.alert-warning',
    'bg-success': '.bg-success', 'bg-danger': '.bg-danger', 'bg-warning': '.bg-warning', 'bg-info': '.bg-info',
    'bg-primary': '.bg-primary', 'bg-light': '.bg-light', 'bg-white': '.bg-white', 'bg-secondary': '.bg-secondary',
    'text-success': '.text-success', 'text-danger': '.text-danger', 'text-warning': '.text-warning',
    'text-info': '.text-info', 'text-white': '.text-white', 'text-secondary': '.text-secondary',
    'text-dark': '.text-dark', 'text-primary': '.text-primary', 'text-white-50': '.text-white-50',
};

/** A colour written as a literal: hex, rgb()/rgba() with numbers, or a bare `r, g, b` triplet (an `-rgb` variable). */
const LITERAL = /#[0-9a-f]{3,8}\b|rgba?\(\s*\d[^)]*\)|^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/i;
/** A fully transparent literal: no colour shows. */
const TRANSPARENT = /^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*0(?:\.0*)?\s*\)$/i;
/** White and black: no palette's own colour. */
// White and black, as hex (written from their digits: a hash before a run of digits reads as a ticket id) and as rgb.
const NEUTRAL = new Set([...['fff', 'ffffff', '000', '000000'].map((h) => '#' + h), '255,255,255', '0,0,0']);

/** Whether a value carries a colour literal that shows. */
export function hasColourLiteral(value) {
    const lits = value.match(new RegExp(LITERAL.source, 'gi')) ?? [];
    return lits.some((l) => !TRANSPARENT.test(l.trim()));
}

/** Strip comments, so a colour named in a note does not count. */
export function withoutComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, p) => p + m.slice(p.length).replace(/[^\n]/g, ' '))
        .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** Split on commas outside parentheses: `a, :is(b, c)` is two selectors. */
function splitTop(text) {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of text) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
        cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

/** Plain CSS (Bootstrap's): every rule as its selectors and declarations; at-rule wrappers are read through. */
export function cssRules(css) {
    const t = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = [];
    for (const m of t.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sel = m[1].replace(/^[\s\S]*;/, '').trim();
        if (sel.startsWith('@') || /^(from|to|\d+%)/.test(sel)) continue;
        out.push({ selectors: splitTop(sel).map((s) => s.replace(/\s+/g, ' ')), decls: declarations(m[2]) });
    }
    return out;
}

function declarations(body) {
    const out = [];
    for (const d of splitDecls(body)) {
        const m = d.match(/^\s*(-{0,2}[\w-]+)\s*:\s*([\s\S]*)$/);
        if (m) out.push({ prop: m[1], value: m[2].trim() });
    }
    return out;
}

function splitDecls(body) {
    const out = [];
    let depth = 0;
    let quote = '';
    let cur = '';
    for (const ch of body) {
        if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ';' && depth === 0) { out.push(cur); cur = ''; continue; }
        cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out;
}

/**
 * SCSS (styles.scss), flattened: each rule with its resolved selectors (`&` and nesting joined) and its own
 * declarations. @media and @supports are read through; @keyframes, @font-face and the like are skipped.
 */
export function scssRules(scss) {
    const t = withoutComments(scss).replace(/#\{[^}]*\}/g, 'X');
    const out = [];
    const stack = [{ selectors: null, decls: [], skip: false }];
    let buf = '';
    let depth = 0;
    let quote = '';
    const flushDecl = () => {
        const top = stack[stack.length - 1];
        if (top.selectors && !top.skip) {
            const m = buf.match(/^\s*(-{0,2}[\w-]+)\s*:\s*([\s\S]*)$/);
            if (m && !/^\s*\$/.test(buf)) top.decls.push({ prop: m[1], value: m[2].trim() });
        }
        buf = '';
    };
    for (const ch of t) {
        if (quote) { buf += ch; if (ch === quote) quote = ''; continue; }
        if (ch === '"' || ch === "'") { quote = ch; buf += ch; continue; }
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (depth > 0) { buf += ch; continue; }
        if (ch === ';') { flushDecl(); continue; }
        if (ch === '{') {
            const head = buf.trim();
            buf = '';
            const parent = stack[stack.length - 1];
            if (head.startsWith('@')) {
                const through = /^@(media|supports|container|layer)\b/.test(head);
                stack.push({ selectors: parent.selectors, decls: [], skip: parent.skip || !through, at: true });
                continue;
            }
            const own = splitTop(head);
            const selectors = parent.selectors
                ? parent.selectors.flatMap((p) => own.map((c) => (c.includes('&') ? c.replace(/&/g, p) : `${p} ${c}`)))
                : own;
            const frame = { selectors: selectors.map((s) => s.replace(/\s+/g, ' ').trim()), decls: [], skip: parent.skip };
            stack.push(frame);
            if (!frame.skip) out.push(frame);
            continue;
        }
        if (ch === '}') {
            if (buf.trim()) flushDecl();
            buf = '';
            if (stack.length > 1) stack.pop();
            continue;
        }
        buf += ch;
    }
    return out.filter((r) => r.decls.length > 0);
}

/** Bootstrap's light root variables: name -> value. */
export function rootVariables(rules) {
    const out = new Map();
    for (const r of rules) {
        if (r.selectors.length !== 2 || r.selectors[0] !== ':root' || r.selectors[1] !== '[data-bs-theme=light]') continue;
        for (const d of r.decls) if (d.prop.startsWith('--bs-')) out.set(d.prop, d.value);
    }
    return out;
}

const varsRead = (value) => [...value.matchAll(/var\(\s*(--bs-[\w-]+)/g)].map((m) => m[1]);

/** Whether a root variable holds a colour, itself or through the root variables it reads. */
export function colourValued(name, root, seen = new Set()) {
    const v = root.get(name);
    if (v === undefined || seen.has(name)) return false;
    seen.add(name);
    if (hasColourLiteral(v)) return true;
    return varsRead(v).some((n) => colourValued(n, root, seen));
}

/** The palette literals of Bootstrap's root block (white and black left out), as one pattern. */
export function paletteLiterals(root) {
    const hexes = new Set();
    const triplets = new Set();
    for (const v of root.values()) {
        for (const h of v.match(/#[0-9a-f]{3,8}\b/gi) ?? []) {
            const hex = h.toLowerCase();
            if (NEUTRAL.has(hex)) continue;
            hexes.add(hex);
            const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex.slice(0, 7);
            triplets.add([1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16)).join(','));
        }
        for (const m of v.matchAll(/(?:rgba?\(\s*|^\s*)(\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3})/g)) {
            const tr = m[1].replace(/\s+/g, '');
            if (!NEUTRAL.has(tr)) triplets.add(tr);
        }
    }
    if (hexes.size === 0) return null;
    const hex = [...hexes].map((h) => `${h}(?:[0-9a-f]{2})?(?![0-9a-f])`).join('|');
    const rgb = [...triplets].map((tr) => tr.split(',').join('\\s*,\\s*')).join('|');
    return new RegExp(`(?:${hex})|rgba?\\(\\s*(?:${rgb})\\b`, 'gi');
}

/** A line naming a terminal's ANSI colour: that is the colour called so, not a theme's. */
const ANSI_LINE = /^\s*['"]?(?:bright)?(?:black|red|green|yellow|blue|magenta|cyan|white)['"]?\s*:/i;

/** Hard-coded Bootstrap defaults in one file's text, each with its line; a var(--x, #...) fallback is skipped. */
export function hardCodedDefaults(text, palette = null) {
    const t = withoutComments(text).replace(/var\(\s*--[\w-]+\s*,[^()]*(?:\([^()]*\)[^()]*)*\)/g, (m) => m.replace(/[^\n]/g, ' '));
    const out = [];
    const lines = t.split('\n');
    const seen = new Set();
    for (const [kind, re] of [['blue', BLUE], ['Bootstrap default', palette]].filter(([, r]) => r)) {
        for (const m of t.matchAll(new RegExp(re.source, 'gi'))) {
            if (seen.has(m.index)) continue;
            seen.add(m.index);
            const line = t.slice(0, m.index).split('\n').length;
            if (ANSI_LINE.test(lines[line - 1])) continue;
            out.push({ text: m[0], line, index: m.index, kind });
        }
    }
    return out.sort((a, b) => a.index - b.index).map(({ text: tx, line, kind }) => ({ text: tx, line, kind }));
}

/** The first version's name for (a), kept for its callers: the blues only. */
export const hardCodedBlues = (text) => hardCodedDefaults(text, null);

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

const classesOf = (selector) => [...selector.replace(/:not\([^()]*\)/g, '').matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]);

/** A selector with no class: a plain element's (`a`, `a:hover`, `pre code`, `mark`). */
const isElementSelector = (s) => !/\.|^:root|\[data-bs-theme/.test(s) && /^[a-z][a-z0-9]*\b/.test(s);

/**
 * Whether a Bootstrap selector applies here: no dark-theme scope, and every class it needs is used. Element selectors
 * always apply.
 */
const applies = (s, used) => !s.includes('[data-bs-theme') && !/^:root/.test(s) && classesOf(s).every((c) => used.has(c));

/** Shorthands whose value sets the longhand's colour. */
const SHORTHAND = {
    'border-color': ['border'], 'border-top-color': ['border', 'border-top', 'border-color'],
    'border-bottom-color': ['border', 'border-bottom', 'border-color'], 'background-color': ['background'],
    'outline-color': ['outline'],
};

/** Whether a value written in styles.scss is a theme value: a token, another --bs-* variable, or no colour at all. */
const themeValue = (v) => /var\(--cms-|var\(--bs-/.test(v) || /^(none|transparent|inherit|currentcolor|unset|initial)\b/i.test(v);

const namesClass = (s, target) => new RegExp(`${target.replace(/[.[\]()]/g, '\\$&')}(?![\\w-])`).test(s);

/** What a Bootstrap selector needs besides its first class: its other classes and its states (`:checked`, `:focus`). */
const qualifiers = (selector) => {
    const plain = selector.replace(/:not\([^()]*\)/g, '');
    return [...classesOf(selector).slice(1).map((c) => `.${c}`), ...[...plain.matchAll(/::?[a-z][\w-]*/g)].map((m) => m[0])];
};

/**
 * Whether styles.scss sets this property, with a theme value, in a rule whose selector names one of `targets` (a
 * class anywhere in it; `:root` or an element selector as the whole selector) and also each of `alsoNamed`: Bootstrap's
 * `.form-control.is-invalid` is mapped by a rule naming both classes, not by one for `.form-control` alone, and its
 * `.form-check-input:indeterminate` by a rule naming that state, not by one for `:checked`.
 */
function setIn(styles, targets, prop, alsoNamed = []) {
    const props = [prop, ...(SHORTHAND[prop] ?? [])];
    const names = (s, target) => (target === ':root' || /^[a-z]/.test(target) ? s === target
        : namesClass(s, target) && alsoNamed.every((q) => namesClass(s, q)));
    return styles.some((r) => r.selectors.some((s) => targets.some((t) => names(s, t)))
        && r.decls.some((d) => props.includes(d.prop) && themeValue(d.value)));
}

/**
 * The verdict, from Bootstrap's CSS, the admin's styles.scss and the classes the admin uses. Returns the FOUND lines
 * for rule (c) and what it read.
 */
export function unmapped(bootstrapCss, stylesScss, used) {
    const rules = cssRules(bootstrapCss);
    const root = rootVariables(rules);
    const styles = scssRules(stylesScss);
    const found = [];

    // A root variable is mapped when styles.scss sets it on :root, or when it holds no literal and every colour
    // variable it reads is mapped.
    const rootMapped = (name, seen = new Set()) => {
        if (setIn(styles, [':root'], name)) return true;
        const v = root.get(name);
        if (v === undefined || seen.has(name)) return true;
        seen.add(name);
        if (hasColourLiteral(v)) return false;
        return varsRead(v).filter((n) => colourValued(n, root)).every((n) => rootMapped(n, seen));
    };
    const unmappedRootVars = (value) => varsRead(value).filter((n) => colourValued(n, root) && !rootMapped(n));

    // The applying rules, each selector on its own.
    const applying = [];
    for (const r of rules) for (const s of r.selectors) if (applies(s, used)) applying.push({ selector: s, decls: r.decls });

    const targetsOf = (selector) => {
        if (isElementSelector(selector)) return [selector];
        const first = classesOf(selector)[0];
        const by = MAPPED_BY[first];
        return [...new Set([`.${first}`, ...(by === undefined ? [] : [].concat(by))])];
    };
    // Whether the theme gives this Bootstrap selector's property a value of its own.
    const mappedAt = (selector, prop) => setIn(styles, targetsOf(selector), prop, isElementSelector(selector) ? [] : qualifiers(selector));

    // Live variables: read by a real property the theme does not replace, or by a live variable's declaration that
    // the theme does not replace.
    const live = new Set();
    const declaredOn = new Map();
    for (const a of applying) {
        for (const d of a.decls) {
            if (!d.prop.startsWith('--')) { if (!mappedAt(a.selector, d.prop)) varsRead(d.value).forEach((n) => live.add(n)); }
            else (declaredOn.get(d.prop) ?? declaredOn.set(d.prop, []).get(d.prop)).push({ ...a, decl: d });
        }
    }
    for (let grew = true; grew;) {
        grew = false;
        for (const [name, decls] of declaredOn) {
            if (!live.has(name)) continue;
            for (const a of decls) {
                if (mappedAt(a.selector, name)) continue;
                for (const n of varsRead(a.decl.value)) if (!live.has(n)) { live.add(n); grew = true; }
            }
        }
    }

    // c1: the plain elements.
    let elementVars = 0;
    for (const a of applying.filter((x) => isElementSelector(x.selector))) {
        for (const d of a.decls) {
            if (d.prop.startsWith('--') && !live.has(d.prop)) continue;
            const reads = varsRead(d.value).filter((n) => colourValued(n, root));
            elementVars += reads.length;
            const bad = reads.filter((n) => !rootMapped(n));
            if (bad.length && !mappedAt(a.selector, d.prop)) {
                for (const n of bad) found.push(`element ${a.selector} { ${d.prop} } reads ${n} (Bootstrap's ${root.get(n)}); styles.scss sets no theme value for it on :root`);
            }
            if (hasColourLiteral(d.value) && !mappedAt(a.selector, d.prop)) {
                found.push(`element ${a.selector} { ${d.prop}: ${d.value} } carries Bootstrap's colour; styles.scss gives it no theme value`);
            }
        }
    }

    // c2: the components used here.
    const components = new Set();
    for (const a of applying.filter((x) => !isElementSelector(x.selector))) {
        const first = classesOf(a.selector)[0];
        if (first === undefined) continue;
        for (const d of a.decls) {
            if (d.prop.startsWith('--') && !live.has(d.prop)) continue;
            const literal = hasColourLiteral(d.value);
            const reads = unmappedRootVars(d.value);
            if (!literal && reads.length === 0) continue;
            components.add(first);
            if (MAPPED_BY[first] === undefined) {
                found.push(`.${first} carries a Bootstrap default colour (${a.selector} { ${d.prop}: ${d.value} }) and is not known here; give it the theme's colour in styles.scss and name it in MAPPED_BY`);
                continue;
            }
            if (mappedAt(a.selector, d.prop)) continue;
            const what = literal ? d.value : `${reads.join(', ')} (Bootstrap's ${reads.map((n) => root.get(n)).join(', ')})`;
            found.push(`.${first}: ${a.selector} { ${d.prop} } carries ${what}; styles.scss gives ${targetsOf(a.selector).join(' or ')} no theme value for ${d.prop}`);
        }
    }
    return { found: [...new Set(found)], rootVars: root.size, elementVars, components: components.size, palette: paletteLiterals(root) };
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
    const found = [];
    const used = new Map();
    const bootstrapRoot = rootVariables(cssRules(bootstrapCss));
    const palette = paletteLiterals(bootstrapRoot);
    if (palette === null) { console.log("UNEVALUABLE -- no colour read from Bootstrap's :root, [data-bs-theme=light] block"); return 2; }
    for (const f of files) {
        const text = readFileSync(f, 'utf8');
        const rel = relative(ROOT, f);
        for (const b of hardCodedDefaults(text, palette)) found.push(`${rel}:${b.line}: hard-coded ${b.kind} ${b.text}; use the token that means it`);
        for (const c of classesUsed(text)) {
            if (DEFAULT_CLASSES.includes(c)) found.push(`${rel}: class ${c} is only a Bootstrap default colour; use the kit's button, link or badge`);
            if (!used.has(c)) used.set(c, rel);
        }
    }
    const result = unmapped(bootstrapCss, readFileSync(join(src, 'styles.scss'), 'utf8'), new Set(used.keys()));
    found.push(...result.found);
    if (found.length) {
        console.log('FOUND -- Bootstrap default colours the theme has not overridden:');
        for (const f of found) console.log(`  ${f}`);
        return 1;
    }
    console.log(`CLEAR -- no Bootstrap default colour in ${files.length} files; ${result.elementVars} colour variable read(s) by Bootstrap's element rules`
        + ` and ${result.components} Bootstrap component(s) that carry a default colour are mapped (${result.rootVars} root variables read)`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
