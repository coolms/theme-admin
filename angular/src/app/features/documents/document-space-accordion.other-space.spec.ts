import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { ContextMenuService, SpaceSelectionStore } from '@coolms/ui-angular';

import { DocumentSpaceAccordionComponent } from './document-space-accordion.component';
import { DocumentPageStateService } from './explorer/document-page-state.service';

/** A folder opened by its address, or by Back, may lie in another space than the open one: the space follows the folder. */
describe('DocumentSpaceAccordionComponent: a folder in another space', () => {
    const currentPath = signal('/docs');
    const spaceRoot = signal('');
    const space = (key: string, rootPath: string, priority: number): object => ({ key, label: key, rootPath, badge: null, isWritable: true, priority });

    function build(path: string): DocumentSpaceAccordionComponent {
        currentPath.set(path);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(), SpaceSelectionStore,
                { provide: Store, useValue: { selectSnapshot: () => ({ document: { spacesUrl: '/api/v1/document/spaces' } }) } },
                { provide: ContextMenuService, useValue: {} },
                { provide: DocumentPageStateService, useValue: { currentPath, spaceRoot, selectFolder: (to: string): void => currentPath.set(to) } },
            ],
        });
        const component = TestBed.runInInjectionContext(() => new DocumentSpaceAccordionComponent());
        component.ngOnInit();
        return component;
    }
    const shared = space('shared', '/docs', 20);
    function answer(...named: object[]): void {
        TestBed.inject(HttpTestingController).expectOne('/api/v1/document/spaces').flush({
            member: [space('personal', '/home/u1/docs', 10), ...named, space('site', '/docs-site', 30)],
        });
        TestBed.tick();
    }

    it('a first visit takes no folder for granted, and begins in the shared one where the server names it', () => {
        const component = build('');
        TestBed.tick();
        expect([component.activeRootPath(), currentPath()], 'nothing to ask for before the spaces are known').toEqual(['', '']);
        answer(shared);
        expect([component.activeSpaceKey(), component.activeRootPath(), currentPath()]).toEqual(['shared', '/docs', '/docs']);
    });

    it('a first visit of a person who may not open the shared one begins in their own', () => {
        const component = build('');
        answer();
        expect([component.activeSpaceKey(), component.activeRootPath(), currentPath()]).toEqual(['personal', '/home/u1/docs', '/home/u1/docs']);
    });

    it('opens the space of a folder opened later, and leaves the folder open', () => {
        const component = build('/home/u1/docs');
        answer(shared);
        expect(component.activeSpaceKey()).toBe('personal');
        currentPath.set('/docs/hr');
        TestBed.tick();
        expect([component.activeSpaceKey(), currentPath(), spaceRoot()]).toEqual(['shared', '/docs/hr', '/docs']);
    });

    it('takes a folder for its own space, not for one whose root only begins alike', () => {
        const component = build('/docs');
        answer(shared);
        currentPath.set('/docs-site/a');
        TestBed.tick();
        expect([component.activeSpaceKey(), currentPath()]).toEqual(['site', '/docs-site/a']);
    });

    it('a folder opened before the spaces are known is kept', () => {
        const component = build('/home/u1/docs');
        currentPath.set('/docs/hr');
        TestBed.tick();
        answer(shared);
        expect([component.activeSpaceKey(), currentPath()]).toEqual(['shared', '/docs/hr']);
    });

    it('a space chosen in the list opens at its root', () => {
        const component = build('/docs/hr');
        answer(shared);
        component.onSpaceChange('personal');
        TestBed.tick();
        expect([component.activeSpaceKey(), currentPath()]).toEqual(['personal', '/home/u1/docs']);
    });
});
