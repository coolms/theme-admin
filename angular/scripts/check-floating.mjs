/**
 * Every floating element in the admin goes through the kit's FloatingMenus service.
 *
 * The rule: a dropdown, menu, picker's results, emoji bar or date picker renders in the CDK overlay
 * layer against the element that opened it, and only one is open in the whole app at a time. The one-at-a-time part
 * lives in one place, ui-angular's FloatingMenus: a floating element claims it while open, and opening another closes
 * it. A floating element that does not claim it can stay open beside another one, the bug Chat's emoji bar showed.
 *
 * A source file floats when it opens a CDK overlay (cdkConnectedOverlay, Overlay.create) or draws a menu or listbox
 * (role="menu" / role="listbox") in its template. Such a file must use FloatingMenus, unless it is listed below:
 *   - REGISTERED_ELSEWHERE: the claim is made by another file (a component drawn by a service that claims);
 *   - INLINE: its menu or listbox is part of the layout, not over it (a list of files in a dialog's body);
 *   - EXPLAINS: a tip drawn over the element it explains (a disabled item's reason): it never claims, because claiming
 *     closes the open floating element, and the element it explains is often an item of an open menu.
 * Each entry says why. A listed file that no longer floats, or that now uses FloatingMenus, fails too: the list
 * only shrinks with the code.
 *
 * Scanned: the admin's src/app and the sibling packages' src/ (not specs).
 *
 * Run: npm run lint:floating
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ADMIN = join(HERE, '..');
const PACKAGES = join(HERE, '..', '..', '..');
const ROOTS = [
    join(ADMIN, 'src', 'app'),
    ...['ui-angular', 'core-angular', 'editor-angular', 'dtmpl-angular', 'sheet-editor-angular', 'image-editor-angular']
        .map((p) => join(PACKAGES, p, 'src')),
];

/** path (relative to the packages directory) -> why the claim is made elsewhere. */
const REGISTERED_ELSEWHERE = {
    'core-angular/src/context-menu/context-menu.component.ts': 'drawn from ContextMenuService, which claims while a menu is set',
    'ui-angular/src/context-menu/context-menu.component.ts': 'drawn from ContextMenuService, which claims while a menu is set',
};

/** path (relative to the packages directory) -> why its menu or listbox is not floating. */
const INLINE = {
    'theme-admin/angular/src/app/features/document-widget/document-picker.component.ts': 'the templates listbox is the dialog body, scrolling in place',
    'theme-admin/angular/src/app/features/documents/explorer/new-document-dialog.component.ts': 'the templates listbox is in the dialog body, in a bounded box of its own over eight',
    'ui-angular/src/ui/dual-listbox/cms-dual-listbox.component.ts': 'its two listboxes are in the layout, each a fixed-height box of its own that scrolls',
    'ui-angular/src/ui/file-picker/cms-file-picker.component.ts': 'the files listbox is the picker body, scrolling in place',
};

/** path (relative to the packages directory) -> what the tip explains, and why it must not close a menu. */
const EXPLAINS = {
    'ui-angular/src/ui/disabled-reason.directive.ts': 'the reason a disabled control is off, drawn over it; often an item of an open menu, which a claim would close',
};

const FLOATS = [
    [/cdkConnectedOverlay/, 'opens a CDK overlay'],
    [/[Oo]verlay\.create\(/, 'creates a CDK overlay'],
    [/role="(menu|listbox)"/, 'draws a menu or listbox'],
];

function sources(dir) {
    if (!existsSync(dir)) return [];
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (name !== 'node_modules') out.push(...sources(p));
        } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
            out.push(p);
        }
    }
    return out;
}

const problems = [];
let floating = 0;
const seen = new Set();
for (const file of ROOTS.flatMap(sources)) {
    const rel = relative(PACKAGES, file).split('\\').join('/');
    const text = readFileSync(file, 'utf-8');
    const why = FLOATS.filter(([re]) => re.test(text)).map(([, w]) => w);
    const listed = REGISTERED_ELSEWHERE[rel] ?? INLINE[rel] ?? EXPLAINS[rel];
    if (listed !== undefined) seen.add(rel);
    if (why.length === 0) {
        if (listed !== undefined) problems.push(`${rel}: listed, but no longer floats: take it off the list`);
        continue;
    }
    floating++;
    const claims = /\bFloatingMenus\b/.test(text);
    if (claims && listed !== undefined) problems.push(`${rel}: uses FloatingMenus and is listed: take it off the list`);
    if (!claims && listed === undefined) problems.push(`${rel}: ${why.join(', ')}, without FloatingMenus`);
}
for (const rel of [...Object.keys(REGISTERED_ELSEWHERE), ...Object.keys(INLINE), ...Object.keys(EXPLAINS)]) {
    if (!seen.has(rel)) problems.push(`${rel}: listed, but not found`);
}

if (problems.length > 0) {
    console.error(`FOUND -- ${problems.length} floating element file(s) outside the FloatingMenus rule:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
}
console.log(`CLEAR -- ${floating} file(s) with floating elements, each through FloatingMenus or listed with its reason`);
