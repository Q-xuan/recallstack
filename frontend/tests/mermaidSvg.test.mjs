import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  MERMAID_MIN_READABLE_HEIGHT,
  MERMAID_ORIGIN_VIEWBOX,
  MERMAID_SHALLOW_STRIP_MAX_HEIGHT,
  MERMAID_ULTRA_WIDE_RATIO,
  VIEWBOX_PAD,
  fitMermaidSvg,
  isShallowMermaidStrip,
  mermaidBoxesOverlap,
  mermaidMeasureLooksSettled,
  mermaidShouldScroll,
  paddedContentBox,
  parseViewBoxAttr,
  shouldRefitForResize,
  stripMermaidViewportLock,
  viewBoxNeedsCrop,
  viewBoxNeedsExpand,
} from "../src/lib/mermaidSvg.ts";

function identityCtm() {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

function translateCtm(e, f) {
  return { a: 1, b: 0, c: 0, d: 1, e, f };
}

function mockSvg({ viewBox, bbox, nodes = [] }) {
  const attrs = viewBox ? { viewBox } : {};
  const styleProps = {};
  return {
    attributes: attrs,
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
      get aspectRatio() {
        return styleProps.aspectRatio;
      },
    },
    children: [],
    getAttribute(name) {
      return attrs[name] ?? null;
    },
    setAttribute(name, value) {
      attrs[name] = String(value);
    },
    removeAttribute(name) {
      delete attrs[name];
    },
    getBBox() {
      return bbox;
    },
    querySelectorAll() {
      return nodes;
    },
    querySelector(sel) {
      // Real mermaid has a `.nodes` parent group. Tests pass painted `.node`
      // elements via `nodes`; do not treat the first one as that group.
      if (sel === ".nodes" || (typeof sel === "string" && sel.startsWith(":scope"))) {
        return null;
      }
      return nodes[0] ?? null;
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
  });
});

describe("isShallowMermaidStrip", () => {
  it("treats mermaid 11's 7-node Chinese LR canvas (~1309×70) as a strip", () => {
    assert.equal(isShallowMermaidStrip({ x: 0, y: 0, w: 1309, h: 70 }), true);
    assert.ok(70 <= MERMAID_SHALLOW_STRIP_MAX_HEIGHT);
  });

  it("does not treat a sequence / tall graph as a strip", () => {
    assert.equal(isShallowMermaidStrip({ x: 0, y: 0, w: 3200, h: 480 }), false);
    assert.equal(isShallowMermaidStrip(null), false);
  });
});

describe("viewBoxNeedsCrop", () => {
  it("still reports slack on a deep leftover canvas (helper only; fit must not use this on a shallow origin)", () => {
    const viewBox = { x: 0, y: 0, w: 1400, h: 200 };
    const content = { x: 8, y: 8, w: 1360, h: 168 };
    assert.equal(viewBoxNeedsCrop(viewBox, content), true);
    assert.equal(isShallowMermaidStrip(viewBox), false, "200px is above the strip gate");
  });

  it("reports slack when a deep viewBox is much taller than painted nodes", () => {
    assert.equal(
      viewBoxNeedsCrop({ x: 0, y: 0, w: 1400, h: 420 }, { x: 10, y: 10, w: 1360, h: 70 }),
      true,
    );
  });

  it("leaves a tight viewBox alone", () => {
    const box = { x: 0, y: 0, w: 800, h: 90 };
    assert.equal(viewBoxNeedsCrop(box, { x: VIEWBOX_PAD, y: VIEWBOX_PAD, w: 776, h: 66 }), false);
  });
});

describe("mermaidShouldScroll", () => {
  it("fills a 7-node Chinese flowchart LR instead of opening a gutter", () => {
    // CLI 启动器 → Bundle 装配 → … → Web 应用壳. Mermaid 11 natural
    // viewBox is ~1309×70; article column ~730. Old 72px gate treated
    // 70 * (730/1309) ≈ 39 as "unreadable" and forced overflow-x.
    const boxW = 1309;
    const boxH = 70;
    const column = 730;
    assert.ok(boxH <= MERMAID_SHALLOW_STRIP_MAX_HEIGHT);
    assert.ok(boxH * (column / boxW) < 72, "this is the #18 false-positive");
    assert.equal(mermaidShouldScroll(boxW, boxH, column), false);
  });

  it("fills a wide shallow strip (zoom is for reading labels)", () => {
    assert.equal(mermaidShouldScroll(2400, 80, 700), false);
  });

  it("fills the column when a deep chart stays usable at column width", () => {
    assert.equal(mermaidShouldScroll(1200, 400, 700), false);
    assert.ok(400 * (700 / 1200) >= MERMAID_MIN_READABLE_HEIGHT);
  });

  it("keeps a deep ultra-wide sequence/graph at natural width so it can scroll", () => {
    assert.ok(480 > MERMAID_SHALLOW_STRIP_MAX_HEIGHT);
    assert.ok(3200 / 700 >= MERMAID_ULTRA_WIDE_RATIO);
    assert.equal(mermaidShouldScroll(3200, 480, 700), true);
  });
});

describe("mermaidMeasureLooksSettled", () => {
  it("rejects a single local node on mermaid's wide LR canvas", () => {
    assert.equal(
      mermaidMeasureLooksSettled({ x: 0, y: 0, w: 1400, h: 420 }, { x: -70, y: -27, w: 150, h: 54 }),
      false,
    );
  });

  it("accepts a chain that already spans most of the canvas width", () => {
    assert.equal(
      mermaidMeasureLooksSettled({ x: 0, y: 0, w: 1400, h: 420 }, { x: 12, y: 10, w: 1360, h: 70 }),
      true,
    );
  });
});

describe("mermaidBoxesOverlap", () => {
  it("detects a poisoned crop that sits outside mermaid's canvas", () => {
    assert.equal(
      mermaidBoxesOverlap(
        { x: -811, y: -326, w: 1330, h: 78 },
        { x: 0, y: 0, w: 1400, h: 420 },
      ),
      false,
    );
    assert.equal(
      mermaidBoxesOverlap({ x: 0, y: 0, w: 1330, h: 78 }, { x: 0, y: 0, w: 1400, h: 420 }),
      true,
    );
  });
});

describe("viewBoxNeedsExpand", () => {
  it("expands when a later measure is wider than an early one-node crop", () => {
    assert.equal(
      viewBoxNeedsExpand({ x: -90, y: -39, w: 198, h: 78 }, { x: 10, y: 10, w: 1200, h: 54 }),
      true,
    );
  });
});

describe("fitMermaidSvg", () => {
  it("keeps mermaid's native 1309×70 viewBox and fills the column (no crop)", () => {
    // CLI 启动器 → … → Web 应用壳. Painted bbox on mermaid 11 + Chinese
    // foreignObject is untrustworthy; cropping it put the chain at the
    // bottom-left of a tall box and clipped the last node to「Web 后…」.
    const nodes = [
      {
        getBBox: () => ({ x: 12, y: 8, width: 1280, height: 54 }),
      },
    ];
    const svg = mockSvg({
      viewBox: "0 0 1309 70",
      bbox: { x: 0, y: 0, width: 1309, height: 70 },
      nodes,
    });
    const fitted = fitMermaidSvg(svg, 730);
    assert.equal(fitted, false, "size comes from mermaid's canvas, not painted ink");
    assert.equal(svg.getAttribute("viewBox"), "0 0 1309 70");
    assert.equal(svg.getAttribute(MERMAID_ORIGIN_VIEWBOX), "0 0 1309 70");
    assert.equal(svg.getAttribute("width"), "100%");
    assert.equal(svg.style.maxWidth, "100%");
    assert.equal(svg.style.height, "auto");
    assert.equal(svg.style.aspectRatio, "1309 / 70");
    assert.equal(svg.getAttribute("preserveAspectRatio"), "xMidYMid meet");
  });

  it("does not rewrite a shallow origin even when painted bbox looks like leftover slack", () => {
    // Old crop path: origin 1309×70, painted 1280×54 → viewBoxNeedsCrop
    // true → rewrite. That is the #19-after regression and must not happen.
    const nodes = [{ getBBox: () => ({ x: 10, y: 10, width: 1200, height: 40 }) }];
    const svg = mockSvg({
      viewBox: "0 0 1309 70",
      bbox: { x: 0, y: 0, width: 1309, height: 70 },
      nodes,
    });
    assert.equal(
      viewBoxNeedsCrop({ x: 0, y: 0, w: 1309, h: 70 }, { x: 10, y: 10, w: 1200, h: 40 }),
      true,
      "helper still sees slack — fit must ignore it on a shallow origin",
    );
    fitMermaidSvg(svg, 720);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1309 70");
    assert.equal(svg.getAttribute("width"), "100%");
    assert.equal(svg.style.aspectRatio, "1309 / 70");
  });

  it("restores mermaid's origin if a previous crop already rewrote a shallow viewBox", () => {
    const svg = mockSvg({
      viewBox: "-12 -200 800 400",
      bbox: { x: -12, y: -200, width: 800, height: 400 },
      nodes: [{ getBBox: () => ({ x: 0, y: 0, width: 800, height: 400 }) }],
    });
    svg.setAttribute(MERMAID_ORIGIN_VIEWBOX, "0 0 1309 70");
    fitMermaidSvg(svg, 720);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1309 70");
    assert.equal(svg.style.aspectRatio, "1309 / 70");
    assert.equal(svg.getAttribute("width"), "100%");
  });

  it("ignores a poisoned painted union on a shallow LR (old crop must not run)", () => {
    const nodes = [{ getBBox: () => ({ x: -811, y: -326, width: 1330, height: 54 }) }];
    const svg = mockSvg({
      viewBox: "0 0 1309 70",
      bbox: { x: 0, y: 0, width: 1309, height: 70 },
      nodes,
    });
    fitMermaidSvg(svg, 720);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1309 70");
    assert.equal(svg.getAttribute("width"), "100%");
  });

  it("does not crop a shallow strip from translated node bboxes (old CTM crop)", () => {
    const nodes = [80, 320, 560].map((tx) => ({
      getBBox: () => ({ x: -70, y: -27, width: 140, height: 54 }),
      getCTM: () => translateCtm(tx, 40),
    }));
    const svg = mockSvg({
      viewBox: "0 0 1309 70",
      bbox: { x: 0, y: 0, width: 1309, height: 70 },
      nodes,
    });
    svg.getScreenCTM = () => identityCtm();
    fitMermaidSvg(svg, 720);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1309 70");
    assert.equal(svg.getAttribute("width"), "100%");
    assert.equal(svg.style.aspectRatio, "1309 / 70");
  });

  it("uses natural width when a deep ultra-wide chart would crush", () => {
    const nodes = [
      {
        getBBox: () => ({ x: 0, y: 0, width: 3200, height: 480 }),
      },
    ];
    const svg = mockSvg({
      viewBox: "0 0 3200 480",
      bbox: { x: 0, y: 0, width: 3200, height: 480 },
      nodes,
    });
    fitMermaidSvg(svg, 700);
    const box = paddedContentBox({ x: 0, y: 0, w: 3200, h: 480 });
    assert.ok(box.h > MERMAID_SHALLOW_STRIP_MAX_HEIGHT);
    assert.equal(svg.getAttribute("width"), String(Math.ceil(box.w)));
    assert.equal(svg.style.maxWidth, "none");
  });

  it("crops leftover slack on a deep sequence leftover canvas", () => {
    const nodes = [
      {
        getBBox: () => ({ x: 20, y: 30, width: 1500, height: 700 }),
      },
    ];
    const svg = mockSvg({
      viewBox: "0 0 1600 900",
      bbox: { x: 0, y: 0, width: 1600, height: 900 },
      nodes,
    });
    const fitted = fitMermaidSvg(svg, 720);
    assert.equal(fitted, true);
    const next = parseViewBoxAttr(svg.getAttribute("viewBox"));
    const expected = paddedContentBox({ x: 20, y: 30, w: 1500, h: 700 });
    assert.ok(next);
    assert.equal(next.w, expected.w);
    assert.equal(next.h, expected.h);
    assert.ok(next.h > MERMAID_SHALLOW_STRIP_MAX_HEIGHT);
    assert.equal(svg.getAttribute("width"), "100%");
    assert.equal(svg.style.aspectRatio, `${expected.w} / ${expected.h}`);
  });

  it("does not lock a one-node local box onto a deep mermaid canvas", () => {
    const nodes = [{ getBBox: () => ({ x: -70, y: -27, width: 140, height: 54 }) }];
    const svg = mockSvg({
      viewBox: "0 0 1400 420",
      bbox: { x: 0, y: 0, width: 1400, height: 420 },
      nodes,
    });
    const fitted = fitMermaidSvg(svg, 720);
    assert.equal(fitted, false);
    assert.equal(svg.getAttribute("viewBox"), "0 0 1400 420");
    assert.equal(svg.getAttribute(MERMAID_ORIGIN_VIEWBOX), "0 0 1400 420");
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
