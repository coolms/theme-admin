// The sentence-case check: a label in Title Case is found; sentence case, names, acronyms, bracketed keys and a new
// part after a colon or an arrow are not; a templateUrl file is read beside its component.
// Run: node --test scripts/check-sentence-case.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { labelFindings, titleCased, withTemplate } from './check-sentence-case.mjs';

test('a label in Title Case is found', () => {
    assert.equal(titleCased('Navigation Trees'), true);
    assert.equal(titleCased('Upload Template'), true);
    assert.equal(titleCased('Handler / Payload'), true);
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
