import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NgxsModule } from '@ngxs/store';
import { NEVER } from 'rxjs';
import { AppConfigState, ConfigService } from '@coolms/core-angular';
import { CentrifugoAdminService, LayoutActionsService } from '@coolms/ui-angular';
import { CentrifugoDashboardComponent } from './centrifugo-dashboard.component';

/**
 * The Centrifugo page's waits are the kit's loading state, the same one its Namespaces grid draws while its config
 * comes: from open until the rows show, the card says it is loading, never words and then a blank.
 */
describe('CentrifugoDashboardComponent -- its waits', () => {
    it('draws each card\'s wait as the kit\'s loading state', () => {
        TestBed.configureTestingModule({
            imports: [CentrifugoDashboardComponent, NgxsModule.forRoot([AppConfigState])],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                provideRouter([]),
                // Every read stays in flight: the page is drawn as it waits.
                { provide: CentrifugoAdminService, useValue: new Proxy({}, { get: () => () => NEVER }) },
                { provide: ConfigService, useValue: { layout: () => NEVER } },
                { provide: LayoutActionsService, useValue: { resolve: () => [] } },
            ],
        });
        const fixture = TestBed.createComponent(CentrifugoDashboardComponent);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const card = [...el.querySelectorAll('section')].find(s => s.querySelector('h2')?.textContent?.includes('Namespaces'));
        expect(card, 'the Namespaces card').toBeTruthy();
        expect(card!.querySelector('cms-state'), 'its wait is the kit\'s loading state').not.toBeNull();
        expect(el.querySelector('.cms-centrifugo__placeholder'), 'no page-drawn words in its place').toBeNull();
    });
});
