/**
 * The message frame grows to its document's height and never scrolls itself, so the message pane keeps one scroll
 * region (contract `pane-toolbar`, mail "message pane scroll", form (a)).
 *
 * The frame's sandbox never has allow-scripts: no script ever runs inside it, and the host reads its
 * document from outside. The height is read when the frame loads, again as the frame's width changes (a ResizeObserver
 * on the frame: a narrower frame rewraps its text taller), as its document changes (a MutationObserver on it) and as
 * an image in it loads or fails -- each time on the next animation
 * frame, or after FIT_FALLBACK_MS where no frame comes first, and written only when it moves by a whole pixel. The document itself is not given to a ResizeObserver: the
 * page's observer watching an element of another document is reported as a resize loop by the browser, whatever the
 * callback does.
 *
 * Each fit first fits the message to the frame's width by the rule every host shares (fitWideMail, from
 * coolms/design-tokens): a layout wider than the frame is zoomed whole, a wide data table or code is put in a box that
 * scrolls sideways with a shade at the side there is more, and a message that fits is left alone. A box's own scroll
 * marks its frame at once.
 *
 * Links: the frame may open nothing itself, so the host listens for clicks on its links, keeps the frame from
 * following them, and opens an http(s) or mailto address in a new tab with no opener and no referrer. Any other
 * scheme (javascript:, data:, file:, ...) does nothing.
 */
import { MAIL_WIDE_BOX, fitWideMail, markWideBox } from '../../../vendor/design-tokens/dist/mail-frame.js';

/** How long a change waits for an animation frame before the frame is measured without one. */
export const FIT_FALLBACK_MS = 100;

export class MessageFrameFit {
    private watch: ResizeObserver | null = null;
    private mutations: MutationObserver | null = null;
    private unlisten: (() => void) | null = null;
    private cancel: (() => void) | null = null;

    constructor(private readonly open: (url: string) => void = url => { window.open(url, '_blank', 'noopener,noreferrer'); }) {}

    /** Fits this frame now and follows it; a frame fitted before is let go. */
    follow(frame: HTMLIFrameElement): void {
        this.stop();
        const doc = frame.contentDocument;
        if (doc === null || doc.documentElement === null) {
            return;
        }
        const fit = (): void => {
            // A fit scheduled for a document the frame no longer shows does nothing.
            if (frame.contentDocument !== doc) {
                return;
            }
            // The message fitted to the frame's width first (at the width of the last fit, only its marks are read).
            fitWideMail(doc, frame.clientWidth);
            // The frame's own border (and padding), whatever its box-sizing: its content box must hold the document.
            const height = frameContentHeight(doc) + (frame.offsetHeight - frame.clientHeight);
            // Written only when it moves by a whole pixel, so the observer settles instead of chasing subpixels.
            if (height > 0 && Math.abs(height - frame.getBoundingClientRect().height) >= 1) {
                frame.style.height = `${height}px`;
            }
        };
        // Observed sizes are written on the next frame, never inside the observer's own delivery: a height written
        // there can resize what is observed in the same delivery, which the browser reports as a loop.
        // One fit on the next animation frame, or after FIT_FALLBACK_MS where no frame comes first (a browser that draws
        // no frame for a while, as a headless one may): a change is never left unmeasured for want of a frame. Whichever
        // fires first fits and cancels the other.
        let pending = 0;
        let fallback: ReturnType<typeof setTimeout> | null = null;
        const settle = (): void => {
            if (pending !== 0) {
                cancelAnimationFrame(pending);
                pending = 0;
            }
            if (fallback !== null) {
                clearTimeout(fallback);
                fallback = null;
            }
        };
        const now = (): void => {
            settle();
            fit();
        };
        const later = (): void => {
            if (pending === 0 && fallback === null) {
                pending = requestAnimationFrame(now);
                fallback = setTimeout(now, FIT_FALLBACK_MS);
            }
        };
        this.cancel = settle;
        fit();
        if (typeof ResizeObserver !== 'undefined') {
            this.watch = new ResizeObserver(later);
            this.watch.observe(frame);
        }
        if (typeof MutationObserver !== 'undefined') {
            this.mutations = new MutationObserver(later);
            this.mutations.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
        }
        // An image loading or failing, now or added later: neither event bubbles, so both are caught on their way
        // down. A failed image changes the height too (its box falls back to its alt text or nothing), and missing it
        // would clip the end of the message.
        doc.addEventListener('load', later, true);
        doc.addEventListener('error', later, true);
        const onClick = (event: MouseEvent): void => {
            const link = linkOf(event.target);
            if (link === null) {
                return;
            }
            event.preventDefault();
            const url = openableUrl(link.href);
            if (url !== null) {
                this.open(url);
            }
        };
        doc.addEventListener('click', onClick);
        // A box's own scroll marks its frame at once; scroll does not bubble, so it is caught on its way down.
        const onScroll = (event: Event): void => {
            const box = event.target as { classList?: DOMTokenList } | null;
            if (box !== null && box.classList?.contains(MAIL_WIDE_BOX) === true) {
                markWideBox(box as HTMLElement);
            }
        };
        doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
        this.unlisten = () => {
            doc.removeEventListener('click', onClick);
            doc.removeEventListener('scroll', onScroll, true);
            doc.removeEventListener('load', later, true);
            doc.removeEventListener('error', later, true);
        };
    }

    stop(): void {
        this.cancel?.();
        this.cancel = null;
        this.watch?.disconnect();
        this.watch = null;
        this.mutations?.disconnect();
        this.mutations = null;
        this.unlisten?.();
        this.unlisten = null;
    }
}

/** The link a click landed in, read without the frame's own constructors (its realm is not the page's). */
function linkOf(target: EventTarget | null): { href: string } | null {
    const node = target as { closest?: (selector: string) => unknown } | null;
    if (node === null || typeof node.closest !== 'function') {
        return null;
    }
    const link = node.closest('a[href], area[href]') as { href?: unknown } | null;

    return link !== null && typeof link.href === 'string' ? { href: link.href } : null;
}

/** The address a message link may open: http(s) and mailto only, as written; anything else is null. */
export function openableUrl(href: string): string | null {
    let url: URL;
    try {
        url = new URL(href);
    } catch {
        return null;
    }

    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:' ? url.href : null;
}

/**
 * The height the frame's document takes: its root element's own box, which an auto height sizes to the content and
 * never to the frame (`scrollHeight` would never come down below the frame's current height). Whole pixels, up.
 */
export function frameContentHeight(doc: Document): number {
    return Math.ceil(doc.documentElement.getBoundingClientRect().height);
}
