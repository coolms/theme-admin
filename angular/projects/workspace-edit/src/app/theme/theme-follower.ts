/** Where Workspace keeps its light or dark setting: 'light', 'dark', or absent for the system's choice. */
export const WORKSPACE_THEME_KEY = 'coolms.workspace.theme';

/** What the theme follower reads and writes, as far as it uses the browser. */
export interface ThemeEnvironment {
    readonly storage: { getItem(key: string): string | null };
    readonly root: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void };
    readonly darkQuery: {
        readonly matches: boolean;
        addEventListener(type: 'change', listener: () => void): void;
        removeEventListener(type: 'change', listener: () => void): void;
    };
    addStorageListener(listener: (key: string | null) => void): () => void;
}

/** Whether the page is dark: Workspace's setting when it has one, else the system's choice. */
export function isDark(setting: string | null, systemDark: boolean): boolean {
    if (setting === 'dark') return true;
    if (setting === 'light') return false;
    return systemDark;
}

/**
 * Keeps the page light or dark as Workspace is: dark sets data-theme="dark" on the root, light removes it, as
 * Workspace's web does. A change in Workspace's settings (another tab writing the key, or storage cleared) and a change
 * of the system's choice reach an open editor at once. Returns the function that stops following.
 */
export function followWorkspaceTheme(env: ThemeEnvironment): () => void {
    const apply = (): void => {
        let setting: string | null = null;
        try {
            setting = env.storage.getItem(WORKSPACE_THEME_KEY);
        } catch {
            setting = null;
        }
        if (isDark(setting, env.darkQuery.matches)) env.root.setAttribute('data-theme', 'dark');
        else env.root.removeAttribute('data-theme');
    };
    apply();
    const stopStorage = env.addStorageListener((key) => {
        if (key === null || key === WORKSPACE_THEME_KEY) apply();
    });
    env.darkQuery.addEventListener('change', apply);
    return () => {
        stopStorage();
        env.darkQuery.removeEventListener('change', apply);
    };
}

/** The browser's own environment for the follower. */
export function browserThemeEnvironment(): ThemeEnvironment {
    return {
        storage: window.localStorage,
        root: document.documentElement,
        darkQuery: window.matchMedia('(prefers-color-scheme: dark)'),
        addStorageListener: (listener) => {
            const onStorage = (event: StorageEvent): void => listener(event.key);
            window.addEventListener('storage', onStorage);
            return () => window.removeEventListener('storage', onStorage);
        },
    };
}
