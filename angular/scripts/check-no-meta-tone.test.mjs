// The no-meta-tone check: each meta token is found; a token that only has meta in its name is not.
// Run: node --test scripts/check-no-meta-tone.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { uses } from './check-no-meta-tone.mjs';

test('each meta token is found, with its line', () => {
    const t = '.a { color: var(--cms-meta); }\n.b { background: var(--cms-meta-subtle); color: var(--cms-meta-text); }';
    assert.deepEqual(uses(t).map((u) => `${u.line} ${u.token}`), ['1 --cms-meta', '2 --cms-meta-subtle', '2 --cms-meta-text']);
});

test('the control: a token that only has meta in its name is not', () => {
    assert.deepEqual(uses('.a { font-size: var(--cms-font-size-meta); } .b { color: var(--cms-metadata-x); }'), []);
});
