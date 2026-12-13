// A card on a detail page is the shared card component, app-detail-card, which holds the card's look once.
//
// WHAT IT READS: every component of the admin (specs left out) whose template draws the card's parts by class name
// (class="card__head", "card__title" or "card__body"), its templateUrl and styleUrl(s) files read beside it.
// FOUND, always: a file that draws those parts but does not style them itself. A component's styles reach only its own
// template, so a card drawn by repeating another component's class names is unframed: a bare heading and a count on a
// line of its own (the section page's Other hosts, robots.txt and External scripts and styles cards, 2026-12-13).
// FOUND: a file that draws and styles its own card and is not listed in HAND_DRAWN. The list names the pages that
// still draw their own, and may only shrink: one that moves onto app-detail-card is taken off it.
// EXIT: 0 CLEAR; 1 FOUND, each file named.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'src', 'app');

/** The card component itself: it draws and styles the parts, for everyone. */
const COMPONENT = 'shared/detail-card.component.ts';

/** The pages that still draw and style a card of their own, to move onto app-detail-card. Never added to. */
export const HAND_DRAWN = [
    'features/call/call-record-detail.page.ts',
    'features/calendars/calendar-shares-card.component.ts',
    'features/cockpit/cockpit-detail.page.ts',
    'features/cockpit/cockpit-report.page.ts',
    'features/cockpit/cockpit-timing.page.ts',
    'features/contacts/contact-detail.page.ts',
    'features/leads/lead-detail.page.ts',
    'features/routing-inspector/routing-inspector-steps.component.ts',
    'features/schedules/schedule-detail.page.ts',
    'features/sections/site-members.page.ts',
];

const DRAWS = /class=["'][^"']*(?<![\w-])card__(head|title|body)(?![\w-])/;
const STYLES = /\.card__(head|title|body)(?![\w-])[^{}]*\{/;

/** Whether a source draws the card's parts, and whether it styles them. */
export function cardUse(source) {
    return { draws: DRAWS.test(source), styles: STYLES.test(source) };
}

/** A component's source with the template and style files it names (templateUrl, styleUrl, styleUrls) read beside it. */
export function withFiles(path, source) {
    const names = [];
    const template = /templateUrl:\s*['"]([^'"]+)['"]/.exec(source);
    if (template) names.push(template[1]);
    const style = /styleUrl:\s*['"]([^'"]+)['"]/.exec(source);
    if (style) names.push(style[1]);
    const styles = /styleUrls:\s*\[([^\]]*)\]/.exec(source);
    if (styles) for (const m of styles[1].matchAll(/['"]([^'"]+)['"]/g)) names.push(m[1]);
    let all = source;
    for (const name of names) {
        try {
            all += '\n' + readFileSync(resolve(dirname(path), name), 'utf8');
        } catch {
            // A file it names that is not there adds nothing.
        }
    }
    return all;
}

function* sources(dir) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) yield* sources(path);
        else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) yield path;
    }
}

export function cardFindings(app = APP, handDrawn = HAND_DRAWN) {
    const found = [];
    const drawing = new Set();
    for (const path of sources(app)) {
        const key = relative(app, path).split(sep).join('/');
        if (key === COMPONENT) continue;
        const { draws, styles } = cardUse(withFiles(path, readFileSync(path, 'utf8')));
        if (!draws) continue;
        drawing.add(key);
        if (!styles) {
            found.push(`${key}: draws a card's parts without styling them, so the card is unframed; use <app-detail-card>`);
        } else if (!handDrawn.includes(key)) {
            found.push(`${key}: draws a card of its own; use <app-detail-card>`);
        }
    }
    for (const key of handDrawn) {
        if (!drawing.has(key)) found.push(`${key}: listed in HAND_DRAWN but draws no card of its own now; take it off`);
    }
    return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const found = cardFindings();
    if (found.length === 0) {
        console.log(`CLEAR -- every detail card is app-detail-card, ${HAND_DRAWN.length} page(s) still drawing their own (listed)`);
        process.exit(0);
    }
    console.error(`FOUND -- ${found.length} card(s):`);
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
}
