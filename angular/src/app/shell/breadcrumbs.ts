/**
 * The top bar's breadcrumb, built from names, never from the URL. Each prefix of the path is a candidate crumb, and it is shown only if something
 * names it:
 *   1. a name the page resolved for that path (an object's display name: a mailbox, a record);
 *   2. the route that ends there, by its `data.crumb`;
 *   3. the admin menu's item for that path (the module's own title, e.g. Email).
 * A prefix nothing names is left out -- an id, a parameter, or a path word like "mailboxes" is never shown raw. The
 * page's resolved title, when it has one, names the whole path (the last crumb); a page may also add one crumb after
 * itself for what is selected inside it (the Email page's mailbox).
 */
export interface Crumb {
    readonly path: string;
    readonly label: string;
    /** Where the crumb leads when that is not its path (a resolved object's page). */
    readonly link?: readonly unknown[];
}

/** A route in the matched chain: the number of URL segments consumed through it, and its declared crumb. */
export interface CrumbLevel {
    readonly end: number;
    readonly label?: string;
    /** The menu item the route says it belongs to (`data.activeNav`): its title names the crumb where nothing else does. */
    readonly nav?: string;
}

export interface CrumbSources {
    readonly navTitle: (path: string) => string | undefined;
    readonly named: (path: string) => { readonly label: string; readonly link?: readonly unknown[] } | undefined;
    readonly pageTitle: string | null;
    readonly tail?: { readonly label: string; readonly link?: readonly unknown[] } | null;
}

export function resolveCrumbs(segments: readonly string[], levels: readonly CrumbLevel[], sources: CrumbSources): Crumb[] {
    const crumbs: Crumb[] = [{ path: '/', label: 'Home' }];
    for (let i = 1; i <= segments.length; i++) {
        const path = '/' + segments.slice(0, i).join('/');
        const named = sources.named(path);
        if (named) {
            crumbs.push({ path, label: named.label, ...(named.link ? { link: named.link } : {}) });
            continue;
        }
        const level = levels.find(l => l.end === i);
        const declared = level?.label ?? sources.navTitle(path) ?? (level?.nav ? sources.navTitle(level.nav) : undefined);
        if (declared) {
            crumbs.push({ path, label: declared });
        }
    }
    const full = '/' + segments.join('/');
    if (sources.pageTitle) {
        const last = crumbs[crumbs.length - 1];
        if (crumbs.length > 1 && last.path === full) {
            crumbs[crumbs.length - 1] = { ...last, label: sources.pageTitle };
        } else {
            crumbs.push({ path: full, label: sources.pageTitle });
        }
    }
    if (sources.tail) {
        crumbs.push({ path: full + '#', label: sources.tail.label, ...(sources.tail.link ? { link: sources.tail.link } : {}) });
    }
    return crumbs;
}

/** A menu entry as the breadcrumb reads it. */
export interface MenuEntry {
    readonly title?: string | null;
    readonly path?: string | null;
    readonly meta?: Readonly<Record<string, unknown>> | null;
    readonly children?: readonly MenuEntry[] | null;
}

/**
 * The menu's title for each address it leads to. An entry's `path` is its place in the menu's tree, which is the page's
 * address for most entries and not for all; its `route` is the address it opens. An entry's own path names it first, and
 * a route fills in an address no path named, so two entries that open one page keep the one that stands at its path.
 */
export function menuTitles(nodes: readonly MenuEntry[]): Map<string, string> {
    const byPath = new Map<string, string>();
    const byRoute = new Map<string, string>();
    const walk = (list: readonly MenuEntry[]): void => {
        for (const n of list) {
            const route = n.meta?.['route'];
            if (n.title && n.path && !byPath.has(n.path)) byPath.set(n.path, n.title);
            if (n.title && typeof route === 'string' && route !== '') {
                const address = '/' + route.replace(/^\/+/, '');
                if (!byRoute.has(address)) byRoute.set(address, n.title);
            }
            walk(n.children ?? []);
        }
    };
    walk(nodes);
    return new Map([...byRoute, ...byPath]);
}
