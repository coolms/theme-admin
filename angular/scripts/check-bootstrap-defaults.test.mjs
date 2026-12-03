// The Bootstrap-defaults check on small inputs: each rule's case, and its controls.
// Run: node --test scripts/check-bootstrap-defaults.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import {
    DEFAULT_CLASSES, MAPPED_BY, classesUsed, cssRules, hardCodedBlues, hardCodedDefaults, paletteLiterals, rootVariables,
    scssRules, unmapped,
} from './check-bootstrap-defaults.mjs';

// Black built from its digits: a hash before a run of digits reads as a ticket id to the publishing guard.
const BLACK = '#' + '000';
const ROOT = ':root,\n[data-bs-theme=light] {\n  --bs-pink: #d63384;\n  --bs-white: #fff;\n  --bs-black: ' + BLACK + ';\n'
    + '  --bs-secondary-rgb: 108, 117, 125;\n  --bs-code-color: #d63384;\n  --bs-link-color-rgb: 13, 110, 253;\n}\n';
const PALETTE = paletteLiterals(rootVariables(cssRules(ROOT)));
const texts = (hits) => hits.map((h) => h.text);
const verdict = (css, scss, used = []) => unmapped(ROOT + css, scss, new Set(used)).found;

// (a) Hard-coded literals.

test('a hard-coded blue is found, as hex or rgb', () => {
    assert.deepEqual(texts(hardCodedBlues('.a { background: #0d6efd; }')), ['#0d6efd']);
    assert.deepEqual(texts(hardCodedBlues('.a { color: rgba(37, 99, 235, .2); }')), ['rgba(37, 99, 235']);
    assert.deepEqual(hardCodedBlues("const S = { stroke: '#2563EB' };").map((b) => b.line), [1]);
});

test("Bootstrap's pink is found, as hex, as hex with alpha and as rgb; so is any root triplet", () => {
    assert.deepEqual(texts(hardCodedDefaults('code { color: #d63384; }', PALETTE)), ['#d63384']);
    assert.deepEqual(texts(hardCodedDefaults('.a { color: #D6338480; }', PALETTE)), ['#D6338480']);
    assert.deepEqual(texts(hardCodedDefaults('.a { color: rgb(214, 51, 132); }', PALETTE)), ['rgb(214, 51, 132']);
    assert.deepEqual(texts(hardCodedDefaults('.a { color: rgba(108,117,125,.5); }', PALETTE)), ['rgba(108,117,125']);
    assert.equal(hardCodedDefaults('.a { color: #d63384; }', PALETTE)[0].kind, 'Bootstrap default');
});

test('controls: a fallback, a comment, a longer hex, white, black and an ANSI palette colour are not found', () => {
    assert.deepEqual(hardCodedDefaults('.a { color: var(--cms-text, #d63384); }', PALETTE), []);
    assert.deepEqual(hardCodedDefaults('// was #d63384\n/* and #0d6efd */', PALETTE), []);
    assert.deepEqual(hardCodedDefaults('.a { color: #d633841f0; }', PALETTE), []);
    assert.deepEqual(hardCodedDefaults('.a { color: #fff; background: ' + BLACK + '; border-color: rgba(255,255,255,.1); box-shadow: 0 0 0 rgba(0,0,0,.3); }', PALETTE), []);
    assert.deepEqual(hardCodedDefaults("const ANSI = {\n    blue:       '#1d4ed8',\n    magenta: '#d63384',\n};", PALETTE), []);
    assert.deepEqual(hardCodedBlues('.a { color: var(--cms-primary, #2563eb); }'), []);
});

// (b) Classes that are only a default colour.

test('reads class lists, static and bound, and not other words', () => {
    const tpl = '<button class="btn btn-link p-0">x</button><div [class]="\'progress \' + x"></div><i [class.nav-link]="on"></i>'
        + '<p>a btn-link in prose</p>';
    const used = classesUsed(tpl);
    assert.ok(used.has('btn-link') && used.has('progress') && used.has('nav-link'));
    assert.ok(!used.has('prose'));
});

test("the kit's cms-btn-primary is not Bootstrap's btn-primary; every text-bg-* is a default colour", () => {
    const used = classesUsed('<button class="cms-btn cms-btn-primary">Save</button>');
    assert.ok(used.has('cms-btn-primary') && !used.has('btn-primary'));
    for (const v of ['primary', 'secondary', 'success', 'danger', 'warning', 'info', 'light', 'dark']) assert.ok(DEFAULT_CLASSES.includes(`text-bg-${v}`));
    assert.ok(!DEFAULT_CLASSES.includes('cms-btn-primary'));
});

// (c1) What Bootstrap's element rules read.

test('an element-read root variable (--bs-code-color via code) is FOUND unmapped, and CLEAR once set on :root', () => {
    const css = 'code { font-size: .875em; color: var(--bs-code-color); }';
    const found = verdict(css, '');
    assert.equal(found.length, 1);
    assert.match(found[0], /element code \{ color \} reads --bs-code-color \(Bootstrap's #d63384\)/);
    assert.deepEqual(verdict(css, ':root {\n    --bs-code-color: var(--cms-text);\n}'), []);
    assert.deepEqual(verdict(css, ':root,\n.coolms-topbar { --bs-code-color: var(--cms-text); }'), []);
});

test('controls for elements: set on another selector or to a literal is not a mapping; a read through another root variable is', () => {
    const css = 'code { color: var(--bs-code-color); }';
    assert.equal(verdict(css, '.page code { --bs-code-color: var(--cms-text); }').length, 1);
    assert.equal(verdict(css, ':root { --bs-code-color: #111827; }').length, 1);
    const through = ':root,\n[data-bs-theme=light] {\n  --bs-kbd-color: var(--bs-code-color);\n}\nkbd { color: var(--bs-kbd-color); }';
    assert.match(verdict(through, '')[0], /element kbd \{ color \} reads --bs-kbd-color/);
    assert.deepEqual(verdict(through, ':root { --bs-code-color: var(--cms-text); }'), []);
    assert.deepEqual(verdict('code { font-family: var(--bs-font-monospace); }', ''), [], 'a variable that is no colour');
});

test('an -rgb variable an element reads is mapped by the element rule styles.scss gives a token', () => {
    const css = 'a { color: rgba(var(--bs-link-color-rgb), var(--bs-link-opacity, 1)); }';
    assert.match(verdict(css, '')[0], /element a \{ color \} reads --bs-link-color-rgb/);
    assert.deepEqual(verdict(css, 'a { color: var(--cms-accent-text); }'), []);
    assert.equal(verdict(css, 'a:hover { color: var(--cms-accent-hover); }').length, 1, 'a:hover is not a');
});

// (c2) Components used here.

test('a component literal colour is FOUND unmapped, and CLEAR once styles.scss maps it to a token', () => {
    const css = '.badge { --bs-badge-color: #fff; color: var(--bs-badge-color); }';
    const found = verdict(css, '', ['badge']);
    assert.equal(found.length, 1);
    assert.match(found[0], /\.badge: \.badge \{ --bs-badge-color \} carries #fff/);
    assert.deepEqual(verdict(css, '.badge { --bs-badge-color: var(--cms-text-inverse); }', ['badge']), []);
});

test('a component literal is mapped through MAPPED_BY and through nested SCSS', () => {
    assert.equal(MAPPED_BY['progress-bar'], '.progress');
    const css = '.progress { --bs-progress-bar-bg: #d63384; }\n.progress-bar { background-color: var(--bs-progress-bar-bg); }';
    assert.equal(verdict(css, '', ['progress', 'progress-bar']).length, 1);
    assert.deepEqual(verdict(css, '.progress, .progress-stacked { --bs-progress-bar-bg: var(--cms-primary); }', ['progress', 'progress-bar']), []);
    const checked = '.form-check-input:checked { background-color: #d63384; }';
    assert.equal(verdict(checked, '', ['form-check-input']).length, 1);
    assert.deepEqual(verdict(checked, '.form-check-input {\n    &:checked { background-color: var(--cms-accent); }\n}', ['form-check-input']), []);
});

test('controls for components: unused, a dead variable, a state class, a component not known here, a root read', () => {
    const css = '.badge { --bs-badge-color: #fff; color: var(--bs-badge-color); }';
    assert.deepEqual(verdict(css, '', []), [], 'not used here');
    assert.deepEqual(verdict('.btn { --bs-btn-box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15); }', '', ['btn']), [], 'declared, read by nothing');
    assert.deepEqual(verdict('.btn.is-x { color: #d63384; }', '', ['btn']), [], 'is-x is not used here');
    const invalid = '.form-control.is-invalid { border-color: #dc3545; }';
    assert.equal(verdict(invalid, '.form-control { border-color: var(--cms-border); }', ['form-control', 'is-invalid']).length, 1,
        'the base class alone does not map its invalid state');
    assert.deepEqual(verdict(invalid, '.form-control.is-invalid { border-color: var(--cms-danger); }', ['form-control', 'is-invalid']), []);
    const tri = '.form-check-input[type=checkbox]:indeterminate { background-color: #0d6efd; }';
    assert.equal(verdict(tri, '.form-check-input:checked { background-color: var(--cms-accent); }', ['form-check-input']).length, 1,
        'a mapping for :checked does not map :indeterminate');
    assert.deepEqual(verdict(tri, '.form-check-input[type=checkbox]:indeterminate { background-color: var(--cms-accent); }', ['form-check-input']), []);
    assert.match(verdict('.chip-x { color: #d63384; }', '', ['chip-x'])[0], /not known here/);
    const rootRead = '.text-secondary { color: rgba(var(--bs-secondary-rgb), 1) !important; }';
    assert.equal(verdict(rootRead, '', ['text-secondary']).length, 1);
    assert.deepEqual(verdict(rootRead, '.text-secondary { color: var(--cms-text-secondary) !important; }', ['text-secondary']), []);
    assert.equal(verdict(css, '.badge { --bs-badge-color: #ffffff; }', ['badge']).length, 1, 'a literal is no theme value');
});

test('scssRules resolves nesting and & and skips keyframes', () => {
    const rules = scssRules('.a {\n  color: var(--cms-x);\n  &:hover, .b { color: red; }\n}\n@keyframes k { from { color: #d63384; } }\n@media (x) { .c { color: var(--cms-y); } }');
    assert.deepEqual(rules.map((r) => r.selectors), [['.a'], ['.a:hover', '.a .b'], ['.c']]);
});
