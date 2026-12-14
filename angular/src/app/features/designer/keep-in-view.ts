/**
 * How far to pan the canvas across so a shape stays inside it, given the shape's left and right edges on screen and
 * the canvas's width: 0 when it is in view already. Opening the properties panel narrows the canvas from the right,
 * so the shape just selected could end up past its new edge; this moves the diagram just enough to bring it back,
 * keeping `margin` pixels free on that side. A shape wider than the canvas is lined up on its left edge.
 */
export function panToKeepInView(left: number, right: number, width: number, margin = 24): number {
    if (width <= 0) return 0;
    if (right - left > width - 2 * margin) return margin - left;
    if (right > width - margin) return width - margin - right;
    if (left < margin) return margin - left;
    return 0;
}
