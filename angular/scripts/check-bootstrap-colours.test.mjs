// The Bootstrap-colours check on small stylesheets: it finds a colour a used class draws from Bootstrap's own literal,
// follows the variables it is built from, and is quiet when the admin binds one on the way, when the class is unused,
// and for Bootstrap's dark definitions the admin never switches on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, literalColourIn, rules } from './check-bootstrap-colours.mjs';

// Bootstrap 5.3's selected row, cut down: the cell paints var(--bs-table-bg-state), which .table-active sets from
// --bs-table-active-bg, which .table builds from a literal.
const BOOTSTRAP = rules(`
:root, [data-bs-theme=light] { --bs-emphasis-color-rgb: 0, 0, 0; }
[data-bs-theme=dark] { --bs-table-active-bg: #123456; }
.table { --bs-table-active-bg: rgba(var(--bs-emphasis-color-rgb), 0.1); --bs-table-bg: var(--bs-body-bg); }
.table > :not(caption) > * > * { box-shadow: inset 0 0 0 9999px var(--bs-table-bg-state, var(--bs-table-bg-type, transparent)); }
@media (min-width: 1px) { .table-active { --bs-table-bg-state: var(--bs-table-active-bg); } }
.alert-danger { --bs-alert-bg: #f8d7da; }
`);
const used = (...names) => new Map(names.map((n) => [n, `src/${n}.html`]));

test('a literal colour is found in a hex, a colour function built from variables, or a name; not in a variable alone', () => {
    assert.equal(literalColourIn('#e5e5e5'), '#e5e5e5');
    assert.equal(literalColourIn('rgba(var(--bs-emphasis-color-rgb), 0.1)'), 'rgba(var(--bs-emphasis-color-rgb), 0.1)');
    assert.equal(literalColourIn('white'), 'white');
    assert.equal(literalColourIn('var(--bs-body-bg)'), null);
    assert.equal(literalColourIn('var(--cms-selected-light)'), null);
});

test('rules are read inside @media, with their selectors and declarations', () => {
    const active = BOOTSTRAP.find((r) => r.selectors.includes('.table-active'));
    assert.deepEqual(active.decls, [{ prop: '--bs-table-bg-state', value: 'var(--bs-table-active-bg)' }]);
});

test("a selected row on Bootstrap's grey is FOUND: .table-active used, --bs-table-active-bg bound to no token", () => {
    const found = judge({ bootstrap: BOOTSTRAP, adminStyles: [], used: used('table', 'table-active') });
    assert.deepEqual(found.map((f) => f.variable), ['--bs-table-active-bg']);
    assert.equal(found[0].bootstrap, 'rgba(var(--bs-emphasis-color-rgb), 0.1)');
});

test('bound to a --cms-* token in the admin styles, it is CLEAR', () => {
    const admin = rules('.table { --bs-table-active-bg: var(--cms-selected-light); }');
    assert.deepEqual(judge({ bootstrap: BOOTSTRAP, adminStyles: admin, used: used('table', 'table-active') }), []);
});

test('bound to anything but a token (a literal of its own) is still FOUND', () => {
    const admin = rules('.table { --bs-table-active-bg: #eeeeee; }');
    assert.equal(judge({ bootstrap: BOOTSTRAP, adminStyles: admin, used: used('table', 'table-active') }).length, 1);
});

test('a class the admin does not use draws nothing: no .table-active, no alert, nothing found', () => {
    assert.deepEqual(judge({ bootstrap: BOOTSTRAP, adminStyles: [], used: used('table') }), []);
});

test("Bootstrap's dark definitions count only when the admin switches data-bs-theme on", () => {
    const off = judge({ bootstrap: BOOTSTRAP, adminStyles: [], used: used('table', 'table-active') });
    assert.ok(off.every((f) => f.bootstrap !== '#123456'));
    const on = judge({ bootstrap: BOOTSTRAP, adminStyles: [], used: used('table', 'table-active'), darkTheme: true });
    assert.equal(on.length, 1);
});
