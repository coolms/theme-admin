// The unthemed-blue check on small inputs: each rule's case, and its controls.
// Run: node --test scripts/check-unthemed-blue.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { blueComponents, classesUsed, hardCodedBlues } from './check-unthemed-blue.mjs';

test('a hard-coded blue is found, as hex or rgb', () => {
    assert.deepEqual(hardCodedBlues('.a { background: #0d6efd; }').map((b) => b.text), ['#0d6efd']);
    assert.deepEqual(hardCodedBlues('.a { color: rgba(37, 99, 235, .2); }').map((b) => b.text), ['rgba(37, 99, 235']);
    assert.deepEqual(hardCodedBlues("const S = { stroke: '#2563EB' };").map((b) => b.line), [1]);
});

test('a token fallback, a comment and an ANSI palette blue are not', () => {
    assert.deepEqual(hardCodedBlues('.a { color: var(--cms-primary, #2563eb); }'), []);
    assert.deepEqual(hardCodedBlues('.a { box-shadow: 0 0 0 1px var(--cms-x, rgba(37, 99, 235, .3)); }'), []);
    assert.deepEqual(hardCodedBlues('// was #0d6efd before\n/* and #2563eb */'), []);
    assert.deepEqual(hardCodedBlues("const ANSI = {\n    blue:       '#1d4ed8',\n};"), []);
});

test('reads class lists, static and bound, and not other words', () => {
    const tpl = '<button class="btn btn-link p-0">x</button><div [class]="\'progress \' + x"></div><i [class.nav-link]="on"></i>'
        + '<p>a btn-link in prose</p>';
    const used = classesUsed(tpl);
    assert.ok(used.has('btn-link') && used.has('progress') && used.has('nav-link'));
    assert.ok(!used.has('prose'));
});

test("the kit's cms-btn-primary is not Bootstrap's btn-primary", () => {
    const used = classesUsed('<button class="cms-btn cms-btn-primary">Save</button>');
    assert.ok(used.has('cms-btn-primary') && !used.has('btn-primary'));
});

test("finds the components whose own rules carry Bootstrap's blue", () => {
    const css = '.progress{--bs-progress-bar-bg:#0d6efd}.card{color:#212529}.dropdown-menu .active{background:#0d6efd}';
    assert.deepEqual([...blueComponents(css)].sort(), ['dropdown-menu', 'progress']);
});
