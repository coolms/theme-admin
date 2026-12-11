import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { TestBed } from '@angular/core/testing';
import { provideStore, Store } from '@ngxs/store';
import { of } from 'rxjs';
import { SectionState } from './section.state';
import { LoadSections, SetCurrentSection } from './section.actions';
import { SectionsApiService } from './sections-api.service';
import { SiteSectionDto } from './sections.types';
import { ErrorHandlerService, UserPreferencesService } from '@coolms/core-angular';
describe('SectionState (H7 currentSection)', () => {
    let store: Store;
    let prefs: SpyObj<UserPreferencesService>;

    const sectionDefault: SiteSectionDto = {
        '@id': '/api/v1/sections/1',
        id: '1',
        slug: 'default',
        label: 'Default',
        isActive: true,
    };
    const sectionMarketing: SiteSectionDto = {
        '@id': '/api/v1/sections/2',
        id: '2',
        slug: 'marketing',
        label: 'Marketing',
        isActive: true,
    };

    beforeEach(() => {
        const apiStub  = createSpyObj<SectionsApiService>('SectionsApiService', ['getSections']);
        apiStub.getSections.mockReturnValue(of([sectionDefault, sectionMarketing]));
        prefs = createSpyObj<UserPreferencesService>(
            'UserPreferencesService',
            ['getPageState', 'setPageState'],
        );
        prefs.getPageState.mockReturnValue(null);

        TestBed.configureTestingModule({
            providers: [
                provideStore([SectionState]),
                { provide: SectionsApiService, useValue: apiStub },
                { provide: ErrorHandlerService, useValue: { humanize: (e: unknown) => String(e) } },
                { provide: UserPreferencesService, useValue: prefs },
            ],
        });
        store = TestBed.inject(Store);
    });

 it('defaults currentSectionSlug to null', () => {
        expect(store.selectSnapshot(SectionState.currentSectionSlug)).toBeNull();
    });

 it('SetCurrentSection persists and updates state', () => {
        store.dispatch(new SetCurrentSection('marketing'));
        expect(store.selectSnapshot(SectionState.currentSectionSlug)).toBe('marketing');
        expect(prefs.setPageState).toHaveBeenCalledWith('section', { currentSlug: 'marketing' });
    });

 it('LoadSections hydrates current slug from prefs when valid', () => {
        prefs.getPageState.mockReturnValue({ currentSlug: 'marketing' });
        store.dispatch(new LoadSections());
        expect(store.selectSnapshot(SectionState.currentSectionSlug)).toBe('marketing');
        expect(store.selectSnapshot(SectionState.availableSections).length).toBe(2);
    });

 it('LoadSections clears stale slug not present in fresh list', () => {
        prefs.getPageState.mockReturnValue({ currentSlug: 'gone' });
        store.dispatch(new LoadSections());
        expect(store.selectSnapshot(SectionState.currentSectionSlug)).toBeNull();
    });

 it('currentSection selector returns the matched DTO or null', () => {
        store.dispatch(new LoadSections());
        store.dispatch(new SetCurrentSection('marketing'));
        expect(store.selectSnapshot(SectionState.currentSection)?.slug).toBe('marketing');
        store.dispatch(new SetCurrentSection(null));
        expect(store.selectSnapshot(SectionState.currentSection)).toBeNull();
    });
});
