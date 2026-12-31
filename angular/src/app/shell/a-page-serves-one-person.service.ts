import { DOCUMENT, Location } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { Actions, ofActionSuccessful, Store } from '@ngxs/store';
import { filter, take } from 'rxjs';
import { AuthState, Login, SetTokens } from '@coolms/core-angular';

/**
 * A loaded page serves one person. What it holds of them in memory (date formats, call and mail settings, lists read
 * once) goes with the page, so when another person signs in where someone was signed in before, the page is loaded
 * anew at the address the sign-in leads to. The same person signing in again changes nothing.
 *
 * Asked at the sign-in and not at the sign-out: a session ends in many ways, and each of them comes to a sign-in.
 */
@Injectable({ providedIn: 'root' })
export class APageServesOnePerson {
    private readonly store = inject(Store);
    private readonly actions = inject(Actions);
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly document = inject(DOCUMENT);

    private person: string | null = null;
    private another = false;
    private started = false;

    start(): void {
        if (this.started) return;
        this.started = true;
        this.store.select(AuthState.currentUser).subscribe(user => {
            const id = user?.id ?? null;
            if (id === null) return;
            this.another ||= this.person !== null && this.person !== id;
            this.person = id;
        });
        // The sign-in page goes on to the address asked for: that address is loaded, not walked to.
        this.actions.pipe(ofActionSuccessful(Login), filter(() => this.another)).subscribe(() => {
            this.router.events.pipe(
                filter((event): event is NavigationStart => event instanceof NavigationStart),
                take(1),
            ).subscribe(event => this.document.location.assign(this.location.prepareExternalUrl(event.url)));
        });
        // The tokens of another person, written by another tab: no navigation follows here.
        this.actions.pipe(ofActionSuccessful(SetTokens), filter(() => this.another)).subscribe(() => {
            this.document.location.reload();
        });
    }
}
