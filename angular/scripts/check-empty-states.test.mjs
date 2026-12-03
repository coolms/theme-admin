// The empty-state check on small templates: each rule's case, and its controls.
// Run: node --test scripts/check-empty-states.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { findings, isEmptyClass } from './check-empty-states.mjs';

const whats = (tpl) => findings(tpl).map((f) => f.what);

test('a class that names an empty state is found; a layout modifier is not', () => {
    assert.ok(isEmptyClass('cms-folder-content__empty'));
    assert.ok(isEmptyClass('lc-empty'));
    assert.ok(isEmptyClass('empty'));
    assert.ok(!isEmptyClass('cms-notification-drawer__list--empty'));
    assert.ok(!isEmptyClass('is-empty'));
    assert.ok(!isEmptyClass('mbx__state-wrap'));
});

test('a hand-made empty paragraph is found, by its class and by its words', () => {
    const w = whats('<div class="x__empty"><p>No templates in this folder yet.</p></div>');
    assert.ok(w.includes('class x__empty'));
    assert.ok(w.some((s) => s.startsWith('"No templates in this folder yet.')));
});

test("the kit's state is not found, nor words inside it", () => {
    assert.deepEqual(whats('<cms-state kind="empty" placement="page" title="No templates yet" description="Upload one." />'), []);
    assert.deepEqual(whats('<app-empty-state title="No matches" hint="Nothing here yet."></app-empty-state>'), []);
});

test('an @empty that draws a kit state passes, even through control flow; one that draws text does not', () => {
    assert.deepEqual(whats('@for (x of xs; track x) { <li>{{ x }}</li> } @empty { @if (err) { <cms-state kind="error" title="E" /> } @else { <cms-state kind="empty" title="None" /> } }'), []);
    assert.ok(whats('@for (x of xs; track x) { <li>{{ x }}</li> } @empty { <li class="muted">None</li> }').includes('@empty draws something other than <cms-state>'));
});

test('ordinary text and comments are not found', () => {
    assert.deepEqual(whats('<p>Notes about the page.</p><!-- No templates yet -->'), []);
});

test('the misses the review named are found: bare phrases, lower case, split lines, interpolation, bound text and classes', () => {
    for (const t of ['<div>No results</div>', '<div>No matches</div>', '<div>No actions available</div>', '<p>nothing here</p>']) {
        assert.ok(whats(t).length === 1, t);
    }
    assert.ok(whats('<p>No templates\n        in this folder yet.</p>').length === 1, 'split over lines');
    assert.ok(whats("<p>{{ busy ? 'Loading' : 'No results' }}</p>").length === 1, 'inside an interpolation');
    assert.ok(whats("<p [textContent]=\"'No matches'\"></p>").length === 1, 'a bound text');
    assert.ok(whats("<div [class]=\"'x__empty'\"></div>").includes('class x__empty'), 'through [class]');
    assert.ok(whats("<div [ngClass]=\"{ 'lc-empty': on }\"></div>").includes('class lc-empty'), 'through [ngClass]');
});

test('control flow around text is not read as words', () => {
    assert.deepEqual(whats('@if (rows().length === 0) { <cms-state kind="empty" title="No rows yet" /> }'), []);
});

test('more ways around it are read: [innerHTML], [attr.class], @let and a non-breaking space', () => {
    assert.ok(whats("<div [innerHTML]=\"'Nothing here'\"></div>").length === 1, '[innerHTML]');
    assert.ok(whats("<div [attr.class]=\"'x__empty'\"></div>").includes('class x__empty'), '[attr.class]');
    assert.ok(whats("@let words = 'No results'; <p>{{ words }}</p>").length === 1, '@let');
    assert.ok(whats('<p>No&nbsp;results</p>').length === 1, 'a non-breaking space');
});
