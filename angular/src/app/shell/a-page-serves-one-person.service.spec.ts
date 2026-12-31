import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router } from '@angular/router';
import { Actions, Store } from '@ngxs/store';
import { BehaviorSubject, Subject } from 'rxjs';
import { Login, SetTokens } from '@coolms/core-angular';

import { APageServesOnePerson } from './a-page-serves-one-person.service';

/** Another person's sign-in loads the page anew where it leads; the same person's, and the first one's, do not. */
describe('APageServesOnePerson', () => {
    let user: BehaviorSubject<{ id: string } | null>;
    let actions: Subject<unknown>;
    let events: Subject<unknown>;
    let opened: string[];
    let reloads: number;

    beforeEach(() => {
        user = new BehaviorSubject<{ id: string } | null>(null);
        actions = new Subject();
        events = new Subject();
        opened = [];
        reloads = 0;
        TestBed.configureTestingModule({
            providers: [
                { provide: Store, useValue: { select: () => user } },
                { provide: Actions, useValue: actions },
                { provide: Router, useValue: { events } },
                { provide: Location, useValue: { prepareExternalUrl: (url: string) => `/base${url}` } },
            ],
        });
        const page = { location: { assign: (url: string) => opened.push(url), reload: () => reloads++ } };
        const service = TestBed.inject(APageServesOnePerson);
        // The page of the test itself must stay where it is.
        Object.defineProperty(service, 'document', { value: page });
        service.start();
    });

    const done = (action: unknown): void => actions.next({ action, status: 'SUCCESSFUL' });
    const signIn = (id: string, to = '/pages'): void => {
        user.next({ id });
        done(new Login('someone', 'something'));
        events.next(new NavigationStart(1, to));
    };

    it('walks on as before for the first person', () => {
        signIn('anna');

        expect(opened).toEqual([]);
    });

    it('walks on as before when the same person signs in again', () => {
        signIn('anna');
        user.next(null);
        signIn('anna');

        expect(opened).toEqual([]);
    });

    it('loads the address the sign-in leads to when another person signs in', () => {
        signIn('anna');
        user.next(null);
        signIn('boris', '/vfs?path=a');

        expect(opened, 'under the address the console is served at').toEqual(['/base/vfs?path=a']);
        expect(reloads).toBe(0);
    });

    it('loads the page anew when another tab signed another person in', () => {
        signIn('anna');
        user.next({ id: 'boris' });
        done(new SetTokens({} as never));

        expect(reloads).toBe(1);
    });

    it('stays when another tab renewed the tokens of the same person', () => {
        signIn('anna');
        user.next({ id: 'anna' });
        done(new SetTokens({} as never));

        expect(reloads).toBe(0);
    });
});
