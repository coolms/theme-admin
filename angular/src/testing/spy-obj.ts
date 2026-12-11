import { vi, type Mock } from 'vitest';

/** An object whose listed methods are Vitest mocks, typed as the real methods and as mocks. */
export type SpyObj<T> = T & {
    [K in keyof T]: T[K] extends (...args: infer A) => infer R ? T[K] & Mock<(...args: A) => R> : T[K];
};

/**
 * A stand-in whose methods are mocks: by name (each returns undefined), or by name with the value each returns.
 * Typed by the type given (`createSpyObj<ToastService>(...)`); untyped, it is `any`, as Jasmine's was. The base name
 * is kept for the reader only.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createSpyObj<T = any>(
    _baseName: string,
    methods: readonly NoInfer<keyof T & string>[] | { [K in keyof NoInfer<T>]?: unknown },
): SpyObj<T> {
    const obj: Record<string, Mock> = {};
    if (Array.isArray(methods)) {
        for (const name of methods as readonly string[]) obj[name] = vi.fn();
    } else {
        for (const [name, value] of Object.entries(methods as Record<string, unknown>)) obj[name] = vi.fn(() => value);
    }
    return obj as unknown as SpyObj<T>;
}
