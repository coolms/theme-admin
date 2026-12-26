import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Store } from '@ngxs/store';
import { combineLatest, distinctUntilChanged, EMPTY, map, switchMap } from 'rxjs';
import { AuthState, ElevationService, NaviGraphService } from '@coolms/core-angular';
import { DrawerService } from '@coolms/ui-angular';
import { DynamicChatQuickPanelComponent } from './dynamic-chat-quick-panel.component';
import { navLocked, navOffers } from '../../shell/nav-offers';
import { afterElevation } from '../../shell/after-elevation';
import { VisitorQueueService } from './visitor-queue.service';

/**
 * DynamicChat agent-queue quick-access icon for the admin topbar,
 * of the ambient-chat redesign). Opens {@link DynamicChatQuickPanelComponent}
 * in the global right drawer -- a from-anywhere visitor-queue launcher. As of
 * this is the PRIMARY entry (it has no left-sidebar item); the icon carries
 * the number of conversations that wait for this person: the ones nobody has
 * taken, and their own where the visitor wrote something they have not opened.
 *
 * The number comes from the shared list of {@link VisitorQueueService}: a failed
 * fetch leaves the last count rather than flashing to zero. Hidden until a user
 * is in scope.
 */
@Component({
    selector: 'app-dynamic-chat-quick-access',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (signedIn() && (offered() || locked())) {
            <button type="button"
                    class="btn btn-sm position-relative text-white"
                    style="background: rgba(255,255,255,.08);
                           border: 1px solid var(--cms-chrome-edge);
                           border-radius: 20px; padding: 4px 10px"
                    [title]="locked() ? 'Visitor Chat: needs an elevated session' : words()"
                    [attr.aria-label]="locked() ? 'Visitor Chat, needs an elevated session' : words()"
                    (click)="onClick()">
                <i class="bi bi-headset" style="font-size:.9rem"></i>
                @if (locked()) {
                    <i class="bi bi-lock-fill position-absolute" aria-hidden="true"
                       style="font-size:.55rem; top:-3px; right:-3px"></i>
                }
                @if (waiting() > 0) {
                    <span class="badge rounded-pill bg-danger position-absolute" aria-hidden="true"
                          style="top:-5px; right:-5px; font-size:.6rem; padding:.2em .4em; line-height:1">
                        {{ waiting() > 99 ? '99+' : waiting() }}
                    </span>
                }
            </button>
        }
    `,
})
export class DynamicChatQuickAccessComponent {
    private readonly drawer     = inject(DrawerService);
    private readonly store      = inject(Store);
    private readonly queue      = inject(VisitorQueueService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly elevation  = inject(ElevationService);
    private readonly nav        = inject(NaviGraphService).adminNav;

    /**
     * Its module's item in the admin navigation, as the server answered it to this account: outside the module's
     * group every call this tile makes is refused, so it neither shows nor asks. Allowed only:
     * the badge's polling and subscription start on this, never on a locked item.
     */
    readonly offered = navOffers(this.nav, '/api/v1/dynamic-chat/agent/conversations');

    /** The same item answered 'elevate': shown with a lock, and opening it asks for elevation first. */
    readonly locked = navLocked(this.nav, '/api/v1/dynamic-chat/agent/conversations');

    readonly signedIn = computed<boolean>(() => !!this.store.selectSnapshot(AuthState.currentUser)?.id);

    /** How many conversations wait for this person. */
    protected readonly waiting = this.queue.waitingForMe;

    /** The button's name, with the number in it: the badge itself is a picture of it. */
    protected readonly words = computed(() => {
        const n = this.waiting();
        return n === 0 ? 'Visitor Chat' : `Visitor Chat: ${n} ${n === 1 ? 'conversation waits' : 'conversations wait'} for you`;
    });

    constructor() {
        // Watched while a person is signed in who may read it; without one (the login render before AuthState hydrates)
        // nothing is asked, and the list of the person before is gone.
        combineLatest([this.store.select(AuthState.currentUser), toObservable(this.offered)])
            .pipe(
                map(([user, offered]) => (offered ? user?.id ?? null : null)),
                distinctUntilChanged(),
                switchMap(meId => (meId === null ? EMPTY : this.queue.watch())),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe();
    }

    onClick(): void {
        if (this.locked()) {
            afterElevation(this.elevation, () => this.openPanel());
            return;
        }
        this.openPanel();
    }

    openPanel(): void {
        this.drawer.open(DynamicChatQuickPanelComponent, {}, 'Visitor Chat');
    }
}
