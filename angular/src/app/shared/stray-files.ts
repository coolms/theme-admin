/** Whether files are what is dragged. */
const bringsFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false;

/** Whether the place under the pointer takes files by itself: a field for files, unless it is off. */
const takesFiles = (event: DragEvent): boolean =>
    event.composedPath().some(one => one instanceof HTMLInputElement && one.type === 'file' && !one.matches(':disabled'));

/**
 * A file dropped where nothing takes it is opened by the browser: by Chrome in a new tab, over the page. Here such a
 * drop does nothing, and the pointer says so before it. A place that takes files is left alone,
 * in a page or in a dialog: it answers first, and what it answered is not touched. Returns what ends it.
 *
 * A picture of the page itself can say it is a file while it is dragged. What is dragged out of the page brings nothing
 * into it from outside and is left alone, so a picture can be moved within a text.
 */
export function keepStrayFilesOut(view: Window): () => void {
    let ownDrag = false;
    const begun = (): void => void (ownDrag = true);
    // Its end is not told when what was dragged is gone by then; the pointer moves again only once a drag is over.
    const ended = (): void => void (ownDrag = false);
    const isStray = (event: DragEvent): boolean => !event.defaultPrevented && !ownDrag && bringsFiles(event) && !takesFiles(event);
    const over = (event: DragEvent): void => {
        if (!isStray(event)) return;
        event.preventDefault();
        event.dataTransfer!.dropEffect = 'none';
    };
    // An editor of text takes every drag and answers only at the drop, when it finds nothing in it to put in.
    const drop = (event: DragEvent): void => {
        if (isStray(event)) event.preventDefault();
    };
    const listening = new AbortController();
    const { signal } = listening;
    view.addEventListener('dragover', over, { signal });
    view.addEventListener('drop', drop, { signal });
    // Before anything in the page can keep them to itself.
    view.addEventListener('dragstart', begun, { signal, capture: true });
    view.addEventListener('dragend', ended, { signal, capture: true });
    view.addEventListener('pointermove', ended, { signal, capture: true });

    return () => listening.abort();
}
