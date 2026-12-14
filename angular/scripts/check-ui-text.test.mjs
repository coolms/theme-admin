// The UI-text dash check on small templates: what a person sees is read, code and CSS are not; each rule's case.
// Run: node --test scripts/check-ui-text.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { breaks, catalogueStrings, codeBreaks, codeStrings, composed, decodeEntities, descriptionStrings, inputDefaults, staleEntries, visibleStrings } from './check-ui-text.mjs';

const texts = (tpl) => visibleStrings(tpl).map((s) => s.text);

test('an em dash, "--" and a spaced hyphen break the rule', () => {
    assert.deepEqual(breaks('Upload CSV — Coming soon.'), ['an em dash']);
    assert.deepEqual(breaks('no user references -- only Single mode'), ['"--"']);
    assert.deepEqual(breaks('Germany - Berlin'), ['a spaced hyphen']);
    assert.deepEqual(breaks('- None'), ['a spaced hyphen']);
    assert.deepEqual(breaks('Thumbnails -'), ['a spaced hyphen']);
});

test('a dash written as a code escape is the dash a person sees, in code and in templates', () => {
    assert.deepEqual(codeBreaks(String.raw`Users \u2014 needs an elevated session`), ['an em dash']);
    assert.deepEqual(codeBreaks(String.raw`Mail \u{2014} locked`), ['an em dash']);
    assert.deepEqual(breaks(String.raw`Users \u2014 needs an elevated session`), ['an em dash']);
    assert.deepEqual(breaks(String.raw`9 \u2013 17`), ['an en dash not between two values']);
    assert.deepEqual(codeBreaks(String.raw`Users: needs an elevated session`), []);
});

test('an escaped backslash, an upper-case U and a control character are not dashes', () => {
    assert.deepEqual(codeBreaks(String.raw`a \\u2014 b`), []);
    assert.deepEqual(codeBreaks(String.raw`a \U2014 b`), []);
    assert.deepEqual(codeBreaks(String.raw`a \x97 b`), []);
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
    assert.deepEqual(texts(tpl).sort(), ['Ownership —', 'Ownership — X', '— Select —'].sort());
});

test('reads the default of an input a person reads, never of another input', () => {
    const code = "readonly placeholder = input<string>('— Any —');\nreadonly emptyText = input('Nothing yet -- add one');\nreadonly mode = input('a -- b');";
    assert.deepEqual(inputDefaults(code).map((s) => s.text), ['— Any —', 'Nothing yet -- add one']);
});

test('a string that is only a dash separates nothing and passes', () => {
    assert.deepEqual(breaks('—'), []);
    assert.deepEqual(breaks(' – '), []);
});

test('a dash written as an entity is the dash a person sees', () => {
    assert.equal(decodeEntities('Edit User &mdash; Ann'), 'Edit User — Ann');
    assert.equal(decodeEntities('9&ndash;17 &#8212; x &#x2014;'), '9–17 — x —');
});

test('a dash beside an interpolation separates: "Edit User — {{ name }}" is found; an empty cell\'s mark is not', () => {
    // The admin's user dialog, as it stood: the label, then the name after an entity dash in its own span.
    const dialog = texts('<span>{{ triggerLabel }} @if (user()) { <span class="text-muted"> &mdash; {{ user().fullName }}</span> }</span>');
    // On one line the label and the name are both values: "X — X", the dash between two parts.
    const read = dialog.find((s) => /—/.test(s) && /X/.test(s));
    assert.ok(read !== undefined, JSON.stringify(dialog));
    assert.deepEqual(breaks(read), ['an em dash']);
    // An empty cell: a lone dash, no value beside it; and a dash only inside an interpolation's quotes.
    assert.ok(!texts('<td>—</td>').some((s) => breaks(s).length));
    assert.ok(!texts("<td>{{ value || '—' }}</td>").some((s) => breaks(s).length));
});

test('a string in code is read, a composed title included, comments and styles not', () => {
    const code = [
        "const a = 'Edit User — ' + name;",
        'const b = `Contact — ${c.displayName || c.id}`;',
        '// a comment — never read',
        '/* nor this — */',
        "const re = /'(x)'/g; const c = 'Plain words';",
        "@Component({ styles: [`.x { padding: var(--cms-space-4); }`] })",
    ].join('\n');
    const strings = codeStrings(code).map((s) => s.text);
    assert.ok(strings.includes('Edit User —'), JSON.stringify(strings));
    assert.ok(strings.includes('Contact — X'), JSON.stringify(strings));
    assert.ok(strings.includes('Plain words'));
    assert.ok(!strings.some((s) => /comment|nor this|cms-space/.test(s)), JSON.stringify(strings));
});

test('in code only a spaced "--" is a dash: a custom property or a flag names a thing', () => {
    assert.deepEqual(codeBreaks('--cms-space-4'), []);
    assert.deepEqual(codeBreaks('run with --force'), []);
    assert.deepEqual(codeBreaks('Installed 3 -- 2 faces'), ['"--"']);
    assert.deepEqual(codeBreaks('Contact — X'), ['an em dash']);
    assert.deepEqual(codeBreaks('Germany - Berlin'), ['a spaced hyphen']);
});

test('a title joined with + in a binding reads as the sentence it shows: "coolms-site — partials/..." is "X — X"', () => {
    assert.equal(composed("data.slug + ' — ' + data.path"), 'X — X');
    assert.equal(composed("'Edit User: ' + name"), null, 'a colon passes');
    assert.equal(composed('a + b'), null, 'no quoted string, nothing shown here');
    // The theme template dialog, as it stands.
    const read = visibleStrings('<app-modal [title]="data.slug + \' — \' + data.path" [width]="900"></app-modal>').map((s) => s.text);
    assert.ok(read.includes('X — X'), JSON.stringify(read));
});

test("a theme's label and description and a manifest's description are the UI's words", () => {
    const yaml = 'name: workspace\nlabel: Workspace\ndescription: The workspace for the browser -- the account\'s own sections\n';
    const words = descriptionStrings('theme.yaml', yaml).map((s) => s.text);
    assert.deepEqual(words, ['Workspace', "The workspace for the browser -- the account's own sections"]);
    assert.deepEqual(codeBreaks(words[1]), ['"--"']);
    assert.deepEqual(descriptionStrings('package.json', '{"description": "Angular kit — tables"}').map((s) => s.text), ['Angular kit — tables']);
});

test('a translation catalogue\'s words are read, nested or flat', () => {
    const words = catalogueStrings('{"a": "Save", "b": {"c": "Saved — reload to see it"}}');
    assert.deepEqual(words.map((s) => s.text), ['Save', 'Saved — reload to see it']);
    assert.equal(words[1].line, 'b.c');
});

test('a "--" glued to a word names a thing; markup holding only a dash is an empty mark', () => {
    assert.deepEqual(breaks('An international name is written in its ASCII form (xn--...).'), []);
    assert.deepEqual(breaks('Upload CSV -- Coming soon.'), ['"--"']);
    assert.deepEqual(codeBreaks('<li class="text-muted">&ndash;</li>'), []);
    const marked = visibleStrings('<ul><li class="text-muted">&ndash; nothing</li></ul>');
    assert.ok(marked.some((x) => breaks(x.text).length > 0), 'a dash before a word still breaks');
});

test('a package entry fixed on its develop is only listed; the admin\'s own stale entry fails', () => {
    const baseline = ['src/a.ts\tOld — text', 'ui-angular/src/b.ts\tFixed — there', 'ui-angular/src/c.ts\tStill — here'];
    const found = new Map([['ui-angular/src/c.ts\tStill — here', 'an em dash']]);
    const { stale, packageStale } = staleEntries(baseline, found, ['src/'], ['ui-angular/']);
    assert.deepEqual(stale, ['src/a.ts\tOld — text']);
    assert.deepEqual(packageStale, ['ui-angular/src/b.ts\tFixed — there']);
    assert.deepEqual(staleEntries(baseline, found, ['src/'], []).packageStale, [], 'a package not read says nothing');
});

test('a "--" spaced on either side is a dash; one glued to words or opening a name is not', () => {
    assert.deepEqual(breaks('Coming soon --.'), ['"--"']);
    assert.deepEqual(breaks('No --cms-* custom properties'), []);
    assert.deepEqual(breaks('(xn--...)'), []);
});
