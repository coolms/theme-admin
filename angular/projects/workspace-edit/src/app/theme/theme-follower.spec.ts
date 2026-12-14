import { followWorkspaceTheme, isDark, WORKSPACE_THEME_KEY, type ThemeEnvironment } from './theme-follower';

/**
 * The editors page is light or dark as Workspace is: Workspace's setting first, the system's choice when it has none;
 * dark is data-theme="dark" on the root, light none; a change in Workspace's settings or the system's reaches an open
 * editor, and a change of anything else does not.
 */
describe('the editors page follows Workspace\'s theme', () => {
    function environment(setting: string | null, systemDark: boolean) {
        const items = new Map<string, string>(setting === null ? [] : [[WORKSPACE_THEME_KEY, setting]]);
        const attributes = new Map<string, string>();
        const queryListeners = new Set<() => void>();
        const storageListeners = new Set<(key: string | null) => void>();
        const query = {
            matches: systemDark,
            addEventListener: (_: 'change', l: () => void) => void queryListeners.add(l),
            removeEventListener: (_: 'change', l: () => void) => void queryListeners.delete(l),
        };
        const env: ThemeEnvironment = {
            storage: { getItem: (k) => items.get(k) ?? null },
            root: { setAttribute: (n, v) => void attributes.set(n, v), removeAttribute: (n) => void attributes.delete(n) },
            darkQuery: query,
            addStorageListener: (l) => { storageListeners.add(l); return () => storageListeners.delete(l); },
        };
        return {
            env,
            theme: () => attributes.get('data-theme') ?? null,
            set: (v: string | null) => (v === null ? items.delete(WORKSPACE_THEME_KEY) : items.set(WORKSPACE_THEME_KEY, v)),
            storageChanged: (key: string | null) => storageListeners.forEach((l) => l(key)),
            systemChanged: (dark: boolean) => { query.matches = dark; queryListeners.forEach((l) => l()); },
            listening: () => storageListeners.size + queryListeners.size,
        };
    }

    it('Workspace\'s setting wins; with none, the system\'s choice', () => {
        expect(isDark('dark', false)).toBe(true);
        expect(isDark('light', true)).toBe(false);
        expect(isDark(null, true)).toBe(true);
        expect(isDark(null, false)).toBe(false);
    });

    it('dark sets data-theme="dark" on the root; light removes it', () => {
        const dark = environment('dark', false);
        followWorkspaceTheme(dark.env);
        expect(dark.theme()).toBe('dark');
        const light = environment('light', true);
        followWorkspaceTheme(light.env);
        expect(light.theme()).toBeNull();
    });

    it('a change in Workspace\'s settings or the system\'s reaches an open editor; anything else does not; stops when told', () => {
        const e = environment(null, false);
        const stop = followWorkspaceTheme(e.env);
        expect(e.theme()).toBeNull();
        e.set('dark');
        e.storageChanged('something-else');
        expect(e.theme(), 'another key changes nothing').toBeNull();
        e.storageChanged(WORKSPACE_THEME_KEY);
        expect(e.theme()).toBe('dark');
        e.set(null);
        e.storageChanged(null);
        expect(e.theme(), 'storage cleared: the system\'s choice').toBeNull();
        e.systemChanged(true);
        expect(e.theme()).toBe('dark');
        stop();
        expect(e.listening()).toBe(0);
    });
});
