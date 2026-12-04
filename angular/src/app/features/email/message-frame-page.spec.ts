import { TestBed } from '@angular/core/testing';
import { MessageFrameComponent } from './message-frame.component';

/**
 * Which frame page a message is drawn in (decided 2026-12-04): a message the server says Word or Outlook made, the page
 * with no doctype (quirks mode, Outlook's lines); any other, the page with one. Images allowed or not keeps its policy.
 */
describe('MessageFrameComponent: the frame page by Word and by images', () => {
    function srcFor(word: boolean, images: boolean): string {
        const fixture = TestBed.createComponent(MessageFrameComponent);
        fixture.componentRef.setInput('html', '<p>Hi</p>');
        fixture.componentRef.setInput('word', word);
        fixture.componentRef.setInput('images', images);
        fixture.detectChanges();
        const src = (fixture.nativeElement as HTMLElement).querySelector('iframe')?.getAttribute('src') ?? '';
        fixture.destroy();
        return src;
    }

    it('not from Word: the standards pages, without and with images', () => {
        expect(srcFor(false, false)).toBe('/admin/mail-frame.html');
        expect(srcFor(false, true)).toBe('/admin/mail-frame-images.html');
    });

    it('from Word: the pages with no doctype, without and with images', () => {
        expect(srcFor(true, false)).toBe('/admin/mail-frame-word.html');
        expect(srcFor(true, true)).toBe('/admin/mail-frame-word-images.html');
    });
});
