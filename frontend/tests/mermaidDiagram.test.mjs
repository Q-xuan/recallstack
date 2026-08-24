import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const diagramSrc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/components/MermaidDiagram.tsx"),
  "utf8",
);

describe("MermaidDiagram fit persistence", () => {
  it("injects svg on the body ref so React cannot re-commit the unfitted string", () => {
    assert.match(diagramSrc, /container\.innerHTML\s*=\s*svg/);
    assert.match(diagramSrc, /const OWNED_HTML = \{ __html: "" \}/);
    assert.match(diagramSrc, /dangerouslySetInnerHTML=\{OWNED_HTML\}/);
    assert.doesNotMatch(
      diagramSrc,
      /className="rs-diagram-body"[\s\S]{0,80}dangerouslySetInnerHTML=\{\{\s*__html:\s*svg/,
    );
  });

  it("does not setState from the fit path (that reset wiped viewBox / aspect-ratio)", () => {
    assert.doesNotMatch(diagramSrc, /setLightboxSvg\(/);
    const applyBlock = diagramSrc.match(/const apply = \(force: boolean\) => \{[\s\S]*?\n    \};/);
    assert.ok(applyBlock, "expected apply(force) helper");
    assert.doesNotMatch(applyBlock[0], /set[A-Z]\w+\(/);
    assert.match(applyBlock[0], /fitMermaidSvg\(el,\s*width\)/);
  });

  it("reads the live fitted svg when opening the lightbox", () => {
    assert.match(diagramSrc, /function openZoom\(\)/);
    assert.match(diagramSrc, /querySelector\("svg"\)/);
    assert.match(diagramSrc, /setZoomHtml\(el\?\.outerHTML \|\| svg\)/);
  });

  it("debounces ResizeObserver and skips height-only callbacks", () => {
    assert.match(diagramSrc, /shouldRefitForResize\(lastWidth,\s*width\)/);
    assert.match(diagramSrc, /ResizeObserver\(\(\) => \{/);
    assert.match(diagramSrc, /requestAnimationFrame\(\(\) => apply\(false\)\)/);
  });

  it("retries must not crop a shallow LR mermaid canvas", () => {
    assert.match(diagramSrc, /keeps mermaid's own viewBox/);
    assert.doesNotMatch(diagramSrc, /so a shallow LR chart can crop/);
  });
});

const cssSrc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/index.css"),
  "utf8",
);

describe("diagram CSS does not fight mermaidShouldScroll", () => {
  it("does not lock svg width to 100% (fitMermaidSvg sets 100% or natural)", () => {
    const block = cssSrc.match(/\.rs-diagram-body svg \{[\s\S]*?\}/);
    assert.ok(block, "expected .rs-diagram-body svg rule");
    assert.doesNotMatch(block[0], /width:\s*100%/);
    assert.doesNotMatch(block[0], /max-width:\s*100%/);
  });

  it("does not paint a fat overlay scrollbar over a shallow LR strip", () => {
    const block = cssSrc.match(/\.rs-diagram-body \{[\s\S]*?\n\}/);
    assert.ok(block, "expected .rs-diagram-body rule");
    assert.match(block[0], /scrollbar-width:\s*(thin|none)/);
    assert.match(cssSrc, /\.rs-diagram-body::-webkit-scrollbar \{[\s\S]*?height:\s*4px/);
  });
});
