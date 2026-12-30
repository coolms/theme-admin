import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngxs/store';

import { VfsChmodDialogComponent } from './vfs-chmod-dialog.component';
import { VfsChownDialogComponent } from './vfs-chown-dialog.component';

const EVERYONE = 'Everyone who is signed in, including customers.';

describe('Whoever chooses the access of a group is told whom it includes', () => {
    const closed: unknown[] = [];
    const shown = (fixture: { nativeElement: unknown }) =>
        (fixture.nativeElement as HTMLElement).querySelector('.group-words')?.textContent?.trim();

    const permissions = (groupDescription?: string | null) => {
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogRef, useValue: { close: () => undefined } },
                { provide: DIALOG_DATA, useValue: { nodeName: 'a.txt', initialMode: '0640', isDirectory: false, groupDescription } },
            ],
        });
        const fixture = TestBed.createComponent(VfsChmodDialogComponent);
        fixture.detectChanges();
        return fixture;
    };

    it('in Permissions, in the words of the server', () => {
        expect(shown(permissions(EVERYONE))).toBe(`Group: ${EVERYONE}`);
    });

    it('and in Permissions nothing is said where the server says nothing', () => {
        expect(shown(permissions(null))).toBeUndefined();
    });

    it('in Ownership, for the group that is picked, not for the one before it', () => {
        closed.length = 0;
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ auth: { usersApi: '/api/users', groupsApi: '/api/groups' } }) } },
                { provide: DialogRef, useValue: { close: (answer: unknown) => closed.push(answer) } },
                { provide: DIALOG_DATA, useValue: { nodeName: 'a.txt', initialUid: 'u1', initialGid: 'g1', isDirectory: false } },
            ],
        });
        TestBed.overrideComponent(VfsChownDialogComponent, {
            // The two pickers ask for lists of their own, which is not the subject here.
            set: { template: '@if (groupWords(); as words) { <div class="group-words">{{ words }}</div> }', imports: [] },
        });
        const fixture = TestBed.createComponent(VfsChownDialogComponent);
        const http = TestBed.inject(HttpTestingController);
        fixture.detectChanges();

        const first = http.expectOne('/api/groups/g1');
        fixture.componentInstance.selectedGid.set('g2');
        fixture.detectChanges();
        expect(first.cancelled, 'the answer for the group before is not waited for').toBe(true);
        http.expectOne('/api/groups/g2').flush({ id: 'g2', description: EVERYONE });
        fixture.detectChanges();
        expect(shown(fixture)).toBe(EVERYONE);

        fixture.componentInstance.selectedGid.set('g3');
        fixture.detectChanges();
        expect(shown(fixture), 'the words of the group before are gone at once').toBeUndefined();
        http.expectOne('/api/groups/g3').flush(null, { status: 404, statusText: 'Not Found' });
        fixture.detectChanges();
        expect(shown(fixture)).toBeUndefined();

        fixture.componentInstance.confirm();
        expect(closed).toEqual([expect.objectContaining({ uid: 'u1', gid: 'g3' })]);
    });
});
