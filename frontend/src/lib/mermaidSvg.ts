/**
 * Mermaid 11's `useMaxWidth` writes `width="100%"` plus an inline
 * `max-width: <natural>px`, and often omits `height`. A stretched parent
 * then becomes a tall empty shell with the graph stuck in a corner.
 *
 * Do not crop, measure, or rewrite mermaid's viewBox. Strip the viewport
 * lock, keep the original coordinate system, and size with CSS:
 * width/max-width 100%, height auto, aspect-ratio from the current viewBox.
 *
 * Chrome + mermaid 11.14 (730px column): 7-node Chinese LR viewBox
 * `0 0 1290.58 70` → 730×39.6, all 7 labels visible; 3-node Seam
 * `0 0 534.64 70` → 730×95.6, nodes spread across the column.
 */

const SVG_OPEN_RE = /<svg\b([^>]*)>/i;

export type MermaidBox = { x: number; y: number; w: number; h: number };

export function parseViewBoxAttr(raw: string | null): MermaidBox | null {
  if (!raw) return null;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x, y, w, h] = parts;
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

/**
 * Peel mermaid's width / height / max-width lock. Never touch viewBox.
 */
export function stripMermaidViewportLock(svg: string): string {
  return svg.replace(SVG_OPEN_RE, (_match, attrs: string) => {
    let next = attrs
      .replace(/\swidth(?:="[^"]*")?/gi, "")
      .replace(/\sheight(?:="[^"]*")?/gi, "")
      .replace(/\sstyle="([^"]*)"/i, (_style, value: string) => {
        const cleaned = value
          .split(";")
          .map((part) => part.trim())
          .filter((part) => part && !/^(max-width|max-height|width|height)\s*:/i.test(part))
          .join("; ");
        return cleaned ? ` style="${cleaned}"` : "";
      });
    if (!/\bpreserveAspectRatio\s*=/i.test(next)) {
      next += ` preserveAspectRatio="xMidYMid meet"`;
    }
    return `<svg${next} width="100%">`;
  });
}

/**
 * Size the SVG to the article column from the current viewBox.
 * Do not write a new viewBox and do not union painted bboxes to crop.
 */
export function fitMermaidSvg(svg: SVGSVGElement): void {
  const viewBox = parseViewBoxAttr(svg.getAttribute("viewBox"));
  svg.removeAttribute("height");
  svg.style.removeProperty("max-width");
  svg.style.removeProperty("max-height");
  svg.style.removeProperty("width");
  svg.style.removeProperty("height");
  svg.setAttribute("width", "100%");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svg.style.width = "100%";
  svg.style.maxWidth = "100%";
  svg.style.height = "auto";
  if (viewBox) {
    svg.style.aspectRatio = `${viewBox.w} / ${viewBox.h}`;
  }
}

/**
 * ResizeObserver also fires when figure height changes. Re-apply only when
 * the article column width actually changed.
 */
export function shouldRefitForResize(lastWidth: number, nextWidth: number): boolean {
  return nextWidth > 0 && nextWidth !== lastWidth;
}
