import { TestBed } from '@angular/core/testing';
import { CentrifugoClientService } from '@coolms/ui-angular';
import { NEVER } from 'rxjs';

import { CalendarLiveEventsService } from './calendar-live-events.service';

/** One calendar is watched by the page's grid, its small calendar and the side panel at once. */
describe('CalendarLiveEventsService', () => {
    let handlers: Set<(ctx: { data: unknown }) => void>;
    let state: 'subscribed' | 'unsubscribed';
    let live: CalendarLiveEventsService;

    beforeEach(() => {
        handlers = new Set();
        state = 'unsubscribed';
        const channel = {
            get state() { return state; },
            on: (_: string, handler: (ctx: { data: unknown }) => void) => handlers.add(handler),
            off: (_: string, handler: (ctx: { data: unknown }) => void) => handlers.delete(handler),
            subscribe: () => (state = 'subscribed'),
            unsubscribe: () => (state = 'unsubscribed'),
        };
        TestBed.configureTestingModule({
            providers: [{ provide: CentrifugoClientService, useValue: {
                connect: () => Promise.resolve(),
                getOrCreateSubscription: () => channel,
                resubscribedTo: () => NEVER,
            } }],
        });
        live = TestBed.inject(CalendarLiveEventsService);
    });

    const publish = (): void => {
        if (state === 'subscribed') handlers.forEach(handler => handler({ data: {} }));
    };

    it('goes on for the grid after the side panel closes, and ends with the last watcher', async () => {
        const heard: string[] = [];
        const grid = live.watchItems('cal-1').subscribe(() => heard.push('grid'));
        const panel = live.watchItems('cal-1').subscribe(() => heard.push('panel'));
        await Promise.resolve();

        publish();
        expect(heard).toEqual(['grid', 'panel']);

        panel.unsubscribe();
        publish();
        expect(heard).toEqual(['grid', 'panel', 'grid']);

        grid.unsubscribe();
        expect(state).toBe('unsubscribed');
        expect(handlers.size).toBe(0);
    });

    it('starts again for a watcher that comes after all have left', async () => {
        live.watchItems('cal-1').subscribe().unsubscribe();
        let heard = 0;
        live.watchItems('cal-1').subscribe(() => heard++);
        await Promise.resolve();

        publish();
        expect(heard).toBe(1);
    });
});
