/**
 * Browser self-proof: mermaid 11 native viewBox for the two wiki charts,
 * then width:100% + height:auto in a 730px article column. Never crops viewBox.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { fitMermaidSvg, stripMermaidViewportLock } from "../src/lib/mermaidSvg.ts";

const here = dirname(fileURLToPath(import.meta.url));
const mermaidSrc = readFileSync(join(here, "../node_modules/mermaid/dist/mermaid.min.js"), "utf8");

const ARCH = `flowchart LR
  s0["CLI 启动器"] --> s1["Bundle 装配"] --> s2["Boot/Cordis"] --> s3["ACP 协议层"] --> s4["API 网关"] --> s5["Client 运行时"] --> s6["Web 应用壳"]`;

const SEAM = `flowchart LR
  A["Service Definition"] --> B["Provider"] --> C["Consumer"]`;

const COLUMN = 730;

function parseViewBox(svg) {
  const m = svg.match(/\bviewBox="([^"]+)"/);
  if (!m) return null;
  const [x, y, w, h] = m[1].trim().split(/[\s,]+/).map(Number);
  return { raw: m[1], x, y, w, h };
}

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.setContent("<!DOCTYPE html><html><head><meta charset='utf-8'></head><body></body></html>");
await page.addScriptTag({ content: mermaidSrc });

const rawReports = await page.evaluate(async ({ arch, seam }) => {
  window.mermaid.initialize({
    startOnLoad: false,
    theme: "default",
    themeVariables: { fontFamily: "inherit", background: "transparent" },
    flowchart: { useMaxWidth: true },
  });
  const a = await window.mermaid.render("proof-arch", arch);
  const s = await window.mermaid.render("proof-seam", seam);
  return { archSvg: a.svg, seamSvg: s.svg };
}, { arch: ARCH, seam: SEAM });

function applyCssAndMeasure(name, source, rawSvg, expectedLabels) {
  const native = parseViewBox(rawSvg);
  const stripped = stripMermaidViewportLock(rawSvg);
  const afterStrip = parseViewBox(stripped);
  if (afterStrip && native && afterStrip.raw !== native.raw) {
    throw new Error(`${name}: stripMermaidViewportLock rewrote viewBox`);
  }

  return page.evaluate(
    ({ html, column, labels }) => {
      const host = document.createElement("div");
      host.style.cssText = `width:${column}px;overflow:hidden;line-height:0;background:#f4f4f5;`;
      host.innerHTML = html;
      document.body.appendChild(host);
      const svg = host.querySelector("svg");
      if (!svg) throw new Error("no svg");
      svg.setAttribute("width", "100%");
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      svg.style.width = "100%";
      svg.style.maxWidth = "100%";
      svg.style.height = "auto";
      svg.style.display = "block";
      const vb = svg.getAttribute("viewBox") || "";
      const [x, y, w, h] = vb.trim().split(/[\s,]+/).map(Number);
      if (w > 0 && h > 0) svg.style.aspectRatio = `${w} / ${h}`;

      const svgBox = svg.getBoundingClientRect();
      const hostBox = host.getBoundingClientRect();
      const nodes = [...svg.querySelectorAll(".node")].map((node) => {
        const box = node.getBoundingClientRect();
        const label = (node.textContent || "").replace(/\s+/g, " ").trim();
        return {
          label,
          left: Number(box.left.toFixed(1)),
          top: Number(box.top.toFixed(1)),
          width: Number(box.width.toFixed(1)),
          height: Number(box.height.toFixed(1)),
          fullyVisible:
            box.left >= hostBox.left - 1 &&
            box.right <= hostBox.right + 1 &&
            box.top >= hostBox.top - 1 &&
            box.bottom <= hostBox.bottom + 1,
        };
      });
      const missing = labels.filter((want) => !nodes.some((n) => n.label.includes(want)));
      const slackLeft = nodes.length ? Math.min(...nodes.map((n) => n.left - hostBox.left)) : 0;
      const slackRight = nodes.length ? hostBox.right - Math.max(...nodes.map((n) => n.left + n.width)) : 0;
      const slackTop = nodes.length ? Math.min(...nodes.map((n) => n.top - hostBox.top)) : 0;
      const slackBottom = nodes.length
        ? hostBox.bottom - Math.max(...nodes.map((n) => n.top + n.height))
        : 0;
      host.remove();
      return {
        viewBox: vb,
        svgWidth: Number(svgBox.width.toFixed(1)),
        svgHeight: Number(svgBox.height.toFixed(1)),
        nodeCount: nodes.length,
        nodes,
        missingLabels: missing,
        slackPx: {
          left: Number(slackLeft.toFixed(1)),
          right: Number(slackRight.toFixed(1)),
          top: Number(slackTop.toFixed(1)),
          bottom: Number(slackBottom.toFixed(1)),
        },
      };
    },
    { html: stripped, column: COLUMN, labels: expectedLabels },
  ).then((measured) => {
    const mock = {
      attributes: { viewBox: afterStrip?.raw ?? "" },
      style: {
        props: {},
        removeProperty(n) {
          delete this.props[n];
        },
        set height(v) {
          this.props.height = v;
        },
        set maxWidth(v) {
          this.props.maxWidth = v;
        },
        set maxHeight(v) {
          this.props.maxHeight = v;
        },
        set width(v) {
          this.props.width = v;
        },
        set aspectRatio(v) {
          this.props.aspectRatio = v;
        },
        get height() {
          return this.props.height;
        },
        get maxWidth() {
          return this.props.maxWidth;
        },
        get aspectRatio() {
          return this.props.aspectRatio;
        },
      },
      getAttribute(n) {
        return this.attributes[n] ?? null;
      },
      setAttribute(n, v) {
        this.attributes[n] = String(v);
      },
      removeAttribute(n) {
        delete this.attributes[n];
      },
    };
    fitMermaidSvg(mock);
    return {
      name,
      source,
      nativeViewBox: native,
      viewBoxAfterStrip: afterStrip,
      viewBoxAfterFit: parseViewBox(`<svg viewBox="${mock.getAttribute("viewBox")}"></svg>`),
      fitWidth: mock.getAttribute("width"),
      fitMaxWidth: mock.style.maxWidth,
      fitHeight: mock.style.height,
      fitAspectRatio: mock.style.aspectRatio,
      preserveAspectRatio: mock.getAttribute("preserveAspectRatio"),
      columnPx: COLUMN,
      scaledHeightPx: native ? Number(((COLUMN * native.h) / native.w).toFixed(2)) : null,
      measured,
    };
  });
}

const reports = await Promise.all([
  applyCssAndMeasure("系统架构 7 节点", ARCH, rawReports.archSvg, [
    "CLI 启动器",
    "Bundle 装配",
    "Boot/Cordis",
    "ACP 协议层",
    "API 网关",
    "Client 运行时",
    "Web 应用壳",
  ]),
  applyCssAndMeasure("Capability Seam 3 节点", SEAM, rawReports.seamSvg, [
    "Service Definition",
    "Provider",
    "Consumer",
  ]),
]);

await browser.close();

const outDir = join(here, "../tests/fixtures");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, "mermaid-viewbox-proof.json");
writeFileSync(outFile, JSON.stringify(reports, null, 2));
console.log(JSON.stringify(reports, null, 2));
console.log(`\nWrote ${outFile}`);
