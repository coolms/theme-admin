import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { ToastService } from '@coolms/ui-angular';
import { TemplateSourceDialog } from './template-source.dialog';
import { type ThemeTemplateSourceDto, ThemesService } from './themes.service';

/**
 * The template dialog says "overridden" and offers Revert only for a VFS copy that differs from the package; a copy
 * byte-identical to it (what a theme publish leaves) is not mentioned. Its title names the theme and the path with a
 * colon.
 */
describe('TemplateSourceDialog -- "overridden" only for a copy that differs from the package', () => {
    function open(source: Partial<ThemeTemplateSourceDto>): HTMLElement {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [TemplateSourceDialog],
            providers: [
                { provide: DIALOG_DATA, useValue: { slug: 'coolms-site', path: 'partials/blocks/hero.html.dtmpl' } },
                { provide: DialogRef, useValue: { close: (): void => {} } },
                {
                    provide: ThemesService,
                    useValue: {
                        templateSource: () => of({
                            slug: 'coolms-site', path: 'partials/blocks/hero.html.dtmpl', content: '<section></section>',
                            bytes: 19, origin: 'override', canOverride: false, differsFromPackage: false, ...source,
                        }),
                    },
                },
                { provide: ToastService, useValue: { success: (): void => {}, error: (): void => {} } },
            ],
        });
        const fixture = TestBed.createComponent(TemplateSourceDialog);
        fixture.detectChanges();
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    const footer = (el: HTMLElement): string => (el.querySelector('.src__footer')?.textContent ?? '').replace(/\s+/g, ' ');
    const revert = (el: HTMLElement): HTMLButtonElement | undefined =>
        [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => /Revert to package/.test(b.textContent ?? ''));

    it('a copy that differs: "overridden: this VFS copy is what renders", and Revert to package', () => {
        const el = open({ origin: 'override', differsFromPackage: true });
        expect(footer(el)).toContain('overridden: this VFS copy is what renders');
        expect(revert(el)).withContext('Revert is offered').toBeDefined();
    });

    it('a copy byte-identical to the package: no "overridden", no Revert; it reads as the package', () => {
        const el = open({ origin: 'override', differsFromPackage: false });
        expect(footer(el)).not.toContain('overridden');
        expect(revert(el)).withContext('no Revert for a copy that changes nothing').toBeUndefined();
        expect(footer(el)).toContain('shipped by the theme package');
    });

    it('the title names the theme and the path with a colon, no dash', () => {
        const el = open({});
        expect(el.textContent ?? '').toContain('coolms-site: partials/blocks/hero.html.dtmpl');
        expect(el.textContent ?? '').not.toContain('coolms-site — ');
    });
});
