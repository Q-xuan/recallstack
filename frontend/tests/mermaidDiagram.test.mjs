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

  it("does not setState from the fit path", () => {
    assert.doesNotMatch(diagramSrc, /setLightboxSvg\(/);
    const applyBlock = diagramSrc.match(/const apply = \(force: boolean\) => \{[\s\S]*?\n    \};/);
    assert.ok(applyBlock, "expected apply(force) helper");
    assert.doesNotMatch(applyBlock[0], /set[A-Z]\w+\(/);
    assert.match(applyBlock[0], /fitMermaidSvg\(el\)/);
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

  it("asks mermaid to useMaxWidth instead of measuring a crop", () => {
    assert.match(diagramSrc, /useMaxWidth:\s*true/);
    assert.doesNotMatch(diagramSrc, /useMaxWidth:\s*false/);
  });
});

const cssSrc = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/index.css"),
  "utf8",
);

describe("diagram CSS forces column fit without scrollbars", () => {
  it("locks svg to width 100% / height auto", () => {
    const block = cssSrc.match(/\.rs-diagram-body svg \{[\s\S]*?\}/);
    assert.ok(block, "expected .rs-diagram-body svg rule");
    assert.match(block[0], /width:\s*100%\s*!important/);
    assert.match(block[0], /max-width:\s*100%\s*!important/);
    assert.match(block[0], /height:\s*auto\s*!important/);
    assert.match(block[0], /display:\s*block/);
  });

  it("hides overflow so a shallow LR strip has no fat gutter", () => {
    const block = cssSrc.match(/\.rs-diagram-body \{[\s\S]*?\n\}/);
    assert.ok(block, "expected .rs-diagram-body rule");
    assert.match(block[0], /overflow-x:\s*hidden/);
    assert.match(block[0], /overflow-y:\s*hidden/);
  });
});
