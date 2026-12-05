// The UI-text dash check on small templates: what a person sees is read, code and CSS are not; each rule's case.
// Run: node --test scripts/check-ui-text.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { breaks, decodeDashes, inputDefaults, visibleStrings } from './check-ui-text.mjs';

const texts = (tpl) => visibleStrings(tpl).map((s) => s.text);

test('an em dash, "--" and a spaced hyphen break the rule', () => {
    assert.deepEqual(breaks('Upload CSV — Coming soon.'), ['an em dash']);
    assert.deepEqual(breaks('no user references -- only Single mode'), ['"--"']);
    assert.deepEqual(breaks('Germany - Berlin'), ['a spaced hyphen']);
    assert.deepEqual(breaks('- None'), ['a spaced hyphen']);
    assert.deepEqual(breaks('Thumbnails -'), ['a spaced hyphen']);
});

test('an en dash passes only between two values with no spaces', () => {
    assert.deepEqual(breaks('Open Mon–Fri, 9–17'), []);
    assert.deepEqual(breaks('9 – 17'), ['an en dash not between two values']);
    assert.deepEqual(breaks('– none'), ['an en dash not between two values']);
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

test('a dash written as an entity or an escape is the dash it draws', () => {
    assert.equal(decodeDashes('Last run &mdash; done, 9&ndash;17, &#8212;, \\u2014'), 'Last run — done, 9–17, —, —');
    assert.deepEqual(breaks('Chat \\u2014 needs an elevated session'), ['an em dash']);
    assert.deepEqual(breaks('Last run &mdash; done'), ['an em dash']);
});

test('a dash beside an interpolated value separates it; a lone dash in an empty cell still passes', () => {
    const flagged = visibleStrings('<span>{{ title }}</span><span class="muted"> &mdash; {{ name }}</span>');
    assert.ok(flagged.some((s) => breaks(s.text).includes('an em dash')));
    assert.deepEqual(visibleStrings('<td>&ndash;</td>').flatMap((s) => breaks(s.text)), []);
    assert.deepEqual(visibleStrings('<span>{{ a }}–{{ b }}</span>').flatMap((s) => breaks(s.text)), []);
    assert.ok(visibleStrings('<span>{{ a }} – {{ b }}</span>').some((s) => breaks(s.text).length > 0));
});

test('a list item\'s value and the next item\'s dash are not one phrase; a @for header is not text', () => {
    const tpl = '<ul>@for (t of items; track t) { <li>{{ t }}</li> } @empty { <li>&ndash;</li> }</ul>';
    assert.deepEqual(visibleStrings(tpl).flatMap((s) => breaks(s.text)), []);
    assert.ok(!texts(tpl).some((s) => s.includes('track')));
});
