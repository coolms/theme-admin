// The dialog-shell check: a dialog off the shell and not listed is found, a listed one now on the shell is found, and
// a dialog on the shell (app-modal, or .cms-dialog with a body) is not.
// Run: node --test scripts/check-dialog-shell.test.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { dialogShellFindings, onShell, openedAsDialog, withTemplate } from './check-dialog-shell.mjs';

test('a dialog is a component that injects DialogRef or DIALOG_DATA', () => {
    assert.equal(openedAsDialog('private readonly ref = inject(DialogRef);'), true);
    assert.equal(openedAsDialog('readonly data = inject<NewData>(DIALOG_DATA);'), true);
    assert.equal(openedAsDialog('readonly dialog = inject(Dialog);'), false);
});

test('the shell is app-modal, or .cms-dialog with a body', () => {
    assert.equal(onShell('<app-modal title="New">'), true);
    assert.equal(onShell('<div class="cms-dialog"><div class="cms-dialog-body">'), true);
    assert.equal(onShell('<div class="cms-dialog wide"><div class="cms-dialog-body x">'), true);
    assert.equal(onShell('<div class="cms-dialog">no body</div>'), false);
    assert.equal(onShell('<div class="my-own-frame">'), false);
});

test('cms-dialog anywhere in a class value, in either quotes, or bound; the body only in a class value', () => {
    assert.equal(onShell('<div class="wide cms-dialog"><div class="cms-dialog-body">'), true);
    assert.equal(onShell("<div class='cms-dialog'><div class='x cms-dialog-body'>"), true);
    assert.equal(onShell('<div [class.cms-dialog]="true"><div class="cms-dialog-body">'), true);
    assert.equal(onShell('<div class="cms-dialog-body">'), false, 'a body is not the dialog');
    assert.equal(onShell('<div class="cms-dialog"><!-- no cms-dialog-body here --></div>'), false, 'a comment is no body');
    assert.equal(onShell('<div class="cms-dialogs"><div class="cms-dialog-body">'), false);
});

test('a templateUrl file is read beside the component', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dialog-shell-url-'));
    try {
        const component = join(dir, 'x.component.ts');
        writeFileSync(join(dir, 'x.component.html'), '<div class="cms-dialog"><div class="cms-dialog-body">');
        const source = "templateUrl: './x.component.html'";
        assert.equal(onShell(withTemplate(component, source)), true);
        assert.equal(onShell(withTemplate(component, "templateUrl: './missing.html'")), false);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a new dialog off the shell is found; a listed one is not; a listed one on the shell or gone is found', () => {
    const app = mkdtempSync(join(tmpdir(), 'dialog-shell-'));
    try {
        mkdirSync(join(app, 'features'), { recursive: true });
        const dialog = (frame) => `const ref = inject(DialogRef);\nconst template = \`${frame}\`;`;
        writeFileSync(join(app, 'features', 'new-own.component.ts'), dialog('<div class="mine">'));
        writeFileSync(join(app, 'features', 'listed-own.component.ts'), dialog('<div class="mine">'));
        writeFileSync(join(app, 'features', 'moved.component.ts'), dialog('<app-modal title="x">'));
        writeFileSync(join(app, 'features', 'fine.component.ts'), dialog('<div class="cms-dialog"><div class="cms-dialog-body">'));
        writeFileSync(join(app, 'features', 'fine.component.spec.ts'), dialog('<div class="mine">'));
        const found = dialogShellFindings(app, {
            'features/listed-own.component.ts': 'why',
            'features/moved.component.ts': 'why',
            'features/gone.component.ts': 'why',
        });
        assert.deepEqual(found.map((f) => f.split(':')[0]).sort(), [
            'features/gone.component.ts',
            'features/moved.component.ts',
            'features/new-own.component.ts',
        ]);
    } finally {
        rmSync(app, { recursive: true, force: true });
    }
});
