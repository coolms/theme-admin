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
    function answer(): void {
        TestBed.inject(HttpTestingController).expectOne('/api/v1/document/spaces').flush({
            member: [space('personal', '/home/u1/docs', 10), space('shared', '/docs', 20), space('site', '/docs-site', 30)],
        });
        TestBed.tick();
    }

    it('opens the space of a folder opened later, and leaves the folder open', () => {
        const component = build('/home/u1/docs');
        answer();
        expect(component.activeSpaceKey()).toBe('personal');
        currentPath.set('/docs/hr');
        TestBed.tick();
        expect([component.activeSpaceKey(), currentPath(), spaceRoot()]).toEqual(['shared', '/docs/hr', '/docs']);
    });

    it('takes a folder for its own space, not for one whose root only begins alike', () => {
        const component = build('/docs');
        answer();
        currentPath.set('/docs-site/a');
        TestBed.tick();
        expect([component.activeSpaceKey(), currentPath()]).toEqual(['site', '/docs-site/a']);
    });

    it('a folder opened before the spaces are known is kept', () => {
        const component = build('/home/u1/docs');
        currentPath.set('/docs/hr');
        TestBed.tick();
        answer();
        expect([component.activeSpaceKey(), currentPath()]).toEqual(['shared', '/docs/hr']);
    });

    it('a space chosen in the list opens at its root', () => {
        const component = build('/docs/hr');
        answer();
        component.onSpaceChange('personal');
        TestBed.tick();
        expect([component.activeSpaceKey(), currentPath()]).toEqual(['personal', '/home/u1/docs']);
    });
});
