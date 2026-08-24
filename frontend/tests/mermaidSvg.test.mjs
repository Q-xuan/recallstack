import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  fitMermaidSvg,
  parseViewBoxAttr,
  shouldRefitForResize,
  stripMermaidViewportLock,
} from "../src/lib/mermaidSvg.ts";

function mockSvg({ viewBox }) {
  const attrs = viewBox ? { viewBox } : {};
  const styleProps = {};
  const writes = [];
  return {
    attributes: attrs,
    writes,
    style: {
      removeProperty(name) {
        delete styleProps[name];
      },
      set height(value) {
        styleProps.height = value;
      },
      set maxWidth(value) {
        styleProps.maxWidth = value;
      },
      set maxHeight(value) {
        styleProps.maxHeight = value;
      },
      set width(value) {
        styleProps.width = value;
      },
      set aspectRatio(value) {
        styleProps.aspectRatio = value;
      },
      get height() {
        return styleProps.height;
      },
      get maxWidth() {
        return styleProps.maxWidth;
      },
      get width() {
        return styleProps.width;
      },
      get aspectRatio() {
        return styleProps.aspectRatio;
      },
    },
    getAttribute(name) {
      return attrs[name] ?? null;
    },
    setAttribute(name, value) {
      writes.push([name, String(value)]);
      attrs[name] = String(value);
    },
    removeAttribute(name) {
      delete attrs[name];
    },
  };
}

describe("stripMermaidViewportLock", () => {
  it("drops mermaid width/height/max-width and sets width=100%", () => {
    const raw =
      '<svg viewBox="0 0 1400 80" width="1400" height="80" style="max-width: 1400px; color: red;"></svg>';
    const out = stripMermaidViewportLock(raw);
    assert.match(out, /width="100%"/);
    assert.doesNotMatch(out, /height=/);
    assert.doesNotMatch(out, /max-width/);
    assert.match(out, /style="color: red"/);
    assert.match(out, /preserveAspectRatio="xMidYMid meet"/);
  });

  it("does not rewrite mermaid's viewBox", () => {
    const raw = '<svg viewBox="-8 -4 1309.2 70.5" width="1309" style="max-width: 1309px;"></svg>';
    const out = stripMermaidViewportLock(raw);
    assert.match(out, /viewBox="-8 -4 1309.2 70.5"/);
  });
});

describe("fitMermaidSvg", () => {
  it("sizes from the current viewBox and never writes viewBox", () => {
    const svg = mockSvg({ viewBox: "0 0 1309 70" });
    fitMermaidSvg(svg);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1309 70");
    assert.equal(svg.writes.some(([name]) => name === "viewBox"), false);
    assert.equal(svg.getAttribute("width"), "100%");
    assert.equal(svg.style.width, "100%");
    assert.equal(svg.style.maxWidth, "100%");
    assert.equal(svg.style.height, "auto");
    assert.equal(svg.style.aspectRatio, "1309 / 70");
    assert.equal(svg.getAttribute("preserveAspectRatio"), "xMidYMid meet");
  });

  it("keeps a 3-node LR viewBox (no getBBox crop into the top-left)", () => {
    const svg = mockSvg({ viewBox: "0 0 612 70" });
    fitMermaidSvg(svg);
    assert.equal(svg.getAttribute("viewBox"), "0 0 612 70");
    assert.equal(svg.style.aspectRatio, "612 / 70");
    assert.equal(svg.getAttribute("width"), "100%");
  });

  it("does not invent a crop when the viewBox is a deep canvas", () => {
    const svg = mockSvg({ viewBox: "0 0 1600 900" });
    fitMermaidSvg(svg);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1600 900");
    assert.equal(svg.writes.some(([name]) => name === "viewBox"), false);
    assert.equal(svg.style.aspectRatio, "1600 / 900");
    assert.equal(svg.getAttribute("width"), "100%");
  });
});

describe("parseViewBoxAttr", () => {
  it("reads mermaid's four-number canvas", () => {
    assert.deepEqual(parseViewBoxAttr("0 0 1309 70"), { x: 0, y: 0, w: 1309, h: 70 });
    assert.equal(parseViewBoxAttr(""), null);
  });
});

describe("shouldRefitForResize", () => {
  it("skips when only figure height changed (same column width)", () => {
    assert.equal(shouldRefitForResize(720, 720), false);
  });

  it("refits when the article column width changes", () => {
    assert.equal(shouldRefitForResize(720, 640), true);
  });

  it("skips a zero-width container that has not laid out yet", () => {
    assert.equal(shouldRefitForResize(-1, 0), false);
    assert.equal(shouldRefitForResize(0, 0), false);
  });
});

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/lib/mermaidSvg.ts"),
  "utf8",
);

describe("no runtime crop / measure", () => {
  it("does not rewrite viewBox or union getBBox", () => {
    assert.doesNotMatch(src, /setAttribute\(\s*["']viewBox["']/);
    assert.doesNotMatch(src, /getBBox/);
    assert.doesNotMatch(src, /viewBoxNeedsCrop|measureMermaidContent|MERMAID_ORIGIN_VIEWBOX/);
  });
});
