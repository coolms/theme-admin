// Every dialog is on the dialog shell: no taller than the screen, its header and its buttons in place, its body the
// one part that scrolls (the rule in styles.scss on .cms-dialog, and the kit's app-modal, which keeps it too).
//
// WHAT IT READS: every component of the admin that a dialog opens (it injects DialogRef or DIALOG_DATA). Specs are
// left out.
// ON THE SHELL: its template (inline, or the templateUrl file beside it) uses <app-modal>, or draws cms-dialog in a
// class value or a [class.cms-dialog] binding, with cms-dialog-body in a class value.
// OWN MARKUP: the dialogs listed in OWN_MARKUP, each with why. The list may only shrink: a dialog that moves onto the
// shell is taken off it, and a new dialog is on the shell.
// EXIT: 0 CLEAR; 1 FOUND, each file named: a dialog off the shell and not listed, or one listed that is on the shell.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'src', 'app');

/** The dialogs that draw their own frame today, and why. Taken off as each moves onto the shell; never added to. */
export const OWN_MARKUP = {
    'features/content/page-editor.component.ts': 'a full-window editor',
    'features/designer/designer-editor-dialog.component.ts': 'a full-window editor',
    'features/documents/generation-wizard/cms-document-generation-wizard.component.ts': 'the kit wizard frame',
    'features/link/link-picker-host.component.ts': 'hosts the kit picker, which has its own frame',
    'features/media/media-picker-host.component.ts': 'hosts the kit picker, which has its own frame',
    'features/email/attachment-image-preview.component.ts': 'an image shown at its own size',
    'features/media/collection-permissions.component.ts': 'to move onto the shell',
    'features/media/media-permissions.component.ts': 'to move onto the shell',
    'features/documents/explorer/template-conflict-dialog.component.ts': 'to move onto the shell',
    'features/vfs/dialogs/vfs-resource-meta-dialog.component.ts': 'to move onto the shell',
    'features/email/mailbox-settings-dialog.component.ts': 'to move onto the shell',
};

const OPENED_AS_DIALOG = /inject(?:<[^>]*>)?\(\s*(?:DialogRef|DIALOG_DATA)\b/;

/** A class value, in either quotes, holding the class: "wide cms-dialog", 'cms-dialog'. Not cms-dialog-body for cms-dialog. */
const inClassValue = (name) => new RegExp(`class=["'][^"']*(?<![\\w-])${name}(?![\\w-])[^"']*["']`);
const DIALOG_CLASS = inClassValue('cms-dialog');
const DIALOG_BINDING = /\[class\.cms-dialog\]=/;
const BODY_CLASS = inClassValue('cms-dialog-body');

/** Whether a component's template draws the dialog shell. */
export function onShell(source) {
    return /<app-modal[\s>]/.test(source)
        || ((DIALOG_CLASS.test(source) || DIALOG_BINDING.test(source)) && BODY_CLASS.test(source));
}

/** A component's source with its templateUrl file, when it has one, read beside it. */
export function withTemplate(path, source) {
    const url = /templateUrl:\s*['"]([^'"]+)['"]/.exec(source);
    if (!url) return source;
    try {
        return source + '\n' + readFileSync(resolve(dirname(path), url[1]), 'utf8');
    } catch {
        return source;
    }
}

/** Whether a component's source is one a dialog opens. */
export function openedAsDialog(source) {
    return OPENED_AS_DIALOG.test(source);
}

function* sources(dir) {
    for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
            yield* sources(path);
        } else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) {
            yield path;
        }
    }
}

/** The findings: a dialog off the shell and not listed, a listed one now on the shell, a listed one that is gone. */
export function dialogShellFindings(app = APP, ownMarkup = OWN_MARKUP) {
    const found = [];
    const seen = new Set();
    for (const path of sources(app)) {
        const source = readFileSync(path, 'utf8');
        if (!openedAsDialog(source)) continue;
        const key = relative(app, path).split(sep).join('/');
        seen.add(key);
        const shell = onShell(withTemplate(path, source));
        if (!shell && !(key in ownMarkup)) {
            found.push(`${key}: a dialog off the dialog shell (use <app-modal>, or .cms-dialog with header, body, footer)`);
        } else if (shell && key in ownMarkup) {
            found.push(`${key}: on the shell now; take it off OWN_MARKUP in scripts/check-dialog-shell.mjs`);
        }
    }
    for (const key of Object.keys(ownMarkup)) {
        if (!seen.has(key)) found.push(`${key}: listed in OWN_MARKUP but no longer a dialog; take it off`);
    }

    return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const found = dialogShellFindings();
    if (found.length === 0) {
        console.log(`CLEAR -- every dialog is on the dialog shell, ${Object.keys(OWN_MARKUP).length} drawing their own (listed)`);
        process.exit(0);
    }
    console.error(`FOUND -- ${found.length} dialog(s):`);
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
}
