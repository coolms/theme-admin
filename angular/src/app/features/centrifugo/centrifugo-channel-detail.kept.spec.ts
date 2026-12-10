import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { CentrifugoAdminService, ConfirmDialogService, ToastService } from '@coolms/ui-angular';
import { CentrifugoChannelDetailComponent, namespaceOf, notKept } from './centrifugo-channel-detail.component';

/**
 * A channel's page shows the sections its namespace keeps: no Presence where the namespace keeps no presence, no
 * History where it keeps no history; a refusal the server words (409 not-kept) shows its own sentence.
 */
describe('CentrifugoChannelDetailComponent -- the sections its namespace keeps', () => {
    const NOT_KEPT = new HttpErrorResponse({
        status: 409,
        error: { type: '/errors/centrifugo/not-kept', detail: 'This channel keeps no presence: its namespace "notifications" is set without it.' },
    });

    function open(channel: string, namespaces: unknown, presence = of({ count: 0, presence: {} }), history = of({ count: 0, publications: [] })) {
        const admin = {
            getNamespaces: jasmine.createSpy('getNamespaces').and.returnValue(of(namespaces)),
            getChannelPresence: jasmine.createSpy('getChannelPresence').and.returnValue(presence),
            getChannelHistory: jasmine.createSpy('getChannelHistory').and.returnValue(history),
            disconnect: () => of(null),
        };
        TestBed.configureTestingModule({
            imports: [CentrifugoChannelDetailComponent],
            providers: [
                provideRouter([]),
                { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ name: channel }) } } },
                { provide: CentrifugoAdminService, useValue: admin },
                { provide: ToastService, useValue: { success: () => undefined, error: () => undefined } },
                { provide: ConfirmDialogService, useValue: { open: () => of(false) } },
            ],
        });
        const f = TestBed.createComponent(CentrifugoChannelDetailComponent);
        f.detectChanges();
        return { f, admin, el: f.nativeElement as HTMLElement };
    }

    it('reads the namespace before a colon, or before the first dot', () => {
        expect(namespaceOf('chat:room-1')).toBe('chat');
        expect(namespaceOf('notifications.broadcast')).toBe('notifications');
        expect(namespaceOf('plain')).toBe('');
    });

    it('takes the server\'s sentence only from a 409 not-kept', () => {
        expect(notKept(NOT_KEPT)).toContain('keeps no presence');
        expect(notKept(new HttpErrorResponse({ status: 503, error: { detail: 'down' } }))).toBeNull();
    });

    it('leaves out Presence and History where the namespace keeps neither, and asks for neither', () => {
        const { el, admin } = open('notifications.broadcast', { namespaces: [{ name: 'notifications', presence: false, historySize: 0 }] });
        expect(admin.getChannelPresence).not.toHaveBeenCalled();
        expect(admin.getChannelHistory).not.toHaveBeenCalled();
        expect(el.textContent).not.toContain('Presence');
        expect(el.textContent).not.toContain('History');
    });

    it('shows both where the namespace keeps them, and reads both', () => {
        const { admin } = open('chat:room-1', { namespaces: [{ name: 'chat', presence: true, historySize: 100 }] });
        expect(admin.getChannelPresence).toHaveBeenCalled();
        expect(admin.getChannelHistory).toHaveBeenCalled();
    });

    it('a refusal the server words shows its sentence', () => {
        const { f, el } = open('mystery.x', { namespaces: [] }, throwError(() => NOT_KEPT));
        f.detectChanges();
        expect(el.querySelector('[data-test="presence-not-kept"]')?.textContent).toContain('keeps no presence');
    });
});
