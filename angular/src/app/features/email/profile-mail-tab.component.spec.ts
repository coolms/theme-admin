import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ErrorHandlerService } from '@coolms/core-angular';
import { ToastService, UnsavedChangesService } from '@coolms/ui-angular';

import { EmailService } from './email.service';
import { EmailMailboxDto } from './email.types';
import {
    MAIL_PREFERENCE_DEFAULTS,
    MailPreferences,
    MailPreferencesChangedError,
    MailPreferencesService,
} from './mail-preferences.service';
import { ProfileMailTabComponent, mailPreferencesPatch } from './profile-mail-tab.component';

/**
 * The Mail pane of My Profile: the default mailbox (only one the person may send from) and remote images, read with
 * the section's version and saved naming it. A section saved elsewhere since is said with Reload and not saved over; a
 * change the server did not keep is said; a section that could not be read shows no form to save over it.
 */
describe('ProfileMailTabComponent -- the mail settings, saved over the version read', () => {
    const MAILBOXES: EmailMailboxDto[] = [
        { id: 'own', label: 'Mine', access: 'owner' },
        { id: 'sends', label: 'Shared, read and send', access: 'read_and_send' },
        { id: 'reads', label: 'Shared, read only', access: 'read_only' },
        { id: 'managed', label: 'Managed', access: 'manager' },
    ];
    let prefs: { read: Mock; save: Mock };
    let toast: SpyObj<ToastService>;

    function render(read = of({ prefs: MAIL_PREFERENCE_DEFAULTS, version: 's1' })): ComponentFixture<ProfileMailTabComponent> {
        prefs.read.mockReturnValue(read);
        const f = TestBed.createComponent(ProfileMailTabComponent);
        f.detectChanges();
        return f;
    }

    beforeEach(() => {
        prefs = { read: vi.fn(), save: vi.fn() };
        toast = createSpyObj<ToastService>('ToastService', ['success', 'error']);
        TestBed.configureTestingModule({
            imports: [ProfileMailTabComponent],
            providers: [
                { provide: MailPreferencesService, useValue: prefs },
                { provide: EmailService, useValue: { listReadableMailboxes: () => of(MAILBOXES) } },
                { provide: ToastService, useValue: toast },
                { provide: ErrorHandlerService, useValue: { humanize: () => 'failed' } },
            ],
        });
    });

    it('offers as default only a mailbox the person may send from', () => {
        const f = render();
        const options = Array.from((f.nativeElement as HTMLElement).querySelectorAll('#mail-default option')).map(o => o.textContent?.trim());

        expect(options).toEqual(['None', 'Mine', 'Shared, read and send']);
    });

    it('is asked about when the page is left with a change not saved', () => {
        const f = render();
        const unsaved = TestBed.inject(UnsavedChangesService);
        expect(unsaved.anyDirty()).toBe(false);

        f.componentInstance.set('defaultMailboxId', 'own');
        expect(unsaved.anyDirty()).toBe(true);

        f.destroy();
        expect(unsaved.anyDirty()).toBe(false);
    });

    it('saves only what changed, naming the version read; the answer becomes the read', () => {
        const stood: MailPreferences = { ...MAIL_PREFERENCE_DEFAULTS, defaultMailboxId: 'own' };
        prefs.save.mockReturnValue(of({ prefs: stood, version: 's2' }));
        const tab = render().componentInstance;

        tab.set('defaultMailboxId', 'own');
        tab.save();

        expect(prefs.save).toHaveBeenCalledExactlyOnceWith({ defaultMailboxId: 'own' }, 's1');
        expect(tab.read()).toEqual(stood);
        expect(tab.dirty()).toBe(false);
        expect(toast.success).toHaveBeenCalled();
    });

    it('saved elsewhere since: said, Save off, nothing sent again; Reload reads it again', () => {
        prefs.save.mockReturnValue(throwError(() => new MailPreferencesChangedError()));
        const f = render();
        const tab = f.componentInstance;

        tab.set('remoteImages', 'block');
        tab.save();
        f.detectChanges();

        expect(tab.changedElsewhere()).toBe(true);
        expect((f.nativeElement as HTMLElement).textContent).toContain('saved somewhere else since you opened them');
        tab.save();
        expect(prefs.save, 'a refused save is not sent again, even when asked').toHaveBeenCalledTimes(1);
        const saveButton = Array.from((f.nativeElement as HTMLElement).querySelectorAll('button'))
            .find(b => b.textContent?.includes('Save changes')) as HTMLButtonElement;
        expect(saveButton.disabled).toBe(true);

        prefs.read.mockClear();
        tab.load();
        expect(prefs.read).toHaveBeenCalledTimes(1);
        expect(tab.changedElsewhere()).toBe(false);
    });

    it('a change the server did not keep is said, not shown as saved', () => {
        prefs.save.mockReturnValue(of({ prefs: MAIL_PREFERENCE_DEFAULTS, version: 's2' }));
        const f = render();
        const tab = f.componentInstance;

        tab.set('defaultMailboxId', 'sends');
        tab.save();
        f.detectChanges();

        expect(tab.notStored()).toEqual(['The default mailbox was not stored: it is not one you may send from.']);
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('a section that could not be read shows no form to save over it', () => {
        const f = render(throwError(() => new Error('down')));
        const host = f.nativeElement as HTMLElement;

        expect(f.componentInstance.unreadable()).toBe(true);
        expect(host.querySelector('#mail-default')).toBeNull();
        expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent?.includes('Save changes'))).toBe(false);
    });

    it('the patch holds only the fields that differ from the read', () => {
        expect(mailPreferencesPatch(MAIL_PREFERENCE_DEFAULTS, MAIL_PREFERENCE_DEFAULTS)).toEqual({});
        expect(mailPreferencesPatch(MAIL_PREFERENCE_DEFAULTS, { ...MAIL_PREFERENCE_DEFAULTS, remoteImages: 'allow' }))
            .toEqual({ remoteImages: 'allow' });
    });

    it('the patch never holds the server\'s read-only rules, which make nothing to save', () => {
        const answered = {
            ...MAIL_PREFERENCE_DEFAULTS, remoteImagesEffective: 'allow', remoteImagesInstallation: 'allow',
        } as const;

        expect(mailPreferencesPatch(MAIL_PREFERENCE_DEFAULTS, answered)).toEqual({});
    });

    it('names the installation\'s rule on the choice that follows it, as the server answered it', () => {
        const installation = { ...MAIL_PREFERENCE_DEFAULTS, remoteImagesInstallation: 'block' } as const;
        const f = render(of({ prefs: installation, version: 's1' }));
        expect(f.componentInstance.imageChoices()[0].label).toBe('As the installation decides (now: blocked)');
    });

    it('names an installation that loads them, and nothing when the server did not say', () => {
        const installation = { ...MAIL_PREFERENCE_DEFAULTS, remoteImagesInstallation: 'allow' } as const;
        const f = render(of({ prefs: installation, version: 's1' }));
        expect(f.componentInstance.imageChoices()[0].label).toBe('As the installation decides (now: loaded)');
    });

    it('says only "as the installation decides" when the server did not name the rule', () => {
        const f = render(of({ prefs: MAIL_PREFERENCE_DEFAULTS, version: 's1' }));
        expect(f.componentInstance.imageChoices()[0].label).toBe('As the installation decides');
    });
});
