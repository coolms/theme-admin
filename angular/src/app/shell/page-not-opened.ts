import { DOCUMENT, Location } from '@angular/common';
import { inject } from '@angular/core';
import type { NavigationError } from '@angular/router';
import { NativeDialogService, ToastService, UnsavedChangesService } from '@coolms/ui-angular';
import { MAY_BE_UPDATED, NO_CONNECTION, partNotFetched } from '../shared/part-not-fetched';

/** The address the browser was asked to load after its page could not be opened, for the page that comes next. */
const RELOADED_FOR = 'admin.reloadedFor';

/**
 * The router's answer to a page that could not be opened because its part of the admin could not be fetched, as in a
 * tab from before an update: the person is told and offered a reload at the address asked for. Nothing reloads by
 * itself, and unsaved changes are asked about first. Any other failure is left as it is.
 *
 * Still not opened right after that reload, the page says so and offers the start page: a second reload would not help.
 */
export function pageNotOpened(error: NavigationError): void {
    if (!partNotFetched(error.error)) return;

    const window = inject(DOCUMENT).defaultView;
    const dialogs = inject(NativeDialogService);
    const toast = inject(ToastService);
    const unsaved = inject(UnsavedChangesService);
    const location = inject(Location);
    if (window === null) return;
    if (!window.navigator.onLine) {
        toast.error(NO_CONNECTION, 'This page could not be opened');
        return;
    }

    const address = location.prepareExternalUrl(error.url);
    // The first navigation of a loaded page is the only one a reload can have led to.
    const again = error.id === 1 && window.sessionStorage.getItem(RELOADED_FOR) === address;
    window.sessionStorage.removeItem(RELOADED_FOR);
    if (again) {
        void dialogs.confirm({
            title: 'This page could not be opened',
            message: 'Reloading did not help. Try again later.',
            confirmLabel: 'Go to the start page',
            cancelLabel: '',
            // Closed any other way it leads there too: there is no page under this message.
        }).then(() => load(window, location.prepareExternalUrl('/')));
        return;
    }
    void dialogs.confirm({
        title: 'This page could not be opened',
        message: MAY_BE_UPDATED,
        confirmLabel: 'Reload',
    }).then(async reload => {
        // The answer given when the page was left counts for this navigation too: nobody is asked twice.
        if (!reload || !await unsaved.mayLeave(error.id)) return;
        window.sessionStorage.setItem(RELOADED_FOR, address);
        load(window, address);
    });
}

/** Loads the address. One that differs from the page's own only after its "#" would load nothing by itself. */
function load(window: Window, address: string): void {
    const to = new URL(address, window.location.href);
    if (to.pathname !== window.location.pathname || to.search !== window.location.search) {
        window.location.assign(address);
        return;
    }
    window.history.replaceState(window.history.state, '', address);
    window.location.reload();
}
