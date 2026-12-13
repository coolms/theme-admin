import { plainTextRuns, type TextRun } from '@coolms/editor-client/plain-text';
import { shownLink } from '@coolms/ui-client';

/** Text in these is left as it is: a link is one already, and code says what it says. */
const LEFT_ALONE = 'a, code, pre';

/** What a text must hold for a web or mail address to be in it. */
const MAY_HOLD = /:\/\/|www\.|@|&(?:#0*64|#x0*40|commat);/i;

/**
 * A message's stored HTML with the web and mail addresses in its text made links, opened in a new tab. The text between
 * tags is all it reads: nothing of it is read as HTML, and a link's target is only ever http:, https: or mailto:.
 * A link that shows its own long address, made here or written so, reads short ({@link shownLink}), the whole address
 * its title. Angular sanitises the result at the binding.
 */
export function linkifyMessageHtml(html: string): string {
    if (!MAY_HOLD.test(html)) return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        if ((node.parentElement?.closest(LEFT_ALONE) ?? null) === null) texts.push(node as Text);
    }
    let linked = false;
    for (const text of texts) {
        const runs = plainTextRuns(text.data);
        if (!runs.some(run => run.href !== undefined)) continue;
        linked = true;
        text.replaceWith(...runs.map(run => {
            if (run.href === undefined) return doc.createTextNode(run.text);
            const link = doc.createElement('a');
            link.href = run.href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            drawShort(link, run.text, run.href);
            return link;
        }));
    }
    let shortened = false;
    for (const link of Array.from(doc.body.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
        const text = link.textContent ?? '';
        if (shownLink(text, link.getAttribute('href') ?? '') !== text) {
            drawShort(link, text, link.getAttribute('href') ?? '');
            shortened = true;
        }
    }
    return linked || shortened ? doc.body.innerHTML : html;
}

/** A link's text, short when it shows its own long address, with the whole address as its title then. */
function drawShort(link: HTMLAnchorElement, text: string, href: string): void {
    const shown = shownLink(text, href);
    link.textContent = shown;
    if (shown !== text) link.title = href;
}

/** A word or a link of a plain body; a link shown short carries its whole address as its title. */
export type ShownRun = TextRun & { readonly title?: string };

/** A plain body as its words and links, a long address shown short. */
function shownRuns(body: string): readonly ShownRun[] {
    return plainTextRuns(body).map((run): ShownRun => {
        if (run.href === undefined) return run;
        const shown = shownLink(run.text, run.href);
        return shown === run.text ? run : { ...run, text: shown, title: run.href };
    });
}

/** A reading kept per body: a message is drawn again on every change. The map is dropped before it grows without end. */
function remembered<T>(read: (body: string) => T): (body: string | null) => T {
    const known = new Map<string, T>();
    return said => {
        const body = said ?? '';
        const before = known.get(body);
        if (before !== undefined) return before;
        const now = read(body);
        if (known.size >= 500) known.clear();
        known.set(body, now);
        return now;
    };
}

/** An HTML body with its addresses made links. */
export const linkedMessageHtml: (html: string | null) => string = remembered(linkifyMessageHtml);

/** A plain body as its words and links, a long address shown short. */
export const messageRuns: (body: string | null) => readonly ShownRun[] = remembered(shownRuns);
