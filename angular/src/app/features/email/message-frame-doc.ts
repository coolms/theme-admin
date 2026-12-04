/**
 * What a message's frame page holds: the admin's own mail-frame page, served with the contract's policy, into
 * which the page writes the server-sanitised HTML and these styles. The frame never runs a script, and never scrolls:
 * it is as tall as its document (MessageFrameFit).
 *
 * Long words and URLs still wrap (`overflow-wrap: break-word`), but nothing makes every character a break opportunity
 * when a table works out its column widths. `overflow-wrap: anywhere` and `word-break: break-word` both do: a
 * notification's narrow "Status" column then shrank to one letter per line.
 *
 * Nothing wider than the frame shrinks the message (decided 2026-12-03): an image or a horizontal rule is limited to
 * the frame's width, and a table scrolls sideways in its own box (WIDE_BOX_CLASS); the text keeps its size.
 *
 * A message made by Word or Outlook gets Word's paragraph defaults, margin 0 (WORD_CLASS, decided 2026-12-03): its
 * empty paragraphs at a large font size are blank lines there, not 1em gaps above and below. The rule has no
 * specificity, so the message's own margins, inline or in its style, always win. Other messages keep browser defaults.
 */
export const MESSAGE_FRAME_STYLE =
    'html,body{margin:0;padding:8px;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;'
    + 'font-size:15px;line-height:1.5;color:#1f2937;overflow-wrap:break-word;}'
    + 'img{max-width:100%;height:auto;}hr{max-width:100%;box-sizing:border-box;}:where(a[href]){color:var(--cms-mail-link, LinkText);text-decoration:underline;}'
    // A table wider than the frame scrolls in its own box, and says so: a thin scrollbar, and a white shade over the
    // table at each edge that hides more (an overlay above the table, so a table's own background, the common case in
    // mail, never covers it; the paper is white in every scheme). The host's measuring code marks the box's frame:
    // cms-mail-overflows when the table is wider than the box, cms-mail-at-start / cms-mail-at-end as it scrolls. The
    // bottom 12px, where the scrollbar sits, is never shaded.
    + '.cms-mail-wide-frame{position:relative;max-width:100%;}'
    + '.cms-mail-wide{max-width:100%;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;}'
    + '.cms-mail-wide-frame::before,.cms-mail-wide-frame::after{content:"";position:absolute;top:0;bottom:12px;width:24px;pointer-events:none;opacity:0;}'
    + '.cms-mail-wide-frame::before{left:0;background:linear-gradient(to right,#fff,rgba(255,255,255,0));}'
    + '.cms-mail-wide-frame::after{right:0;background:linear-gradient(to left,#fff,rgba(255,255,255,0));}'
    + '.cms-mail-overflows:not(.cms-mail-at-start)::before,.cms-mail-overflows:not(.cms-mail-at-end)::after{opacity:1;}'
    + ':where(.cms-mail-word p){margin:0;}';

/** The box each top-level table is drawn in: as wide as the frame, scrolling sideways when the table is wider. */
export const WIDE_BOX_CLASS = 'cms-mail-wide';
/** The box's frame, which holds the shades and the marks: position relative, never scrolling itself. */
export const WIDE_FRAME_CLASS = 'cms-mail-wide-frame';

/** The body's class when the server says Word or Outlook made the message's HTML. */
export const WORD_CLASS = 'cms-mail-word';

/** How a message is written: `word` when the server says Word or Outlook made its HTML. */
export interface MessageWriteOptions {
    word?: boolean;
}

/** The id of the style element the page writes into the frame page, once. */
export const MESSAGE_FRAME_STYLE_ID = 'cms-mail-frame-style';

/**
 * Writes a message into its loaded frame page: the frame's styles into its head (once), and the server-sanitised HTML,
 * its links set to open apart (linksOpenApart), into its body. No script in it runs: the frame has no allow-scripts,
 * the page's policy has script-src 'none', and HTML set this way never runs its scripts.
 */
export function writeMessage(doc: Document, html: string, options: MessageWriteOptions = {}): void {
    if (doc.getElementById(MESSAGE_FRAME_STYLE_ID) === null) {
        const style = doc.createElement('style');
        style.id = MESSAGE_FRAME_STYLE_ID;
        style.textContent = MESSAGE_FRAME_STYLE;
        (doc.head ?? doc.documentElement).appendChild(style);
    }
    // A link the message does not colour takes the admin's link colour as the LIGHT scheme has it: the frame's paper is
    // light in both schemes (a message is drawn on white), so the dark scheme's link colour would be unreadable on it.
    // The frame page is a document of its own and does not see the admin's custom properties; without a value the
    // browser's own link colour stands.
    const link = lightSchemeToken('--cms-accent-text');
    if (link !== '') doc.documentElement.style.setProperty('--cms-mail-link', link);
    doc.body.classList.toggle(WORD_CLASS, options.word === true);
    doc.body.innerHTML = linksOpenApart(html);
    tablesInTheirOwnBox(doc);
}

/**
 * A token's value as the light scheme declares it: the last plain :root rule that sets it, in the admin's own style
 * sheets, whatever scheme the admin shows now. '' when no readable sheet sets it.
 */
export function lightSchemeToken(name: string): string {
    let value = '';
    for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try { rules = sheet.cssRules; } catch { continue; }
        for (const rule of Array.from(rules)) {
            if (rule instanceof CSSStyleRule && rule.selectorText.trim() === ':root') {
                const v = rule.style.getPropertyValue(name).trim();
                if (v !== '') value = v;
            }
        }
    }
    return value;
}

/** A table set beside the text: align left or right, or a float in its own style. */
function floats(table: HTMLTableElement): boolean {
    const align = (table.getAttribute('align') ?? '').toLowerCase();
    return align === 'left' || align === 'right' || /(^|;)\s*float\s*:\s*(left|right)/i.test(table.getAttribute('style') ?? '');
}

/**
 * Every table not inside another table, and not floated beside the text, is drawn in a box of its own, as wide as the frame, that scrolls sideways when
 * the table is wider: a fixed-width newsletter table never widens the message or cuts it off, and nothing is scaled.
 * Every such table, not only the ones too wide now, so a narrower frame later (a resize) scrolls rather than clips.
 */
function tablesInTheirOwnBox(doc: Document): void {
    for (const table of Array.from(doc.body.querySelectorAll('table'))) {
        if (table.parentElement?.closest('table') || table.parentElement?.classList.contains(WIDE_BOX_CLASS)) continue;
        // A floated table stays in place: text wraps around it, and a box would stop that.
        if (floats(table)) continue;
        const frame = doc.createElement('div');
        frame.className = WIDE_FRAME_CLASS;
        const box = doc.createElement('div');
        box.className = WIDE_BOX_CLASS;
        table.replaceWith(frame);
        frame.appendChild(box);
        box.appendChild(table);
    }
}

/**
 * Every link of the body -- `a[href]` and `area[href]` -- opens apart from the page: `rel="noopener noreferrer"` and
 * `target="_blank"`, whatever the mail carried. Defence in depth over the server's sanitiser (which forces `rel` on
 * both) and under the page's own click handling (MessageFrameFit). Parsed in an inert document (DOMParser: no script
 * runs, nothing loads); a body with no link is returned byte-identical.
 */
export function linksOpenApart(html: string): string {
    if (!/<(a|area)[\s>]/i.test(html) || typeof DOMParser === 'undefined') {
        return html;
    }
    const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
    const links = doc.body.querySelectorAll('a[href], area[href]');
    if (links.length === 0) {
        return html;
    }
    links.forEach(link => {
        link.setAttribute('rel', 'noopener noreferrer');
        link.setAttribute('target', '_blank');
    });

    return doc.body.innerHTML;
}
