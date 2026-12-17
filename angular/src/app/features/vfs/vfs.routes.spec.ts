import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router, type Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CONTENT_ROUTES } from '../content/content.routes';
import consoleEntry from './entries/console';
import { VfsManagerComponent } from './vfs-manager.component';
import { VFS_ROUTES } from './vfs.routes';

@Component({ template: '' })
class PageComponent {
    readonly route = inject(ActivatedRoute);
}

/** The routes as the admin has them: the sections' own files, with the pages they draw replaced. */
describe('the addresses of File System and Documents', () => {
    /** The same routes, every page in them an empty one. */
    const drawn = (routes: Routes): Routes => routes.map(({ component, loadComponent, children, ...route }) => ({
        ...route,
        ...(component || loadComponent ? { component: PageComponent } : {}),
        ...(children ? { children: drawn(children) } : {}),
    }));

    async function open(url: string): Promise<{ names: string[]; url: string }> {
        const redirect = (consoleEntry as { routes: ReadonlyArray<{ path: string; redirectTo?: string }> }).routes.find(r => r.path === 'vfs');
        TestBed.configureTestingModule({
            providers: [provideRouter([
                { path: 'files', children: drawn(VFS_ROUTES) },
                { path: 'vfs', redirectTo: redirect?.redirectTo ?? 'nowhere', pathMatch: 'full' },
                { path: 'content', children: drawn(CONTENT_ROUTES) },
            ])],
        });
        const harness = await RouterTestingHarness.create();
        const page = await harness.navigateByUrl(url, PageComponent);
        return { names: page.route.snapshot.url.map(s => s.path), url: TestBed.inject(Router).url };
    }

    it('File System is drawn by its manager, at its root and at any depth', async () => {
        expect(VFS_ROUTES.map(r => r.component).filter(c => c !== undefined)).toEqual([VfsManagerComponent]);
        expect((await open('/files')).names).toEqual([]);
    });

    it('a folder of File System, its names as they are', async () => {
        expect((await open('/files/personal/docs/My%20plans')).names).toEqual(['personal', 'docs', 'My plans']);
    });

    it('the address before leads there with what it asked for: mails and notifications hold it', async () => {
        expect((await open('/vfs?path=%2Fhome%2Fu1&select=a.docx')).url).toBe('/files?path=%2Fhome%2Fu1&select=a.docx');
    });

    it('a folder of Documents, and Documents alone', async () => {
        expect((await open('/content/documents/shared/hr')).names).toEqual(['shared', 'hr']);
        TestBed.resetTestingModule();
        expect((await open('/content/documents')).names).toEqual([]);
    });
});
