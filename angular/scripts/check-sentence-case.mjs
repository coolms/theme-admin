// A label a person reads in the admin is written in sentence case: its first word capitalised, the rest not, names
// aside ("Navigation trees", not "Navigation Trees"; "File System" and "Google Fonts" are names). Read in every
// component's template (inline, or its templateUrl file): the title, label, aria-label, heading, actionLabel and
// entityLabel attributes, and the text of headings, buttons, table headers, legends, labels and summaries. A part in
// brackets (a key, a header name) is not read; a colon, an arrow or a full stop starts a new part, which may start with
// a capital.
// Three answers: 0 clear, 1 found (each label named with its file and line), 2 could not evaluate.
// Run: node scripts/check-sentence-case.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'src', 'app');

/** Words and phrases that are names: written as they are wherever they stand. */
export const NAMES = [
    'CoolMS', 'Workspace', 'Centrifugo', 'File System', 'Google Fonts', 'Google', 'Microsoft', 'Word', 'Excel', 'Office',
    'LiveKit', 'Asterisk', 'WebDAV', 'OAuth', 'Gmail', 'Markdown', 'Twig', 'Bootstrap', 'Away', 'Cc', 'Bcc',
    'Dynamic Chat',
];

const ATTR = /\b(?:title|label|aria-label|heading|actionLabel|entityLabel)\s*=\s*"([^"{}]{3,120})"/g;
const TEXT = /<(h[1-6]|button|th|legend|label|summary)\b[^>]*>\s*([^<{}]{3,120}?)\s*<\/\1>/g;

/**
 * Whether a label is written in Title Case: in any of its parts (split at a colon or an arrow, brackets dropped),
 * a word after the first starts with a capital and is neither a name nor all capitals (an acronym: URL, SMTP).
 */
export function titleCased(label) {
    let text = label.replace(/\([^)]*\)/g, ' ');
    for (const name of NAMES) {
        text = text.split(name).join(' ');
    }
    for (const part of text.split(/[:→]|\.\s/)) {
        const words = part.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
        if (words.slice(1).some(w => /^[A-Z]/.test(w) && w !== w.toUpperCase())) {
            return true;
        }
    }
    return false;
}

/** The labels a source holds that are written in Title Case: [line, label]. */
export function labelFindings(source) {
    const found = [];
    source.split('\n').forEach((line, i) => {
        for (const re of [ATTR, TEXT]) {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(line)) !== null) {
                const label = (m[2] ?? m[1]).trim();
                if (/^[A-Z]/.test(label) && titleCased(label)) {
                    found.push([i + 1, label]);
                }
            }
        }
    });
    return found;
}

/** A component's source with its templateUrl file beside it, when it has one. */
export function withTemplate(file) {
    const source = readFileSync(file, 'utf8');
    const url = /templateUrl\s*:\s*['"]([^'"]+)['"]/.exec(source)?.[1];
    if (!url) {
        return source;
    }
    const template = resolve(dirname(file), url);
    return existsSync(template) ? `${source}\n${readFileSync(template, 'utf8')}` : source;
}

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            walk(full, out);
        } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
            out.push(full);
        }
    }
    return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (!existsSync(APP)) {
        console.log(`UNEVALUABLE -- no ${APP} to read`);
        process.exit(2);
    }
    const found = [];
    for (const file of walk(APP)) {
        for (const [line, label] of labelFindings(withTemplate(file))) {
            found.push(`  ${relative(APP, file).split(sep).join('/')}:${line}  "${label}"`);
        }
    }
    if (found.length > 0) {
        console.log(`FOUND -- ${found.length} label(s) in Title Case; write them in sentence case (a name keeps its capitals):`);
        console.log(found.join('\n'));
        process.exit(1);
    }
    console.log('CLEAR -- every label read is in sentence case');
}
