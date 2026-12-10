import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Store } from '@ngxs/store';
import { ElevationService } from '@coolms/core-angular';
import { NEVER, Observable } from 'rxjs';
import { RealtimeChannelsService } from './realtime-channels.service';

/**
 * The console subscribes to exactly the standing channels the server hands this person, and to no other; the list is
 * read again when elevation changes it.
 */
describe('RealtimeChannelsService -- only the standing channels the server hands', () => {
    const URL = '/api/v1/centrifugo/channels';
    let http: HttpTestingController;
    let elevated: ReturnType<typeof signal<boolean>>;
    let channels: RealtimeChannelsService;

    beforeEach(() => {
        elevated = signal(false);
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ElevationService, useValue: { elevated: () => elevated() } },
            ],
        });
        http = TestBed.inject(HttpTestingController);
        channels = TestBed.inject(RealtimeChannelsService);
    });

    afterEach(() => http.verify());

    /** A channel's subscription, counting when it is opened and closed. */
    function counted(): { stream: Observable<never>; opened: () => number; closed: () => number } {
        let opened = 0;
        let closed = 0;
        const stream = new Observable<never>(() => {
            opened++;
            const inner = NEVER.subscribe();
            return () => { closed++; inner.unsubscribe(); };
        });
        return { stream, opened: () => opened, closed: () => closed };
    }

    it('says which channels are given: a given one yes, one the server did not hand no', () => {
        const seen: string[] = [];
        channels.allows('email.user.u1').subscribe(ok => seen.push(`email ${ok}`));
        channels.allows('notifications.user.u1').subscribe(ok => seen.push(`notifications ${ok}`));
        TestBed.flushEffects();
        http.expectOne(URL).flush({ channels: ['notifications.broadcast', 'notifications.user.u1'] });
        expect(seen).toEqual(['email false', 'notifications true']);
    });

    it('the gate opens a given channel, and never one not handed', () => {
        const given = counted();
        const other = counted();
        channels.gate('notifications.user.u1', given.stream).subscribe();
        channels.gate('email.user.u1', other.stream).subscribe();
        TestBed.flushEffects();
        http.expectOne(URL).flush({ channels: ['notifications.user.u1'] });
        expect(given.opened()).toBe(1);
        expect(other.opened()).withContext('not handed: never subscribed').toBe(0);
    });

    it('elevation reads the list again: a channel it hands opens, one it takes away closes', () => {
        const mail = counted();
        const ring = counted();
        channels.gate('email.user.u1', mail.stream).subscribe();
        channels.gate('rtc.user.u1', ring.stream).subscribe();
        TestBed.flushEffects();
        http.expectOne(URL).flush({ channels: ['rtc.user.u1'] });
        expect([mail.opened(), ring.opened()]).toEqual([0, 1]);

        elevated.set(true);
        TestBed.flushEffects();
        http.expectOne(URL).flush({ channels: ['email.user.u1'] });
        expect(mail.opened()).withContext('handed with elevation').toBe(1);
        expect(ring.closed()).withContext('no longer handed').toBe(1);
    });

    it('a server without the route subscribes as before; any other failure subscribes to nothing', () => {
        const seen: boolean[] = [];
        channels.allows('calls.broadcast').subscribe(ok => seen.push(ok));
        TestBed.flushEffects();
        http.expectOne(URL).flush({}, { status: 404, statusText: 'Not Found' });
        expect(seen).toEqual([true]);

        elevated.set(true);
        TestBed.flushEffects();
        http.expectOne(URL).flush({}, { status: 500, statusText: 'Server Error' });
        expect(seen).toEqual([true, false]);
    });
});
