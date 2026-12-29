import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Location } from '@angular/common';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Store } from '@ngxs/store';
import { FilesAddressSync, FOLDER_PAGE } from './files-address-sync';

const current = signal('/');
const opened: string[] = [];
const state = { base: '/files', currentPath: current, open: (path: string): void => { opened.push(path); current.set(path); } };
let drawn = 0;

@Component({ template: '', providers: [FilesAddressSync] })
class PageComponent {
    readonly address = inject(FilesAddressSync);
    constructor() {
        drawn++;
        const asked = this.address.asked();
        if (asked === null) { state.open('/home/u1'); this.address.follow(); }
        else asked.subscribe(path => { state.open(path ?? '/home/u1'); this.address.follow(); });
    }
}

/** File System's folder and its address, kept the same both ways, on one page that stays drawn. */
describe('FilesAddressSync', () => {
    const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) { TestBed.tick(); await new Promise(r => setTimeout(r, 5)); } };

    async function open(url: string): Promise<void> {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(), provideHttpClientTesting(),
                provideRouter([{ path: 'files', children: [{ matcher: segments => ({ consumed: segments }), component: PageComponent }] }, { path: 'vfs', redirectTo: 'files' }]),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: FOLDER_PAGE, useValue: state },
            ],
        });
        opened.length = 0;
        drawn = 0;
        current.set('/');
        const harness = await RouterTestingHarness.create();
        // The harness does not listen to the history by itself; the running admin does.
        TestBed.inject(Router).setUpLocationChangeListener();
        await harness.navigateByUrl(url);
        TestBed.inject(HttpTestingController).expectOne('/api/v1/capabilities?actions=vfs.drive.use')
            .flush({ results: [{ action: 'vfs.drive.use', state: 'allowed' }] });
        TestBed.inject(HttpTestingController).expectOne('/api/v1/vfs/spaces').flush({ spaces: [{ key: 'personal', root: '/home/u1' }, { key: 'shared', root: '/docs' }] });
        await settle();
    }
    const address = (): string => TestBed.inject(Router).url;

    it('opens the folder its address names, and no other', async () => {
        await open('/files/personal/docs');
        expect(opened).toEqual(['/home/u1/docs']);
        expect(address()).toBe('/files/personal/docs');
    });

    it('an address without a folder takes the one opened; the old address leads here', async () => {
        await open('/vfs');
        expect(address()).toBe('/files/personal');
        expect(drawn).toBe(1);
    });

    it('writes each folder opened, and Back and Forward walk them on the same page', async () => {
        await open('/files/personal');
        state.open('/home/u1/docs'); await settle();
        state.open('/docs/hr'); await settle();
        expect(address()).toBe('/files/shared/hr');
        const location = TestBed.inject(Location);
        location.back(); await settle();
        expect([address(), current()]).toEqual(['/files/personal/docs', '/home/u1/docs']);
        location.back(); await settle();
        expect([address(), current()]).toEqual(['/files/personal', '/home/u1']);
        location.forward(); await settle();
        expect([address(), current()]).toEqual(['/files/personal/docs', '/home/u1/docs']);
        expect(drawn).toBe(1);
    });

    it('folders opened faster than the address follows end at the last one', async () => {
        await open('/files/personal');
        for (const path of ['/docs', '/docs/a', '/docs/b']) { state.open(path); TestBed.tick(); }
        await settle();
        expect([address(), current()]).toEqual(['/files/shared/b', '/docs/b']);
    });

    it('a page that has no folder yet writes no address, and writes the first one when it comes', async () => {
        await open('/files/personal/docs');
        current.set(''); await settle();
        expect(address()).toBe('/files/personal/docs');
        state.open('/docs'); await settle();
        expect(address()).toBe('/files/shared');
    });

    it('a name that is none opens the folder the page falls back to', async () => {
        await open('/files/a%2Fb');
        expect(opened).toEqual(['/home/u1']);
        expect(address()).toBe('/files/personal');
    });
});
