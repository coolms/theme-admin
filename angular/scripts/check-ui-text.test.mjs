// The UI-text dash check on small templates: what a person sees is read, code and CSS are not; each rule's case.
// Run: node --test scripts/check-ui-text.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { breaks, codeTitles, inputDefaults, visibleStrings } from './check-ui-text.mjs';

const texts = (tpl) => visibleStrings(tpl).map((s) => s.text);

test('an em dash, "--" and a spaced hyphen break the rule', () => {
    assert.deepEqual(breaks('Upload CSV — Coming soon.'), ['an em dash']);
    assert.deepEqual(breaks('no user references -- only Single mode'), ['"--"']);
    assert.deepEqual(breaks('Germany - Berlin'), ['a spaced hyphen']);
    assert.deepEqual(breaks('- None'), ['a spaced hyphen']);
    assert.deepEqual(breaks('Thumbnails -'), ['a spaced hyphen']);
    // Mid-sentence too, spaced or not (widened 2026-12-03).
    assert.deepEqual(breaks('Nothing is lost — the current version stays in history.'), ['an em dash']);
    assert.deepEqual(breaks('Frozen—this page has been published'), ['an em dash']);
    // Written as its escape in the source, the same dash on screen.
    assert.deepEqual(breaks("Mail \\u2014 needs an elevated session"), ['an em dash']);
    assert.deepEqual(breaks("Open 9\\u201317"), []);
});

test('an en dash passes only in an unspaced numeric range', () => {
    assert.deepEqual(breaks('Open 9–17, pages 1–5, 09:00–17:00'), []);
    assert.deepEqual(breaks('9 – 17'), ['an en dash not in a numeric range']);
    assert.deepEqual(breaks('– none'), ['an en dash not in a numeric range']);
    assert.deepEqual(breaks('Open Mon–Fri'), ['an en dash not in a numeric range']);
    assert.deepEqual(breaks('Saved – reload to see it'), ['an en dash not in a numeric range']);
});

test('two sentences, a comma, a colon and a hyphenated word pass', () => {
    assert.deepEqual(breaks('Available when the template uses a person\'s details. Pick one.'), []);
    assert.deepEqual(breaks('Read-only: a well-known name, re-sent'), []);
});

test('reads the text between tags and the attributes a person reads', () => {
    const tpl = '<p title="A — title">Hello -- world</p><input placeholder="Search - all" actionLabel="Retry" />';
    assert.deepEqual(texts(tpl).sort(), ['A — title', 'Hello -- world', 'Retry', 'Search - all'].sort());
});

test('never reads CSS, bindings, interpolations, blocks or comments', () => {
    const tpl = [
        '<style>.a { margin: var(--cms-space-4); }</style>',
        '<!-- a note -- for the author -->',
        '<div [class.mbx__dot--active]="n > 0 && n - 1 === step()" [title]="a -- b">',
        '  {{ count - 1 }}',
        '  @if (n > 0 -- 1) {',
        '  }',
        '</div>',
    ].join('\n');
    assert.deepEqual(texts(tpl).filter((t) => breaks(t).length), []);
});

test('a single-quoted attribute a person reads is read too', () => {
    assert.deepEqual(texts("<button title='Save — close' aria-label='Close'>Go</button>").sort(), ['Close', 'Go', 'Save — close']);
});

test('an attribute value holding > does not end its tag early', () => {
    const tpl = '<cms-x [prev]="i > 0 ? items[i - 1] : null" label="Fine">Words</cms-x>';
    assert.deepEqual(texts(tpl).sort(), ['Fine', 'Words']);
});

test('reads the quoted strings inside an interpolation and inside a bound attribute a person reads', () => {
    const tpl = '<cms-modal [title]="\'Ownership — \' + name" [class.x]="\'a -- b\'">{{ placeholder ?? \'— Select —\' }}</cms-modal>';
    assert.deepEqual(texts(tpl).sort(), ['Ownership —', '— Select —'].sort());
});

test('reads the default of an input a person reads, never of another input', () => {
    const code = "readonly placeholder = input<string>('— Any —');\nreadonly emptyText = input('Nothing yet -- add one');\nreadonly mode = input('a -- b');";
    assert.deepEqual(inputDefaults(code).map((s) => s.text), ['— Any —', 'Nothing yet -- add one']);
});

test('a string that is only a dash separates nothing and passes', () => {
    assert.deepEqual(breaks('—'), []);
    assert.deepEqual(breaks(' – '), []);
});

test('reads a page title set in code and a title-like computed, never other code', () => {
    const code = [
        "this.titleSvc.set('Customer Data — Segments');",
        'this.title.set(\u0060Decision: \u0024{key}\u0060);',
        'readonly subtitle = computed(() => { const s = on ? \u0060 in \u0024{seg}\u0060 : \'\'; return \u0060Derived\u0024{s} — counts only\u0060; });',
        "readonly mode = computed(() => 'a — b');",
        "this.cache.set('k — v');",
        "console.log('trace — here');",
    ].join('\n');
    assert.deepEqual(codeTitles(code).map((s) => s.text),
        ['Customer Data — Segments', 'Decision: \u0024{…}', 'in \u0024{…}', 'Derived\u0024{…} — counts only']);
    assert.deepEqual(codeTitles(code).filter((s) => breaks(s.text).length).map((s) => s.line), [1, 3]);
});
