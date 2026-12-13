// The sentence-case check: a label in Title Case is found; sentence case, names, acronyms, bracketed keys and a new
// part after a colon or an arrow are not; a templateUrl file is read beside its component.
// Run: node --test scripts/check-sentence-case.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { labelFindings, NAMES, titleCased, withTemplate } from './check-sentence-case.mjs';

test('a label in Title Case is found', () => {
    assert.equal(titleCased('Navigation Trees'), true);
    assert.equal(titleCased('Upload Template'), true);
    assert.equal(titleCased('Handler / Payload'), true);
    // The word after a name is read, and a name inside a longer word is not taken for the name.
    assert.equal(titleCased('Workspace Settings'), true);
    assert.equal(titleCased('CoolMS Users'), true);
    assert.equal(titleCased('Google Fonts Library'), true);
    assert.equal(titleCased('Reset Words'), true);
});

test('sentence case, names, acronyms, bracketed keys and a new part are not', () => {
    assert.equal(titleCased('Navigation trees'), false);
    assert.equal(titleCased('File System'), false);
    assert.equal(titleCased('Browse Google Fonts'), false);
    assert.equal(titleCased('MCP tools'), false);
    assert.equal(titleCased('Send (Ctrl+Enter)'), false);
    assert.equal(titleCased('Centrifugo: Debug publish'), false);
    assert.equal(titleCased('Profile → Calls'), false);
});

test('it reads the attributes and the element text a person sees, on their lines', () => {
    const source = [
        '<app-detail-card title="Content Root" icon="folder">',
        '<button type="button">New Calendar</button>',
        '<h2>Members</h2>',
        '<input placeholder="Ada Lovelace" />',
    ].join('\n');
    assert.deepEqual(labelFindings(source), [[1, 'Content Root'], [2, 'New Calendar']]);
});

test('it reads a button\'s text after an icon, on its own line, and a bound literal', () => {
    const source = [
        '<button type="button"><i class="bi bi-plus"></i> New Page</button>',
        '<button type="button">',
        '    Save Changes',
        '</button>',
        '<button [title]="\'Content Root\'"></button>',
        '<button>{{ label }}</button>',
    ].join('\n');
    assert.deepEqual(labelFindings(source), [[1, 'New Page'], [3, 'Save Changes'], [5, 'Content Root']]);
});

test('it reads the labels of TypeScript objects, and a name long or short, wherever it stands in the list', () => {
    const source = [
        "const a = { id: 'new', label: 'New Folder' };",
        "const b = { title: 'Browse Google Fonts', tooltip: 'Gregorian Easter' };",
        "const c = { entityLabel: 'Site Section', actionLabel: 'Save changes' };",
    ].join('\n');
    assert.deepEqual(labelFindings(source), [[1, 'New Folder'], [3, 'Site Section']]);
});

test('the names are held longest first, so a long name is taken before a short one inside it', () => {
    assert.deepEqual(NAMES, [...NAMES].sort((a, b) => b.length - a.length));
});

test('a template file is read beside its component', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sentence-case-'));
    try {
        const component = join(dir, 'x.component.ts');
        writeFileSync(component, "@Component({ templateUrl: './x.component.html' })");
        writeFileSync(join(dir, 'x.component.html'), '<h3>Image Maps</h3>');
        assert.deepEqual(labelFindings(withTemplate(component)), [[2, 'Image Maps']]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
