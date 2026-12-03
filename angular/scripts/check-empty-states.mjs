#!/usr/bin/env node
// One empty state: the kit's <cms-state> (decided 2026-12-03).
//
// WHY. 152 empty states were hand-made, in nine looks: a muted paragraph at the top left, an icon and text centred left
// to right only, a dashed box, an info banner. The kit has one component for empty, loading, error and denied, in two
// sizes (page: a pane or a page; block: a section inside a card). This keeps a new hand-made one out.
//
// WHAT FAILS (FOUND), outside the grandfather list:
//  1. A class that names an empty state: `empty`, `empty-state`, `x__empty`, `x-empty` (a container's `--empty`
//     or `is-empty` modifier, which only lays out its children, is not one).
//  2. An `@empty { ... }` block of a `@for` that draws anything but a <cms-state>.
//  3. Text a person sees that says there is nothing: "No ... yet", "No ... found", "No ... match", "Nothing here",
//     "Nothing to show", "Nothing matches", "Empty directory", "This folder is empty" ... outside a <cms-state>.
//     An inline label or value (a menu item, a count) that says so stays on the grandfather list.
//
// THE GRANDFATHER LIST (scripts/check-empty-states.baseline.json) may only shrink: an entry no longer found is FOUND
// as stale, and with --base <git ref> an entry the base's list does not hold is FOUND as added.
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no template read).
// Run:  node scripts/check-empty-states.mjs [--base origin/develop] [--write-baseline] [--root <a folder holding src/>]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** A class that names an empty state. */
export function isEmptyClass(name) {
    if (name.includes('--empty') || name === 'is-empty') return false;
    return /^(empty|empty-state)$/.test(name) || /__empty(\b|$|[-_])/.test(name) || /^[\w-]*[a-z0-9]-empty$/.test(name);
}

/** Words that say there is nothing to show. */
export const NOTHING = /\b(no (results|matches|items|entries|data|actions available)\b|no [a-z][\w ,.'()-]{0,60}?\b(yet|found|match(es)?|defined|configured|declared|installed|registered|selected)\b|nothing (here|to show|matches|to add|left|yet)|empty (directory|folder|list)|this (folder|list) is empty)/i;

/** A template with every <cms-state ...> (and <app-empty-state ...>...</app-empty-state>) taken out. */
export function withoutKitStates(t) {
    return t.replace(/<cms-state\b(?:[^<>"']|"[^"]*"|'[^']*')*?\/>/g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/<cms-state\b[\s\S]*?<\/cms-state>/g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/<app-empty-state\b[\s\S]*?(\/>|<\/app-empty-state>)/g, (m) => m.replace(/[^\n]/g, ' '));
}

/** What breaks the rule in one template: each with its line. */
export function findings(template) {
    const blank = (m) => m.replace(/[^\n]/g, ' ');
    let t = template.replace(/<!--[\s\S]*?-->/g, blank).replace(/<style[\s\S]*?<\/style>/gi, blank).replace(/&nbsp;|&#160;/g, '      ');
    const out = [];
    const lineAt = (i) => t.slice(0, i).split('\n').length;
    // 2. @empty blocks.
    for (const m of t.matchAll(/@empty\s*\{/g)) {
        let depth = 1; let i = m.index + m[0].length;
        while (i < t.length && depth > 0) { if (t[i] === '{') depth++; else if (t[i] === '}') depth--; i++; }
        const body = t.slice(m.index + m[0].length, i - 1);
        const rest = withoutKitStates(body).replace(/\{\{[\s\S]*?\}\}/g, '')
            .replace(/@(else if|if|else|switch|case|default)\b(\s*\((?:[^()]|\([^()]*\))*\))?/g, '').replace(/[{}]/g, '')
            .replace(/<[^>]*>/g, '').trim();
        if (rest !== '' || (body.trim() !== '' && !/<cms-state\b/.test(body))) out.push({ what: '@empty draws something other than <cms-state>', line: lineAt(m.index) });
    }
    t = withoutKitStates(t);
    // 1. Classes: static, one bound class, and the quoted names inside [class] and [ngClass].
    for (const m of t.matchAll(/\bclass="([^"]*)"|\[class\.([\w-]+)\]|\[(?:class|ngClass|attr\.class)\]="([^"]*)"/g)) {
        const names = m[3] !== undefined ? [...m[3].matchAll(/'([^']*)'/g)].flatMap((q) => q[1].split(/\s+/)) : (m[1] ?? m[2]).split(/\s+/);
        for (const c of names) if (c && isEmptyClass(c)) out.push({ what: `class ${c}`, line: lineAt(m.index) });
    }
    // 3a. Quoted words inside an interpolation or a bound text property.
    for (const m of t.matchAll(/\{\{([\s\S]*?)\}\}|\[(?:textContent|innerText|innerHTML)\]="([^"]*)"|@let\s+\w+\s*=\s*([^;]*);/g)) {
        for (const q of (m[1] ?? m[2] ?? m[3]).matchAll(/'([^']*)'|"([^"]*)"/g)) {
            const v = (q[1] ?? q[2]).replace(/\s+/g, ' ').trim();
            if (NOTHING.test(v)) out.push({ what: `"${v.slice(0, 80)}"`, line: lineAt(m.index) });
        }
    }
    // 3. Words, between tags (interpolations, bindings and blocks left out).
    const text = t.replace(/\{\{[\s\S]*?\}\}/g, blank).replace(/<[a-zA-Z](?:[^<>"']|"[^"]*"|'[^']*')*>/g, blank)
        .replace(/<\/[a-zA-Z][^<>]*>/g, blank)
        .replace(/@(if|else if|else|for|switch|case|default|empty|defer|placeholder|loading|error|let)\b(\s*\((?:[^()]|\([^()]*\))*\))?[^{\n;]*[{;]?/g, blank).replace(/[{}]/g, ' ');
    // One text between two tags, its lines joined, so a phrase split over lines is read whole.
    for (const m of text.matchAll(/\S[\s\S]*?(?=\s{2,}\n|\n\s*\n|$)/g)) {
        const s = m[0].replace(/\s+/g, ' ').trim();
        if (s !== '' && NOTHING.test(s)) out.push({ what: `"${s.slice(0, 80)}"`, line: lineAt(m.index) });
    }
    return out;
}

function templates(src) {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) { walk(p); continue; }
            if (name.endsWith('.spec.ts') || /[\\/]ui[\\/]state[\\/]/.test(p)) continue;
            if (name.endsWith('.html')) out.push([p, readFileSync(p, 'utf8'), 0]);
            else if (name.endsWith('.ts')) {
                const code = readFileSync(p, 'utf8');
                for (const m of code.matchAll(/\btemplate:\s*`((?:[^`\\]|\\[\s\S])*)`/g)) {
                    out.push([p, m[1], code.slice(0, m.index + m[0].indexOf('`') + 1).split('\n').length - 1]);
                }
            }
        }
    };
    walk(src);
    return out;
}

function main(argv) {
    const r = argv.indexOf('--root');
    const root = r !== -1 ? resolve(argv[r + 1]) : join(HERE, '..');
    const src = join(root, 'src');
    const list = join(root, 'scripts', 'check-empty-states.baseline.json');
    const tpls = templates(src);
    if (tpls.length === 0) { console.log('UNEVALUABLE -- no template read under src/'); return 2; }
    const found = new Map();
    for (const [file, tpl, offset] of tpls) for (const f of findings(tpl)) found.set(`${relative(root, file)}\t${f.what}`, f.line + offset);
    if (argv.includes('--write-baseline')) {
        writeFileSync(list, JSON.stringify([...found.keys()].sort(), null, 1) + '\n');
        console.log(`baseline written: ${found.size} grandfathered`);
        return 0;
    }
    let baseline;
    try { baseline = JSON.parse(readFileSync(list, 'utf8')); } catch { console.log(`UNEVALUABLE -- ${relative(root, list)} unreadable`); return 2; }
    const held = new Set(baseline);
    const fresh = [...found.keys()].filter((k) => !held.has(k));
    const stale = baseline.filter((k) => !found.has(k));
    let added = [];
    let begins = false;
    const b = argv.indexOf('--base');
    if (b !== -1) {
        const base = argv[b + 1];
        const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        let inGit;
        try {
            git(['rev-parse', '--verify', `${base}^{commit}`]);
            inGit = relative(git(['rev-parse', '--show-toplevel']).trim(), list).split('\\').join('/');
        } catch {
            console.log(`UNEVALUABLE -- the base ${base} is not a commit here`);
            return 2;
        }
        try {
            git(['cat-file', '-e', `${base}:${inGit}`]);
        } catch {
            begins = true;
        }
        if (!begins) {
            let before;
            try { before = new Set(JSON.parse(git(['show', `${base}:${inGit}`]))); } catch {
                console.log(`UNEVALUABLE -- the grandfather list at ${base} could not be read`);
                return 2;
            }
            added = baseline.filter((k) => !before.has(k));
        }
    }
    if (fresh.length || stale.length || added.length) {
        console.log('FOUND -- an empty state not drawn by <cms-state>:');
        for (const k of fresh) { const [f, w] = k.split('\t'); console.log(`  ${f}:${found.get(k)}: ${w}; use <cms-state kind="empty" placement="page|block">`); }
        for (const k of stale) console.log(`  stale on the grandfather list (remove it): ${k.replace('\t', ': ')}`);
        for (const k of added) console.log(`  added to the grandfather list, which may only shrink: ${k.replace('\t', ': ')}`);
        return 1;
    }
    console.log(`CLEAR -- every empty state in ${tpls.length} templates is the kit's; ${baseline.length} grandfathered inline label(s)${begins ? ' (the list begins here)' : ''}`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
