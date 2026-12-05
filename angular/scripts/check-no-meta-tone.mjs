#!/usr/bin/env node
// No meta tone (decided 2026-12-03): each colour has one meaning, and the purple "meta" family is not one of them.
// FOUND on any use of --cms-meta, --cms-meta-subtle or --cms-meta-text in the code or styles under src/ (the generated
// token file is left out: it carries what design-tokens defines until the token itself is removed there).
//
// Exit: 0 CLEAR, 1 FOUND, 2 UNEVALUABLE (no source read).
// Run:  node scripts/check-no-meta-tone.mjs [--root <a folder holding src/>]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A use of the meta tokens, not of a token that merely has meta in its name (--cms-font-size-meta). */
export const META = /--cms-meta(-subtle|-text)?(?![\w-])/g;

export function uses(text) {
    const out = [];
    for (const m of text.matchAll(META)) out.push({ token: m[0], line: text.slice(0, m.index).split('\n').length });
    return out;
}

function sources(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { out.push(...sources(p)); continue; }
        if (name === 'tokens.generated.scss' || name.endsWith('.spec.ts')) continue;
        if (/\.(ts|html|scss|css)$/.test(name)) out.push(p);
    }
    return out;
}

function main(argv) {
    const r = argv.indexOf('--root');
    const root = r !== -1 ? resolve(argv[r + 1]) : join(dirname(fileURLToPath(import.meta.url)), '..');
    const files = sources(join(root, 'src'));
    if (files.length === 0) { console.log('UNEVALUABLE -- no source read under src/'); return 2; }
    const found = [];
    for (const f of files) for (const u of uses(readFileSync(f, 'utf8'))) found.push(`${relative(root, f)}:${u.line}: ${u.token}`);
    if (found.length) {
        console.log('FOUND -- the meta tone is gone; a kind or label is the neutral chip, "you" the accent tint, a held call the warning tone:');
        for (const f of found) console.log(`  ${f}`);
        return 1;
    }
    console.log(`CLEAR -- no meta tone in ${files.length} files`);
    return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
