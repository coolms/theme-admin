// The detail-card check: a card drawn by class name but not styled is always found; a styled one of its own is found
// unless listed; a listed one that draws no card now is found; the card component itself is not.
// Run: node --test scripts/check-detail-cards.test.mjs
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cardFindings, cardUse, withFiles } from './check-detail-cards.mjs';

test('it reads whether a source draws the card parts and whether it styles them', () => {
    assert.deepEqual(cardUse('<header class="card__head">'), { draws: true, styles: false });
    assert.deepEqual(cardUse('<div class="x card__body y"> .card__body { padding: 0 }'), { draws: true, styles: true });
    assert.deepEqual(cardUse('<div class="card__bodyish">'), { draws: false, styles: false });
    assert.deepEqual(cardUse('<app-detail-card title="x">'), { draws: false, styles: false });
});

test('a template file and its style files are read beside the component', () => {
    const dir = mkdtempSync(join(tmpdir(), 'detail-cards-files-'));
    try {
        const component = join(dir, 'x.component.ts');
        writeFileSync(join(dir, 'x.component.html'), '<header class="card__head"></header>');
        writeFileSync(join(dir, 'x.component.scss'), '.card__head { display: flex }');
        writeFileSync(join(dir, 'y.component.scss'), '.other { color: red }');
        const drawn = withFiles(component, "templateUrl: './x.component.html'");
        assert.deepEqual(cardUse(drawn), { draws: true, styles: false }, 'a card in a template file is seen, unstyled');
        const styled = withFiles(component, "templateUrl: './x.component.html', styleUrl: './x.component.scss'");
        assert.deepEqual(cardUse(styled), { draws: true, styles: true }, 'styled in its style file');
        const listed = withFiles(component, "templateUrl: './x.component.html', styleUrls: ['./y.component.scss', './x.component.scss']");
        assert.deepEqual(cardUse(listed), { draws: true, styles: true }, 'styled in one of its style files');
        assert.equal(withFiles(component, "templateUrl: './missing.html'"), "templateUrl: './missing.html'");
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('an unstyled card is found even when listed; a new styled one is found; a listed one gone is found', () => {
    const app = mkdtempSync(join(tmpdir(), 'detail-cards-'));
    try {
        mkdirSync(join(app, 'features'), { recursive: true });
        mkdirSync(join(app, 'shared'), { recursive: true });
        const styled = '<header class="card__head"></header> .card__head { display: flex }';
        writeFileSync(join(app, 'shared', 'detail-card.component.ts'), styled);
        writeFileSync(join(app, 'features', 'bare.component.ts'), '<section class="card"><header class="card__head"></header>');
        writeFileSync(join(app, 'features', 'listed.page.ts'), styled);
        writeFileSync(join(app, 'features', 'new.page.ts'), styled);
        writeFileSync(join(app, 'features', 'uses.page.ts'), '<app-detail-card title="x"></app-detail-card>');
        writeFileSync(join(app, 'features', 'bare.component.spec.ts'), '<header class="card__head">');
        const found = cardFindings(app, ['features/listed.page.ts', 'features/bare.component.ts', 'features/gone.page.ts']);
        assert.deepEqual(found.map((f) => f.split(':')[0]).sort(), [
            'features/bare.component.ts',
            'features/gone.page.ts',
            'features/new.page.ts',
        ]);
    } finally {
        rmSync(app, { recursive: true, force: true });
    }
});
