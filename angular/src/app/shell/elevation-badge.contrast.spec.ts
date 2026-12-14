import { TestBed } from '@angular/core/testing';
import { ElevationService } from '@coolms/core-angular';
import { ElevationBadgeComponent } from './elevation-badge.component';
import { ElevationDisplay } from './elevation-display.service';
import { EndElevationAction } from './end-elevation.action';

/** The channels of a computed colour: rgb(...) or rgba(...). */
function channels(css: string): [number, number, number, number] {
    const m = /rgba?\(([^)]+)\)/.exec(css);
    if (m === null) throw new Error(`not a colour: ${css}`);
    const [r, g, b, a] = m[1].split(',').map(v => Number(v.trim()));
    return [r, g, b, Number.isNaN(a) || a === undefined ? 1 : a];
}

function luminance([r, g, b]: [number, number, number, number]): number {
    const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** A colour laid over another, as the eye sees a see-through pill on the bar. */
function over(top: [number, number, number, number], under: [number, number, number, number]): [number, number, number, number] {
    const a = top[3];
    return [0, 1, 2].map(i => Math.round(top[i] * a + under[i] * (1 - a))) as unknown as [number, number, number, number];
}

/**
 * "Elevated until 14:47" sits on the dark top bar and is filmed close up: its words must stand out from what is
 * under them as the bar's own words do, at the strict level for small text (7 to 1), not only the lenient one.
 */
describe('the elevation badge on the top bar', () => {
    it('its words read at 7 to 1 or better against the pill and the bar under it', () => {
        TestBed.configureTestingModule({
            imports: [ElevationBadgeComponent],
            providers: [
                { provide: ElevationService, useValue: { available: false, refresh: () => undefined } },
                { provide: ElevationDisplay, useValue: { until: () => '14:47' } },
                { provide: EndElevationAction, useValue: { run: () => undefined } },
            ],
        });
        const bar = document.createElement('div');
        bar.style.background = 'var(--cms-sidebar-bg)';
        document.body.appendChild(bar);
        const f = TestBed.createComponent(ElevationBadgeComponent);
        bar.appendChild(f.nativeElement as HTMLElement);
        f.detectChanges();

        const badge = (f.nativeElement as HTMLElement).querySelector('button') as HTMLButtonElement;
        expect(badge.textContent).toContain('Elevated until 14:47');
        const style = getComputedStyle(badge);
        const under = channels(getComputedStyle(bar).backgroundColor);
        const pill = over(channels(style.backgroundColor), under);
        const words = over(channels(style.color), pill);
        const [hi, lo] = [luminance(words), luminance(pill)].sort((x, y) => y - x);
        const ratio = (hi + 0.05) / (lo + 0.05);
        bar.remove();

        expect(ratio).toBeGreaterThanOrEqual(7);
    });
});
