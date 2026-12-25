import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';
import { Observable, of, throwError } from 'rxjs';

import { VfsResourceMetaDialogComponent } from './vfs-resource-meta-dialog.component';

/** The window as a person sees it, with this answer about the node, and what was asked. */
function shown(answer: Observable<unknown>): { page: HTMLElement; asked: unknown[] } {
    const asked: unknown[] = [];
    const node = { name: 'login', path: '/api/v1/auth/login', description: 'Auth login', permissions: { write: true } };
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: { node } },
            { provide: DialogRef, useValue: { close: () => undefined } },
            { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
            { provide: HttpClient, useValue: { get: (...one: unknown[]) => { asked.push(one); return answer; } } },
        ],
    });
    const fixture = TestBed.createComponent(VfsResourceMetaDialogComponent);
    fixture.detectChanges();

    return { page: fixture.nativeElement as HTMLElement, asked };
}

const chips = (page: HTMLElement): string[] => [...page.querySelectorAll('.rmd-chip')].map((one) => one.textContent!.trim());

describe('The window of a route', () => {
    it('names the methods this route answers, not every method there is', () => {
        const { page, asked } = shown(of({ extras: { http_methods: ['POST'] } }));

        expect(asked).toEqual([['/api/v1/vfs/files', { params: { path: '/api/v1/auth/login' } }]]);
        expect(chips(page)).toEqual(['POST']);
        expect(page.textContent).toContain('Auth login');
    });

    it('offers nothing to type and nothing to save', () => {
        const { page } = shown(of({ extras: { http_methods: ['GET'] } }));

        expect(page.querySelectorAll('input, textarea')).toHaveLength(0);
        expect([...page.querySelectorAll('.cms-dialog-footer button')].map((one) => one.textContent!.trim())).toEqual(['Close']);
    });

    it('says nothing of the methods where the server does not tell them', () => {
        const { page } = shown(throwError(() => new HttpErrorResponse({ status: 403 })));

        expect(chips(page)).toEqual([]);
        expect(page.textContent).not.toContain('Methods');
        expect(page.textContent).toContain('/api/v1/auth/login');
    });
});
