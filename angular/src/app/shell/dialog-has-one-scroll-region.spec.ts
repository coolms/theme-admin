// A dialog under the admin's real stylesheets, in a frame 600 high: never taller than the screen, its header and its
// buttons in place, and its body the one part that scrolls, with a form between the dialog and its body as well.
describe('A dialog has one scroll region', () => {
    let frame: HTMLIFrameElement;

    async function frameOf(height: number): Promise<Document> {
        frame = document.createElement('iframe');
        frame.style.cssText = `position:fixed;left:0;top:0;border:0;width:1280px;height:${height}px`;
        document.body.appendChild(frame);
        const inner = frame.contentDocument as Document;
        const loaded: Promise<unknown>[] = [];
        for (const sheet of document.querySelectorAll('link[rel="stylesheet"], style')) {
            const copy = inner.importNode(sheet, true) as HTMLElement;
            if (copy.tagName === 'LINK') {
                loaded.push(new Promise(done => {
                    copy.addEventListener('load', done);
                    copy.addEventListener('error', done);
                }));
            }
            inner.head.appendChild(copy);
        }
        await Promise.all(loaded);

        return inner;
    }

    /** The dialog as the CDK puts it on the page: an overlay container, the dialog container, the shell inside. */
    interface Parts { container: HTMLElement; dialog: HTMLElement; header: HTMLElement; body: HTMLElement; footer: HTMLElement }

    function dialogIn(inner: Document, bodyHeight: number, wrapper: 'none' | 'form'): Parts {
        inner.body.innerHTML = `
            <div class="cdk-overlay-container" style="position:static">
                <cdk-dialog-container class="cdk-dialog-container" style="display:block">
                    <div class="cms-dialog">
                        <div class="cms-dialog-header">A dialog</div>
                        ${wrapper === 'form' ? '<form>' : ''}
                            <div class="cms-dialog-body"><div style="height:${bodyHeight}px"></div></div>
                            <div class="cms-dialog-footer"><button type="button">Save</button></div>
                        ${wrapper === 'form' ? '</form>' : ''}
                    </div>
                </cdk-dialog-container>
            </div>`;
        const q = (sel: string) => inner.querySelector(sel) as HTMLElement;

        return {
            container: q('cdk-dialog-container'), dialog: q('.cms-dialog'), header: q('.cms-dialog-header'),
            body: q('.cms-dialog-body'), footer: q('.cms-dialog-footer'),
        };
    }

    afterEach(() => frame.remove());

    for (const wrapper of ['none', 'form'] as const) {
        it(`a long body scrolls inside a dialog no taller than the screen, its buttons in view (${wrapper === 'form' ? 'in a form' : 'plain'})`, async () => {
            const at = dialogIn(await frameOf(600), 1500, wrapper);

            expect(at.dialog.getBoundingClientRect().height, 'the dialog fits the screen').toBeLessThanOrEqual(540);
            expect(at.footer.getBoundingClientRect().bottom, 'the buttons are on screen').toBeLessThanOrEqual(600);
            expect(at.header.getBoundingClientRect().top, 'the header is on screen').toBeGreaterThanOrEqual(0);
            expect(at.body.scrollHeight, 'the body scrolls').toBeGreaterThan(at.body.clientHeight);
            expect(at.container.scrollHeight - at.container.clientHeight, 'nothing else scrolls').toBeLessThanOrEqual(1);
        });
    }

    it('a short body keeps the dialog its own height', async () => {
        const at = dialogIn(await frameOf(600), 80, 'none');

        expect(at.body.scrollHeight - at.body.clientHeight).toBeLessThanOrEqual(1);
        expect(at.dialog.getBoundingClientRect().height).toBeLessThan(300);
    });
});
