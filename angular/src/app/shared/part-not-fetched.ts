/** Said when a part of the admin could not be fetched: an update replaces the parts a tab opened before it still names. */
export const MAY_BE_UPDATED = 'The admin may have been updated since you opened it.';

/** Said instead with no network: nothing is known of an update then. */
export const NO_CONNECTION = 'There is no connection. Try again when you are connected.';

/**
 * Whether the error is a part of the admin (a page or an editor loaded when it is needed) that could not be fetched.
 * Browsers name no code for it, only a TypeError in their own words: Chrome and Firefox say "dynamically imported
 * module", Safari "Importing a module script failed" or that the answer's type is no JavaScript.
 */
export function partNotFetched(error: unknown): boolean {
    return error instanceof TypeError
        && /dynamically imported module|module script failed|JavaScript MIME type/i.test(error.message);
}
