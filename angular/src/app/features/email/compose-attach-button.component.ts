import { ChangeDetectionStrategy, Component, ElementRef, ViewChild, inject, input, signal } from '@angular/core';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition, Overlay } from '@angular/cdk/overlay';
import { FLOATING_BELOW_THEN_ABOVE } from '@coolms/ui-angular';
import { FloatingMenus } from '@coolms/core-angular';
import { ComposeAttachmentsComponent } from './compose-attachments.component';

/** Above the button, below it where there is no room above: the same shapes as the kit's, the other way round. */
const ABOVE_THEN_BELOW: ConnectedPosition[] = [FLOATING_BELOW_THEN_ABOVE[1], FLOATING_BELOW_THEN_ABOVE[0]];

/**
 * Attach as an icon: a button labelled "Attach files" opening From device and From files, for a composer whose files
 * (the chips and the size meter) are drawn elsewhere by its `app-compose-attachments`, which does the attaching.
 */
@Component({
    selector: 'app-compose-attach-button',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [CdkConnectedOverlay, CdkOverlayOrigin],
    template: `
        <div class="cab" (focusout)="onFocusOut($event)" (keydown.escape)="close($event)">
            <button #trigger type="button" class="cms-btn cms-btn-ghost cab__btn" data-test="attach-button"
                    cdkOverlayOrigin #anchor="cdkOverlayOrigin"
                    aria-label="Attach files" title="Attach files" aria-haspopup="menu"
                    [attr.aria-expanded]="open()" (click)="open.set(!open())">
                <i class="bi bi-paperclip" aria-hidden="true"></i>
            </button>
            <!-- The menu floats in the overlay layer against the button, never cut off by the composer's box. -->
            <ng-template cdkConnectedOverlay (detach)="open.set(false)"
                         (overlayOutsideClick)="onOutside($event)"
                         [cdkConnectedOverlayOrigin]="anchor"
                         [cdkConnectedOverlayOpen]="open()"
                         [cdkConnectedOverlayPositions]="up() ? abovePositions : belowPositions"
                         [cdkConnectedOverlayScrollStrategy]="reposition"
                         [cdkConnectedOverlayPush]="true">
                <div class="cab__menu" role="menu" aria-label="Attach files" data-test="attach-button-menu"
                     (focusout)="onFocusOut($event)" (keydown.escape)="closeToButton($event)">
                    <button type="button" role="menuitem" class="cab__item" data-test="attach-button-device"
                            (click)="fromDevice()">
                        <i class="bi bi-upload" aria-hidden="true"></i> From device
                    </button>
                    <button type="button" role="menuitem" class="cab__item" data-test="attach-button-files"
                            (click)="fromFiles()">
                        <i class="bi bi-folder2-open" aria-hidden="true"></i> From files
                    </button>
                </div>
            </ng-template>
        </div>
    `,
    styles: [`
        :host { display: inline-flex; flex: 0 0 auto; }
        .cab { display: inline-flex; }
        .cab__btn {
            justify-content: center; width: 36px; height: 36px; padding: 0;
        }
        .cab__btn .bi { font-size: 1.05rem; }
        .cab__menu {
            display: flex; flex-direction: column; min-width: 12rem; padding: 4px;
            background: var(--cms-surface); border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius); box-shadow: var(--cms-shadow-md);
        }
        .cab__item {
            display: flex; align-items: center; gap: 8px; min-height: 2.25rem; padding: 4px 10px;
            border: 0; border-radius: var(--cms-radius-sm); background: none; color: var(--cms-text);
            font: inherit; text-align: start; cursor: pointer;
        }
        .cab__item:hover, .cab__item:focus-visible { background: var(--cms-bg-hover); }
        @media (max-width: 599.98px) {
            .cab__btn, .cab__item { min-width: var(--cms-touch-target-min); min-height: var(--cms-touch-target-min); }
        }
    `],
})
export class ComposeAttachButtonComponent {
    /** The composer's attachments, which attach what is chosen. */
    readonly target = input.required<ComposeAttachmentsComponent>();
    /** The menu opens above the button (a footer at the bottom of the screen). */
    readonly up = input(true);
    readonly open = signal(false);

    @ViewChild('trigger') private triggerRef?: ElementRef<HTMLButtonElement>;

    /** Above the button first, or below it first; either flips where there is no room. */
    protected readonly abovePositions = ABOVE_THEN_BELOW;
    protected readonly belowPositions = FLOATING_BELOW_THEN_ABOVE;
    /** The menu follows the button when the page scrolls. */
    protected readonly reposition = inject(Overlay).scrollStrategies.reposition();
    /** One floating menu open in the whole app: opening another closes this one, the focus left where it is. */
    protected readonly releaseFloating = inject(FloatingMenus).track(() => this.open(), () => this.open.set(false));

    /** Focus leaving both the button and the menu closes the menu. */
    protected onFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget;
        if (!(next instanceof Element)) {
            return;
        }
        if (next.closest('.cab__menu') !== null || this.triggerRef?.nativeElement.contains(next)) {
            return;
        }
        this.open.set(false);
    }

    /** A press outside the menu closes it; a press on the button is the button's own toggle. */
    protected onOutside(event: MouseEvent): void {
        const target = event.target;
        if (target instanceof Node && this.triggerRef?.nativeElement.contains(target)) {
            return;
        }
        this.open.set(false);
    }

    protected close(event: Event): void {
        if (!this.open()) {
            return;
        }
        event.stopPropagation();
        this.open.set(false);
    }

    /** Escape in the menu closes it and gives the focus back to the button. */
    protected closeToButton(event: Event): void {
        this.close(event);
        this.triggerRef?.nativeElement.focus({ preventScroll: true });
    }

    protected fromDevice(): void {
        this.open.set(false);
        this.target().chooseFromDevice();
    }

    protected fromFiles(): void {
        this.open.set(false);
        void this.target().chooseFromFiles();
    }
}
