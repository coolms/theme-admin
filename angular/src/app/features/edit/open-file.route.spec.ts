import { Component } from '@angular/core';
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { namesAnOpenFile } from './open-file.route';

@Component({ template: 'the file' })
class FileComponent {}
@Component({ template: 'the folder' })
class FolderComponent {}

/** One path is a folder, or with #edit or #view a file open: told apart however the address is reached. */
describe('namesAnOpenFile', () => {
    const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 5)); };
    async function start(url: string): Promise<RouterTestingHarness> {
        TestBed.configureTestingModule({
            providers: [provideRouter([{ path: 'files', children: [
                { matcher: segments => ({ consumed: segments }), canMatch: [namesAnOpenFile], component: FileComponent },
                { matcher: segments => ({ consumed: segments }), component: FolderComponent },
            ] }, { path: 'old', redirectTo: 'files' }])],
        });
        const harness = await RouterTestingHarness.create();
        TestBed.inject(Router).setUpLocationChangeListener();
        await harness.navigateByUrl(url);
        return harness;
    }
    const drawn = (h: RouterTestingHarness): string => h.routeNativeElement?.textContent ?? '';

    it('on a first load: the fragment makes it a file, another fragment or none a folder', async () => {
        expect(drawn(await start('/files/personal/a.txt#edit'))).toBe('the file');
        for (const [url, what] of [['/files/personal/a.txt#view', 'the file'], ['/files/personal/a.txt', 'the folder'], ['/files/personal#other', 'the folder'], ['/files#edit', 'the folder']]) {
            TestBed.resetTestingModule();
            expect(drawn(await start(url)), url).toBe(what);
        }
    });

    it('from the folder into the file, and by Back and Forward', async () => {
        const harness = await start('/files/personal');
        await TestBed.inject(Router).navigate(['/files', 'personal', 'a.txt'], { fragment: 'edit' });
        await settle();
        expect(drawn(harness)).toBe('the file');
        TestBed.inject(Location).back();
        await settle();
        expect([drawn(harness), TestBed.inject(Router).url]).toEqual(['the folder', '/files/personal']);
        TestBed.inject(Location).forward();
        await settle();
        expect(drawn(harness)).toBe('the file');
    });

    it('switching between the modes keeps the page that is drawn', async () => {
        const harness = await start('/files/personal/a.txt#edit');
        const before = harness.routeDebugElement?.componentInstance as unknown;
        await TestBed.inject(Router).navigateByUrl('/files/personal/a.txt#view');
        await settle();
        expect(harness.routeDebugElement?.componentInstance).toBe(before);
    });
});
