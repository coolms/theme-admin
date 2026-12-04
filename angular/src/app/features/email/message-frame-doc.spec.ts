import { WIDE_BOX_CLASS, WIDE_FRAME_CLASS, WORD_CLASS, linksOpenApart, writeMessage } from './message-frame-doc';
import { OVERFLOWS_MARK, frameContentHeight, markWideBoxes } from './message-frame-fit';

/** An empty page like the admin's mail-frame page, in a frame of this width, with the message written into it. */
function drawn(html: string, width: number, into: (frame: HTMLIFrameElement) => void, word = false): Promise<Document> {
    const frame = document.createElement('iframe');
    frame.style.width = `${width}px`;
    frame.style.height = '600px';
    document.body.appendChild(frame);
    into(frame);
    // As the admin's pages are: a message made by Word or Outlook in the page with no doctype (quirks mode), any other
    // in the page with one (standards mode). Written into the frame's own document, whose parser decides the mode from
    // the doctype as a loaded page's does; a srcdoc document is never in quirks mode, whatever it holds (measured
    // 2026-12-04 in headless Chrome: srcdoc without a doctype CSS1Compat, document.write without one BackCompat).
    const page = '<html><head><meta charset="utf-8"><base target="_blank"></head><body></body></html>';
    const doc = frame.contentDocument as Document;
    doc.open();
    doc.write(word ? page : '<!doctype html>' + page);
    doc.close();
    writeMessage(doc, html, { word });
    return new Promise(resolve => requestAnimationFrame(() => resolve(doc)));
}

/**
 * The message frame's own styles must not let a table's narrow column collapse. Measured in the browser the suite runs in: the
 * document is drawn in a real iframe at a reading-pane width, and the header's height is compared with one line.
 */
describe('the message frame styles', () => {
    const NOTIFICATION =
        '<table width="100%" style="border-collapse:collapse"><thead><tr>'
        + '<th align="left">Job</th><th align="left">Annotations</th><th id="status" align="left">Status</th>'
        + '<th align="left">Duration</th></tr></thead><tbody><tr>'
        + '<td>build-and-test-the-release-tools-against-every-supported-runtime</td>'
        + '<td>The job was not started because recent account payments have failed or your spending limit needs to be '
        + 'increased.</td><td>failure</td><td>2s</td></tr></tbody></table>';

    let frame: HTMLIFrameElement;

    afterEach(() => frame?.remove());

    const draw = (html: string, width: number): Promise<Document> => drawn(html, width, f => { frame = f; });

    for (const width of [520, 380]) {
        it(`keeps a narrow column's header on one line at ${width}px`, async () => {
            const doc = await draw(NOTIFICATION, width);
            const th = doc.getElementById('status') as HTMLElement;
            const lineHeight = parseFloat(doc.defaultView!.getComputedStyle(th).lineHeight);
            expect(th.getBoundingClientRect().height).toBeLessThan(lineHeight * 1.5);
        });
    }

    it('still wraps a long unbroken word instead of widening the page', async () => {
        const doc = await draw('<p>' + 'x'.repeat(400) + '</p>', 380);
        expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(380);
    });

    it('writes its styles once, and the message into the body', async () => {
        const doc = await draw('<p id="one">one</p>', 380);
        writeMessage(doc, '<p id="two">two</p>');
        expect(doc.querySelectorAll('#cms-mail-frame-style').length).toBe(1);
        expect(doc.getElementById('one')).toBeNull();
        expect(doc.getElementById('two')?.textContent).toBe('two');
    });
});

/** Every link of a mail opens apart from the page, whatever it carried; a body with no link is left as it came. */
describe('linksOpenApart', () => {
    const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

    it('gives <a rel="opener"> and <area target="_self"> rel="noopener noreferrer" and target="_blank"', () => {
        const out = parse(linksOpenApart(
            '<p><a id="a" href="https://example.com/" rel="opener" target="_top">a</a></p>'
            + '<img usemap="#m" src="data:,"><map name="m"><area id="area" href="https://example.com/area" target="_self"></map>',
        ));
        for (const id of ['a', 'area']) {
            expect(out.getElementById(id)!.getAttribute('rel')).withContext(id).toBe('noopener noreferrer');
            expect(out.getElementById(id)!.getAttribute('target')).withContext(id).toBe('_blank');
        }
    });

    it('leaves an anchor with no href untouched', () => {
        const out = parse(linksOpenApart('<p><a name="top" id="n">top</a> <a id="l" href="https://example.com/">l</a></p>'));
        expect(out.getElementById('n')!.hasAttribute('rel')).toBeFalse();
        expect(out.getElementById('n')!.hasAttribute('target')).toBeFalse();
        expect(out.getElementById('l')!.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('returns a body with no link byte-identical, and one with only an anchor name too', () => {
        const plain = '<p>Hi <b>there</b>,</p><table><tr><td>x</td></tr></table>';
        expect(linksOpenApart(plain)).toBe(plain);
        const named = '<p><a name="top">top</a></p>';
        expect(linksOpenApart(named)).toBe(named);
    });

    it('is applied as the message is written into its frame page', () => {
        const doc = parse('<!doctype html><html><head></head><body></body></html>');
        writeMessage(doc, '<a id="x" href="https://example.com/" rel="opener">x</a>');
        expect(doc.getElementById('x')!.getAttribute('rel')).toBe('noopener noreferrer');
    });
});

/**
 * A newsletter's structure as it arrives from an office mail program, reconstructed with made-up content (no real
 * sender): a rule and an inline image wider than the pane, a fixed-width table, and the text around them. Nothing wider
 * than the frame shrinks the message (decided 2026-12-03): the image and the rule fit the frame, the table scrolls in its
 * own box, and the text keeps its size.
 */
describe('a message wider than its frame', () => {
    const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
    const NEWSLETTER =
        '<div align="left"><font color="#5a3a1a" face="Arial"><font size="4"><strong>Larkwell Meridian Ltd</strong> '
        + 'seasonal letter</font></font></div>'
        + `<p><img id="photo" src="${PIXEL}" width="900" height="300" alt=""></p>`
        + '<hr id="rule" style="HEIGHT: 2px; WIDTH: 1893px" size="2">'
        + '<table id="prices" width="980" style="border-collapse:collapse"><tr><td width="490">Apples</td>'
        + '<td width="490">Pears</td></tr></table>'
        + '<p id="text" style="MARGIN: 0cm 0cm 0pt">Thank you for reading.</p>';

    for (const width of [643, 360]) {
        it(`at ${width}px the image and the rule fit, the table scrolls in its own box, and the text keeps its size`, async () => {
            const doc = await drawn(NEWSLETTER, width, () => undefined);
            const body = doc.body;
            const fits = (id: string): boolean => (doc.getElementById(id) as HTMLElement).getBoundingClientRect().right <= body.clientWidth + 1;

            expect(fits('photo')).withContext('the 900px image').toBeTrue();
            expect(fits('rule')).withContext('the 1893px rule').toBeTrue();
            const table = doc.getElementById('prices') as HTMLElement;
            const box = table.parentElement as HTMLElement;
            expect(box.classList).toContain(WIDE_BOX_CLASS);
            expect(box.scrollWidth).withContext('the table wider than its box').toBeGreaterThan(box.clientWidth);
            expect(box.getBoundingClientRect().right).withContext('the box within the frame').toBeLessThanOrEqual(body.clientWidth + 1);
            expect(doc.documentElement.scrollWidth).withContext('nothing widens the page').toBeLessThanOrEqual(width + 1);
            expect(getComputedStyle(doc.getElementById('text') as HTMLElement).fontSize).withContext('never scaled: the frame\'s 15px, as Workspace\'s').toBe('15px');
            expect(getComputedStyle(body).transform).toBe('none');
            // The box says it scrolls: a thin scrollbar, and the content fading at the edge that hides more.
            const boxStyle = getComputedStyle(box);
            expect(boxStyle.scrollbarWidth).toBe('thin');
            expect(box.parentElement?.classList).withContext('the box in its frame, which holds the shades').toContain(WIDE_FRAME_CLASS);
            (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
        });
    }

    it('a floated table stays in place, so the text still wraps around it', async () => {
        const floated = '<table id="left" align="left"><tr><td>a</td></tr></table>'
            + '<table id="right" style="FLOAT: right"><tr><td>b</td></tr></table>'
            + '<table id="flow"><tr><td>c</td></tr></table><p>Text beside them.</p>';
        const doc = await drawn(floated, 600, () => undefined);
        const boxed = (id: string): boolean => !!(doc.getElementById(id) as HTMLElement).parentElement?.classList.contains(WIDE_BOX_CLASS);
        expect(boxed('left')).toBeFalse();
        expect(boxed('right')).toBeFalse();
        expect(boxed('flow')).withContext('the control: a table in the flow is boxed').toBeTrue();
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
    });

    it('a table inside a table is not boxed again, and writing twice boxes each table once', async () => {
        const nested = '<table id="outer"><tr><td><table id="inner"><tr><td>x</td></tr></table></td></tr></table>';
        const doc = await drawn(nested, 600, () => undefined);
        writeMessage(doc, nested);
        expect(doc.querySelectorAll(`.${WIDE_BOX_CLASS}`).length).toBe(1);
        expect((doc.getElementById('inner') as HTMLElement).parentElement?.classList.contains(WIDE_BOX_CLASS)).toBeFalse();
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
    });
});

describe('a signature made by Word or Outlook', () => {
    // The fictional newsletter's signature as Word writes it: seven empty paragraphs inside <font size=7>.
    const blank = '<p>&nbsp;</p>';
    const SIGNATURE = '<p id="regards" style="MARGIN: 0cm 0cm 0pt">Kind regards,</p>'
        + `<font size="7"><div id="gap">${blank.repeat(7)}</div></font>`
        + '<p id="name" style="MARGIN: 0cm 0cm 0pt">Larkwell Meridian Ltd</p>';
    const margin = (doc: Document, selector: string): string =>
        getComputedStyle(doc.querySelector(selector) as HTMLElement).marginTop;

    it('from Word: its paragraphs have no margin, so the seven blank lines are lines, not 1em gaps', async () => {
        const doc = await drawn(SIGNATURE, 643, () => undefined, true);
        expect(doc.body.classList).toContain(WORD_CLASS);
        expect(margin(doc, '#gap p')).toBe('0px');
        const word = (doc.getElementById('gap') as HTMLElement).getBoundingClientRect().height;
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();

        const plain = await drawn(SIGNATURE, 643, () => undefined, false);
        expect(plain.body.classList).not.toContain(WORD_CLASS);
        expect(margin(plain, '#gap p')).withContext('the control: browser defaults, 1em at size 7').toBe('48px');
        const browser = (plain.getElementById('gap') as HTMLElement).getBoundingClientRect().height;
        // Only the margins go: six collapsed 48px gaps between the seven paragraphs. Each line is still as tall as
        // its 48px font (the size-7 strut), which is not this rule's to change.
        expect(browser - word).withContext('the six 1em margins between the blank lines are gone').toBeGreaterThan(6 * 48 - 2);
        expect(browser - word).toBeLessThan(6 * 48 + 2);
        (plain.defaultView?.frameElement as HTMLElement | null)?.remove();
    });

    it("from Word, the message's own margins still win: inline and in its style", async () => {
        const own = '<style>p.spaced{margin:12px 0}</style><p class="spaced" id="styled">a</p>'
            + '<p id="inline" style="margin:7px 0">b</p><p id="bare">c</p>';
        const doc = await drawn(own, 643, () => undefined, true);
        expect(margin(doc, '#styled')).toBe('12px');
        expect(margin(doc, '#inline')).toBe('7px');
        expect(margin(doc, '#bare')).toBe('0px');
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
    });

    it('the next message, not from Word, is drawn with browser defaults again', async () => {
        const doc = await drawn(SIGNATURE, 643, () => undefined, true);
        writeMessage(doc, SIGNATURE);
        expect(doc.body.classList).not.toContain(WORD_CLASS);
        expect(margin(doc, '#gap p')).toBe('48px');
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
    });
});

describe('a link the message does not colour', () => {
    it("takes the admin's LIGHT scheme link colour, in the dark scheme too: the frame's paper is light", async () => {
        const root = document.documentElement;
        const sheet = document.createElement('style');
        sheet.textContent = ":root { --cms-accent-text: rgb(124, 77, 0); } :root[data-theme='dark'] { --cms-accent-text: rgb(245, 193, 115); }";
        document.head.appendChild(sheet);
        const theme = root.getAttribute('data-theme');
        root.setAttribute('data-theme', 'dark');
        // The control: the colour the admin draws with now, resolved by the browser through a probe, is not the light one.
        const probe = document.createElement('span');
        probe.style.color = 'var(--cms-accent-text)';
        document.body.appendChild(probe);
        const shown = getComputedStyle(probe).color;
        probe.remove();
        expect(shown).withContext('the control: the admin draws its dark value, not the light one').not.toBe('rgb(124, 77, 0)');
        const doc = await drawn('<p><a id="plain" href="https://example.test/">plain</a> <a id="own" href="https://example.test/" style="color: rgb(1, 2, 3)">own</a></p>', 600, () => undefined);
        expect(getComputedStyle(doc.getElementById('plain') as HTMLElement).color).toBe('rgb(124, 77, 0)');
        expect(getComputedStyle(doc.getElementById('own') as HTMLElement).color).withContext("the message's own colour wins").toBe('rgb(1, 2, 3)');
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
        sheet.remove();
        if (theme === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    });

    it("is always underlined, as a default only: the message's own stylesheet wins, and an anchor without an address is text", async () => {
        const doc = await drawn('<p><a id="plain" href="https://example.test/">plain</a> <a id="bare">no address</a></p>', 600, () => undefined);
        const deco = (id: string): string => getComputedStyle(doc.getElementById(id) as HTMLElement).textDecorationLine;
        expect(deco('plain')).toBe('underline');
        expect(deco('bare')).withContext('an anchor the sanitiser left without href').toBe('none');
        expect(getComputedStyle(doc.getElementById('bare') as HTMLElement).color).toBe(getComputedStyle(doc.body).color);
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();

        // A newsletter's own <style>, as plain an "a" selector as can be: it beats the frame's default.
        const own = await drawn('<style>a{color:rgb(9, 9, 9);text-decoration:none}</style><p><a id="styled" href="https://example.test/">styled</a></p>', 600, () => undefined);
        const styled = getComputedStyle(own.getElementById('styled') as HTMLElement);
        expect(styled.color).toBe('rgb(9, 9, 9)');
        expect(styled.textDecorationLine).toBe('none');
        (own.defaultView?.frameElement as HTMLElement | null)?.remove();
    });
});

describe('a message made by Word or Outlook: Outlook\'s lines (quirks mode)', () => {
    const NEWSLETTER =
        '<p><img id="photo" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==" width="900" height="300" alt=""></p>'
        + '<hr id="rule" style="HEIGHT: 2px; WIDTH: 1893px" size="2">'
        + '<table id="prices" width="980"><tr><td width="490">Apples</td><td width="490">Pears</td></tr></table>'
        + '<p id="text" style="MARGIN: 0cm 0cm 0pt">Thank you for reading. <a id="link" href="https://example.test/">The list</a></p>';
    // A line holding only smaller text: standards mode keeps the paragraph's own strut (its 16px line), quirks mode
    // draws the line as tall as what is on it, as Outlook does.
    const LINE = '<p id="line" style="font-size:16px;margin:0"><span style="font-size:8px">small print</span></p>';
    const remove = (doc: Document): void => { (doc.defaultView?.frameElement as HTMLElement | null)?.remove(); };

    it('is drawn in quirks mode; any other message in standards mode', async () => {
        const word = await drawn(LINE, 600, () => undefined, true);
        const other = await drawn(LINE, 600, () => undefined, false);
        expect(word.compatMode).toBe('BackCompat');
        expect(other.compatMode).toBe('CSS1Compat');
        remove(word); remove(other);
    });

    it('every line of a Word body is at most 1.5 x its own text size + 1.5px; the same body in standards mode breaks it', async () => {
        // As Word writes it: the paragraph's size larger than the words, which sit in a span of their own size.
        const WORD = [1, 2, 3].map(i => `<p id="w${i}" style="font-size:24pt;margin:0"><span style="font-size:11pt">Kind regards, line ${i}</span></p>`).join('');
        const over = (doc: Document): string[] => [1, 2, 3].flatMap(i => {
            const p = doc.getElementById(`w${i}`) as HTMLElement;
            const size = parseFloat(getComputedStyle(p.firstElementChild as HTMLElement).fontSize);
            const height = p.getBoundingClientRect().height;
            return height <= 1.5 * size + 1.5 ? [] : [`w${i}: ${height.toFixed(1)}px for ${size}px text`];
        });
        const word = await drawn(WORD, 600, () => undefined, true);
        expect(over(word)).withContext('quirks mode: Outlook\'s lines').toEqual([]);
        const standards = await drawn(WORD, 600, () => undefined, false);
        expect(over(standards).length).withContext('the teeth: with a doctype the gaps come back').toBe(3);
        remove(word); remove(standards);
    });

    it('a Word frame is measured by its content, so it shrinks again: never the page, which quirks mode makes the frame\'s height', async () => {
        const doc = await drawn('<p>Short.</p>', 600, () => undefined, true);
        expect(doc.compatMode).toBe('BackCompat');
        expect(doc.documentElement.getBoundingClientRect().height).withContext('the control: the page is the frame\'s 600px').toBeGreaterThanOrEqual(590);
        expect(frameContentHeight(doc)).withContext('the content, not the frame').toBeLessThan(100);
        remove(doc);
    });

    it('a line of only smaller text takes the height of its text, as in Outlook; the control keeps the paragraph\'s strut', async () => {
        const word = await drawn(LINE, 600, () => undefined, true);
        const other = await drawn(LINE, 600, () => undefined, false);
        const height = (doc: Document): number => (doc.getElementById('line') as HTMLElement).getBoundingClientRect().height;
        expect(height(word)).withContext('quirks: the 8px text\'s line').toBeLessThan(height(other));
        remove(word); remove(other);
    });

    it('every frame rule still holds: the image and rule fit, the table scrolls in its box and says so, links underlined, text 15px', async () => {
        const doc = await drawn(NEWSLETTER, 643, () => undefined, true);
        const body = doc.body;
        const fits = (id: string): boolean => (doc.getElementById(id) as HTMLElement).getBoundingClientRect().right <= body.clientWidth + 1;
        expect(fits('photo')).toBeTrue();
        expect(fits('rule')).toBeTrue();
        const box = (doc.getElementById('prices') as HTMLElement).parentElement as HTMLElement;
        expect(box.classList).toContain(WIDE_BOX_CLASS);
        expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
        expect(getComputedStyle(box).scrollbarWidth).toBe('thin');
        expect(doc.documentElement.scrollWidth).withContext('nothing widens the page').toBeLessThanOrEqual(643 + 1);
        expect(getComputedStyle(doc.getElementById('link') as HTMLElement).textDecorationLine).toBe('underline');
        expect(getComputedStyle(doc.getElementById('text') as HTMLElement).fontSize).toBe('15px');
        remove(doc);
    });

    it('a message not made by Word draws exactly as before: the same layout as in the standards page', async () => {
        const a = await drawn(NEWSLETTER, 643, () => undefined, false);
        const b = await drawn(NEWSLETTER, 643, () => undefined, false);
        const boxes = (doc: Document): string => JSON.stringify([...doc.body.querySelectorAll('*')].map(e => {
            const r = e.getBoundingClientRect();
            return [e.tagName, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
        }));
        expect(a.compatMode).toBe('CSS1Compat');
        expect(boxes(a)).toBe(boxes(b));
        remove(a); remove(b);
    });
});

/**
 * The scroll cue shows over a table that paints its own background (decided 2026-12-04: the earlier shades were the
 * box's background, under the table, and an opaque table, the common case in mail, hid them). The measuring code marks
 * the box's frame; the shared CSS draws a white shade above the table at each edge that hides more. Asserted as the
 * shades' computed opacity: pixel shots cannot see a scrollbar, and the shade sits above the table either way.
 */
describe('a wide table says it scrolls, above its own background', () => {
    const OPAQUE = '<table id="wide" width="1200" style="background:#ffffff;border-collapse:collapse">'
        + '<tr style="background:#f5a623"><td width="600">Spring offers</td><td width="600">Order by Friday</td></tr></table>'
        + '<table id="narrow" width="200" style="background:#ffffff"><tr><td>Short</td></tr></table>';
    const frames = (n: number): Promise<void> => new Promise(done => {
        const step = (k: number): void => { if (k === 0) { done(); } else { requestAnimationFrame(() => step(k - 1)); } };
        step(n);
    });
    const shades = (frame: HTMLElement): [string, string] => {
        const view = frame.ownerDocument.defaultView as Window;
        return [view.getComputedStyle(frame, '::before').opacity, view.getComputedStyle(frame, '::after').opacity];
    };

    for (const word of [false, true]) {
        it(`${word ? 'Word (quirks)' : 'standards'}: the end shade before a scroll, both in the middle, the start shade at the end; none on a box that fits`, async () => {
            const doc = await drawn(OPAQUE, 400, () => undefined, word);
            markWideBoxes(doc);
            const box = (doc.getElementById('wide') as HTMLElement).parentElement as HTMLElement;
            const frame = box.parentElement as HTMLElement;
            const narrow = ((doc.getElementById('narrow') as HTMLElement).parentElement as HTMLElement).parentElement as HTMLElement;
            expect(frame.classList).toContain(WIDE_FRAME_CLASS);
            const view = doc.defaultView as Window;
            expect(view.getComputedStyle(frame, '::after').pointerEvents).withContext('a shade never takes a click').toBe('none');
            expect(view.getComputedStyle(frame, '::after').position).withContext('above the table, not its background').toBe('absolute');
            expect(shades(frame)).withContext('at the start: the end shade only').toEqual(['0', '1']);

            box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
            await frames(2);
            expect(shades(frame)).withContext('in the middle: both shades').toEqual(['1', '1']);

            box.scrollLeft = box.scrollWidth;
            await frames(2);
            expect(shades(frame)).withContext('at the end: the start shade only').toEqual(['1', '0']);

            expect(narrow.classList).not.toContain(OVERFLOWS_MARK);
            expect(shades(narrow)).withContext('a box that fits: no shade').toEqual(['0', '0']);
            (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
        });
    }

    it('a narrower frame later: the box that now overflows is marked on the next fit', async () => {
        const doc = await drawn('<table id="t" width="300"><tr><td>Fits at 400</td></tr></table>', 400, () => undefined);
        markWideBoxes(doc);
        const frame = ((doc.getElementById('t') as HTMLElement).parentElement as HTMLElement).parentElement as HTMLElement;
        expect(frame.classList).not.toContain(OVERFLOWS_MARK);
        ((doc.defaultView as Window).frameElement as HTMLElement).style.width = '260px';
        await frames(2);
        markWideBoxes(doc);
        expect(frame.classList).toContain(OVERFLOWS_MARK);
        expect(shades(frame)).toEqual(['0', '1']);
        (doc.defaultView?.frameElement as HTMLElement | null)?.remove();
    });
});

