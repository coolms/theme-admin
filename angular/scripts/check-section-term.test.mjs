// The section-term check: a string a person reads that calls a section a "site" is found; a key, an address, a name
// with "site" joined in, an alias the template reader leaves, and a "site theme" are not.
// Run: node --test scripts/check-section-term.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { saysSite } from './check-section-term.mjs';

test('the word itself, as a person reads it, is found', () => {
    for (const text of [
        'Active site',
        'Loading site…',
        'Site',
        "Drop this site's overrides?",
        'X will no longer be loaded by any page of this site.',
        'Each new rule needs a path, such as / for the whole site.',
        "var:site.mainUrl is the site's main address on each host it is served on.",
        'Platform (every site)',
        'Per-site overrides',
        'Multi-site setup',
        'a single-site install',
    ]) {
        assert.equal(saysSite(text), true, text);
    }
});

test('a lone "site" a person reads is found; in code it is a key', () => {
    assert.equal(saysSite('sites'), true, 'template text');
    assert.equal(saysSite('site', { code: false }), true, 'a catalogue value');
    assert.equal(saysSite('site', { code: true }), false, 'a key in code');
    assert.equal(saysSite('site:', { code: true }), false, 'a key prefix in code');
});

test('the control: a key, an address, a joined name, an alias and a site theme are not', () => {
    for (const text of [
        '/web/sites',
        'site-selector',
        'var:site.mainUrl',
        'as site)',
        'Not a site theme',
        'No on-site searches recorded in this window yet.',
        'Active section',
    ]) {
        assert.equal(saysSite(text), false, text);
    }
});
