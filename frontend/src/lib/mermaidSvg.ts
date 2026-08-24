/**
 * Mermaid 11's `useMaxWidth` writes `width="100%"` plus an inline
 * `max-width: <natural>px`, and often omits `height`. Combined with a flex
 * box that has `max-height`, the SVG viewport becomes a tall empty shell
 * while the nodes stay at their natural size in the corner.
 *
 * These helpers strip that lock and size the figure from mermaid's canvas.
 *
 * Shallow `flowchart LR` (one-row call path, mermaid-native ~1309×70):
 * keep mermaid's original viewBox. Painted getBBox / transform unions on
 * mermaid 11 + Chinese `foreignObject` rewrite that coordinate system —
 * content drops to the bottom of a tall box, or the right node is clipped.
 *
 * Deep charts (sequence / tall graphs) may still crop leftover slack once
 * the origin viewBox itself is tall. That path must not run for a shallow
 * strip: the gate is mermaid's own viewBox height, not painted ink.
 */

const SVG_OPEN_RE = /<svg\b([^>]*)>/i;

/**
 * After shrink, shorter than this means a *deep* chart's ink is unusable.
 * 72 was far too high: a 7-node Chinese flowchart LR (~1310×70) scaled to a
 * 730px article column is ~39px tall — still a readable glance, which is
 * what DeepWiki does. The zoom lightbox is for labels.
 */
export const MERMAID_MIN_READABLE_HEIGHT = 24;

/**
 * One-row architecture / call-path strips (flowchart LR). Always fill the
 * article column; never open a horizontal gutter that hides the right nodes.
 */
export const MERMAID_SHALLOW_STRIP_MAX_HEIGHT = 160;

/** Deep sequence / giant graph this much wider than the column may scroll. */
export const MERMAID_ULTRA_WIDE_RATIO = 3.2;

export const VIEWBOX_PAD = 12;

/** Painted mermaid bits. Root `getBBox()` often includes the empty canvas. */
const MERMAID_PAINT_SELECTOR = [
  ".node",
  ".edgePath",
  ".edgeLabel",
  ".cluster",
  ".label",
  ".actor",
  ".messageLine0",
  ".messageLine1",
  ".section",
  ".task",
  ".pieCircle",
  ".mindmap-node",
  "foreignObject",
].join(",");

/**
 * Parent groups whose getBBox already includes child translates. Prefer these
 * so we do not union each `.node`'s local (untransformed) box.
 */
const MERMAID_GROUP_SELECTOR = [".nodes", ".edgePaths", ".edgeLabels", ".clusters"].join(",");

/** Mermaid's original canvas, kept so a too-early crop can still be judged. */
export const MERMAID_ORIGIN_VIEWBOX = "data-mermaid-origin-viewbox";

/** A single node on a wide LR canvas is well below this share of canvas width. */
export const MERMAID_SETTLED_WIDTH_RATIO = 0.4;

export type MermaidBox = { x: number; y: number; w: number; h: number };

type SvgMatrix = { a: number; b: number; c: number; d: number; e: number; f: number };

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
    return `<svg${next} width="100%">`;
  });
}

export function parseViewBoxAttr(raw: string | null): MermaidBox | null {
  if (!raw) return null;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [x, y, w, h] = parts;
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

function parseViewBox(svg: SVGSVGElement): MermaidBox | null {
  return parseViewBoxAttr(svg.getAttribute("viewBox"));
}

export function paddedContentBox(box: MermaidBox, pad = VIEWBOX_PAD): MermaidBox {
  return {
    x: box.x - pad,
    y: box.y - pad,
    w: box.w + pad * 2,
    h: box.h + pad * 2,
  };
}

/**
 * Deep-chart helper only. `fitMermaidSvg` must not apply this to a shallow
 * mermaid-native strip (~1309×70): painted slack on mermaid 11 + Chinese
 * foreignObject is not a leftover canvas, and cropping it clips the chain.
 */
export function viewBoxNeedsCrop(
  viewBox: MermaidBox,
  content: MermaidBox,
  pad = VIEWBOX_PAD,
): boolean {
  const next = paddedContentBox(content, pad);
  return next.w < viewBox.w - 1 || next.h < viewBox.h - 1;
}

export function viewBoxNeedsExpand(
  viewBox: MermaidBox,
  content: MermaidBox,
  pad = VIEWBOX_PAD,
): boolean {
  const next = paddedContentBox(content, pad);
  return next.w > viewBox.w + 1 || next.h > viewBox.h + 1;
}

/**
 * First paint often reports one node's local box (~150px) on mermaid's wide
 * canvas (~1400px). Do not lock that crop; later retries will see the chain.
 */
export function mermaidMeasureLooksSettled(origin: MermaidBox, content: MermaidBox): boolean {
  return origin.w > 0 && content.w >= origin.w * MERMAID_SETTLED_WIDTH_RATIO;
}

export function mermaidBoxesOverlap(a: MermaidBox, b: MermaidBox): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function mermaidShouldScroll(
  boxW: number,
  boxH: number,
  containerWidth: number,
  minReadable = MERMAID_MIN_READABLE_HEIGHT,
): boolean {
  const column = Math.max(0, containerWidth);
  if (!(boxW > column && column > 0)) return false;
  const scaledHeight = boxH * (column / boxW);

  // Shallow flowchart LR (CLI 启动器 → … → Web 应用壳): fill 100%.
  // A fat overflow-x bar covering the strip is worse than small type.
  if (boxH <= MERMAID_SHALLOW_STRIP_MAX_HEIGHT) return false;

  return scaledHeight < minReadable || boxW / column >= MERMAID_ULTRA_WIDE_RATIO;
}

function isFullBleedRect(el: Element, viewBox: MermaidBox): boolean {
  if (el.tagName.toLowerCase() !== "rect") return false;
  const w = Number.parseFloat(el.getAttribute("width") || "");
  const h = Number.parseFloat(el.getAttribute("height") || "");
  return Number.isFinite(w) && Number.isFinite(h) && w >= viewBox.w * 0.95 && h >= viewBox.h * 0.95;
}

function readMatrix(raw: unknown): SvgMatrix | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as SvgMatrix;
  if (![m.a, m.b, m.c, m.d, m.e, m.f].every(Number.isFinite)) return null;
  return m;
}

function invertSvgMatrix(m: SvgMatrix): SvgMatrix | null {
  const det = m.a * m.d - m.b * m.c;
  if (!det) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

function multiplySvgMatrix(m1: SvgMatrix, m2: SvgMatrix): SvgMatrix {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function applySvgMatrix(m: SvgMatrix, x: number, y: number): { x: number; y: number } {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

const TRANSLATE_RE =
  /translate\(\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(?:[,\s]\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?))?\s*\)/i;
const MATRIX_RE =
  /matrix\(\s*([-+]?\d*\.?\d+(?:e[-+]?\d+)?)[,\s]+([-+]?\d*\.?\d+(?:e[-+]?\d+)?)[,\s]+([-+]?\d*\.?\d+(?:e[-+]?\d+)?)[,\s]+([-+]?\d*\.?\d+(?:e[-+]?\d+)?)[,\s]+([-+]?\d*\.?\d+(?:e[-+]?\d+)?)[,\s]+([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*\)/i;

const IDENTITY_MATRIX: SvgMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function isIdentityMatrix(m: SvgMatrix): boolean {
  return m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0;
}

export function parseTransformAttr(raw: string | null): SvgMatrix {
  if (!raw) return { ...IDENTITY_MATRIX };
  const matrix = MATRIX_RE.exec(raw);
  if (matrix) {
    return {
      a: Number(matrix[1]),
      b: Number(matrix[2]),
      c: Number(matrix[3]),
      d: Number(matrix[4]),
      e: Number(matrix[5]),
      f: Number(matrix[6]),
    };
  }
  let acc = { ...IDENTITY_MATRIX };
  const re = new RegExp(TRANSLATE_RE.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) {
    acc = multiplySvgMatrix(acc, {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: Number(match[1]),
      f: Number(match[2] || 0),
    });
  }
  return acc;
}

function readTransformAttr(el: Element): string | null {
  return typeof el.getAttribute === "function" ? el.getAttribute("transform") : null;
}

/**
 * Walk `transform` attributes up to the SVG root. This stays in user space
 * and does not change when we crop viewBox — unlike getCTM(), which bakes
 * the current viewport in and poisons the next fit.
 */
export function transformFromAncestors(el: Element, stop: Element): SvgMatrix {
  const chain: Element[] = [];
  let cur: Element | null = el;
  while (cur && cur !== stop) {
    chain.push(cur);
    cur = cur.parentElement;
  }
  let acc = { ...IDENTITY_MATRIX };
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    acc = multiplySvgMatrix(acc, parseTransformAttr(readTransformAttr(chain[i])));
  }
  return acc;
}

function mapBox(toSvg: SvgMatrix, box: { x: number; y: number; width: number; height: number }): MermaidBox {
  const corners = [
    applySvgMatrix(toSvg, box.x, box.y),
    applySvgMatrix(toSvg, box.x + box.width, box.y),
    applySvgMatrix(toSvg, box.x, box.y + box.height),
    applySvgMatrix(toSvg, box.x + box.width, box.y + box.height),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

/**
 * `SVGGraphicsElement.getBBox()` is local — mermaid nodes sit on
 * `transform="translate(x,y)"`, so a naive union stacks every node at the
 * origin and looks like a single box (~200×80). Prefer transform attributes
 * (viewBox-stable); fall back to CTM for mocks / odd SVG.
 */
export function localBoxInSvgSpace(
  el: SVGGraphicsElement,
  svg: SVGSVGElement,
  box: { x: number; y: number; width: number; height: number },
): MermaidBox {
  const fromAttr = transformFromAncestors(el, svg);
  if (!isIdentityMatrix(fromAttr)) {
    return mapBox(fromAttr, box);
  }

  const elCtm = readMatrix(typeof el.getCTM === "function" ? el.getCTM() : null);
  const svgCtm = readMatrix(typeof svg.getScreenCTM === "function" ? svg.getScreenCTM() : null);
  if (elCtm && svgCtm) {
    const inverse = invertSvgMatrix(svgCtm);
    if (inverse) return mapBox(multiplySvgMatrix(inverse, elCtm), box);
  }

  return { x: box.x, y: box.y, w: box.width, h: box.height };
}

function unionGraphicsBox(nodes: ArrayLike<Element>, svg: SVGSVGElement): MermaidBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i] as SVGGraphicsElement;
    if (typeof el.getBBox !== "function") continue;
    try {
      const b = el.getBBox();
      if (!(b.width > 0 || b.height > 0)) continue;
      const mapped = localBoxInSvgSpace(el, svg, b);
      found = true;
      minX = Math.min(minX, mapped.x);
      minY = Math.min(minY, mapped.y);
      maxX = Math.max(maxX, mapped.x + mapped.w);
      maxY = Math.max(maxY, mapped.y + mapped.h);
    } catch {
      // Not in the document yet.
    }
  }
  if (!found) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function measureWithoutFullBleed(svg: SVGSVGElement): MermaidBox | null {
  const viewBox = parseViewBox(svg);
  const root = (svg.querySelector(":scope > g") || svg) as Element;
  const kids = root.children;
  if (!kids || kids.length === 0) return null;
  const usable: Element[] = [];
  for (let i = 0; i < kids.length; i += 1) {
    const child = kids[i];
    const tag = child.tagName.toLowerCase();
    if (tag === "style" || tag === "defs" || tag === "title" || tag === "desc") continue;
    if (viewBox && isFullBleedRect(child, viewBox)) continue;
    usable.push(child);
  }
  return usable.length ? unionGraphicsBox(usable, svg) : null;
}

/**
 * Tight box around painted mermaid content. Falls back to the root bbox /
 * viewBox when labels have not laid out yet (caller should retry).
 */
export function measureMermaidContent(svg: SVGSVGElement): MermaidBox | null {
  try {
    const nodesGroup = svg.querySelector(".nodes");
    if (nodesGroup) {
      const justNodes = unionGraphicsBox([nodesGroup], svg);
      if (justNodes && justNodes.w > 0 && justNodes.h > 0) return justNodes;
    }
  } catch {
    // querySelectorAll may be mocked without CSS support.
  }

  try {
    const groups = svg.querySelectorAll(MERMAID_GROUP_SELECTOR);
    const grouped = groups && groups.length ? unionGraphicsBox(groups, svg) : null;
    if (grouped && grouped.w > 0 && grouped.h > 0) return grouped;
  } catch {
    // querySelectorAll may be mocked without CSS support.
  }

  try {
    const painted = svg.querySelectorAll(MERMAID_PAINT_SELECTOR);
    const ink = painted && painted.length ? unionGraphicsBox(painted, svg) : null;
    if (ink && ink.w > 0 && ink.h > 0) return ink;
  } catch {
    // querySelectorAll may be mocked without CSS support.
  }

  const stripped = measureWithoutFullBleed(svg);
  if (stripped && stripped.w > 0 && stripped.h > 0) return stripped;

  try {
    const bbox = svg.getBBox();
    if (bbox.width > 0 && bbox.height > 0) {
      return { x: bbox.x, y: bbox.y, w: bbox.width, h: bbox.height };
    }
  } catch {
    // getBBox throws if the SVG is not yet in the document.
  }

  return parseViewBox(svg);
}

/**
 * One-row mermaid canvas (flowchart LR call path). Gate on mermaid's own
 * viewBox height — not painted getBBox — so a 7-node Chinese chain that
 * already ships as ~1309×70 never enters the crop path.
 */
export function isShallowMermaidStrip(box: MermaidBox | null | undefined): boolean {
  return !!box && box.h > 0 && box.h <= MERMAID_SHALLOW_STRIP_MAX_HEIGHT;
}

function applyMermaidViewport(
  svg: SVGSVGElement,
  boxW: number,
  boxH: number,
  containerWidth: number,
): void {
  svg.removeAttribute("height");
  svg.style.removeProperty("max-width");
  svg.style.removeProperty("max-height");
  svg.style.removeProperty("width");
  svg.style.removeProperty("height");
  svg.style.height = "auto";
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  if (boxW > 0 && boxH > 0) {
    svg.style.aspectRatio = `${boxW} / ${boxH}`;
  }

  if (mermaidShouldScroll(boxW, boxH, containerWidth)) {
    svg.setAttribute("width", String(Math.ceil(boxW)));
    svg.style.maxWidth = "none";
  } else {
    svg.setAttribute("width", "100%");
    svg.style.maxWidth = "100%";
  }
}

function restoreOriginViewBox(svg: SVGSVGElement, originRaw: string | null): void {
  if (originRaw && svg.getAttribute("viewBox") !== originRaw) {
    svg.setAttribute("viewBox", originRaw);
  }
}

/**
 * Size the SVG to the article column.
 *
 * Shallow LR: keep mermaid's original viewBox, width 100%, height auto,
 * aspect-ratio from that viewBox. Do not crop.
 *
 * Deep sequence / tall graphs: crop leftover slack from painted content
 * and keep natural width only when shrinking would crush the ink.
 *
 * Returns true when the size came from painted content (not only the canvas
 * viewBox), so the viewer can retry after fonts / foreignObject layout.
 */
export function fitMermaidSvg(svg: SVGSVGElement, containerWidth: number): boolean {
  if (!svg.getAttribute(MERMAID_ORIGIN_VIEWBOX)) {
    const raw = svg.getAttribute("viewBox");
    if (raw) svg.setAttribute(MERMAID_ORIGIN_VIEWBOX, raw);
  }
  const originRaw = svg.getAttribute(MERMAID_ORIGIN_VIEWBOX);
  const viewBox = parseViewBox(svg);
  const origin = parseViewBoxAttr(originRaw) || viewBox;

  // Shallow flowchart LR. Mermaid 11 already emits a tight canvas
  // (~1309×70). Painted bbox / transform union has repeatedly rewritten
  // that into a tall, clipped coordinate system.
  if (origin && isShallowMermaidStrip(origin)) {
    restoreOriginViewBox(svg, originRaw);
    applyMermaidViewport(svg, origin.w, origin.h, containerWidth);
    return false;
  }

  const content = measureMermaidContent(svg);
  let boxW = 0;
  let boxH = 0;
  let fromContent = false;

  if (content && content.w > 0 && content.h > 0) {
    const next = paddedContentBox(content);
    const settled = !origin || mermaidMeasureLooksSettled(origin, content);
    if (settled) {
      let crop = next;
      // A poisoned union (edgeLabels / getCTM leftovers) can keep the right
      // size but sit hundreds of units outside mermaid's canvas.
      if (origin && !mermaidBoxesOverlap(next, origin)) {
        crop = { x: origin.x, y: origin.y, w: next.w, h: next.h };
      }
      if (!viewBox || viewBoxNeedsCrop(viewBox, content) || viewBoxNeedsExpand(viewBox, content) || crop !== next) {
        svg.setAttribute("viewBox", `${crop.x} ${crop.y} ${crop.w} ${crop.h}`);
      }
      boxW = crop.w;
      boxH = crop.h;
      fromContent = true;
    } else if (viewBox) {
      boxW = viewBox.w;
      boxH = viewBox.h;
    }
  } else if (viewBox) {
    boxW = viewBox.w;
    boxH = viewBox.h;
  }

  applyMermaidViewport(svg, boxW, boxH, containerWidth);
  return fromContent;
}

/**
 * ResizeObserver also fires when our own crop changes figure height.
 * Re-fit only when the article column width actually changed; otherwise
 * the callback fights the layout and browsers log
 * "ResizeObserver loop completed with undelivered notifications."
 */
export function shouldRefitForResize(lastWidth: number, nextWidth: number): boolean {
  return nextWidth > 0 && nextWidth !== lastWidth;
}
