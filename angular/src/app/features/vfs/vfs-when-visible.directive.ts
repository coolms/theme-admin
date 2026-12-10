import { Directive, ElementRef, OnDestroy, OnInit, inject, output } from '@angular/core';

/**
 * Tells when its element scrolls into view (and again each time it comes back): the end of a listing that reads its
 * next page as the person reaches it, with no button to press.
 */
@Directive({
    selector: '[vfsWhenVisible]',
    standalone: true,
})
export class VfsWhenVisibleDirective implements OnInit, OnDestroy {
    readonly vfsWhenVisible = output<void>();

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private observer: IntersectionObserver | null = null;

    ngOnInit(): void {
        if (typeof IntersectionObserver === 'undefined') {
            return;
        }
        this.observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                this.vfsWhenVisible.emit();
            }
        }, { rootMargin: '200px' });
        this.observer.observe(this.host.nativeElement);
    }

    ngOnDestroy(): void {
        this.observer?.disconnect();
    }
}
