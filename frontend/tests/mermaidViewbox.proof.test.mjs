import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const proof = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "fixtures/mermaid-viewbox-proof.json"),
    "utf8",
  ),
);

function byName(name) {
  const row = proof.find((item) => item.name === name);
  assert.ok(row, `missing proof row: ${name}`);
  return row;
}

describe("mermaid native viewBox proof (Chrome + mermaid 11.14)", () => {
  it("keeps mermaid's 7-node Chinese LR viewBox and shows every label at column width", () => {
    const row = byName("系统架构 7 节点");
    assert.equal(row.nativeViewBox.raw, row.viewBoxAfterStrip.raw);
    assert.equal(row.nativeViewBox.raw, row.viewBoxAfterFit.raw);
    assert.ok(row.nativeViewBox.w > 1200 && row.nativeViewBox.w < 1400);
    assert.equal(row.nativeViewBox.h, 70);
    assert.equal(row.fitWidth, "100%");
    assert.equal(row.fitHeight, "auto");
    assert.equal(row.measured.nodeCount, 7);
    assert.deepEqual(row.measured.missingLabels, []);
    assert.ok(row.measured.nodes.every((n) => n.fullyVisible));
    assert.ok(row.measured.nodes.some((n) => n.label.includes("Web 应用壳")));
    assert.ok(row.measured.slackPx.left < 20 && row.measured.slackPx.right < 20);
    assert.equal(row.measured.svgWidth, 730);
    assert.ok(row.measured.svgHeight < 50, "box height should hug the shallow strip");
  });

  it("spreads the 3-node Capability Seam across the column (no top-left empty shell)", () => {
    const row = byName("Capability Seam 3 节点");
    assert.equal(row.nativeViewBox.raw, row.viewBoxAfterFit.raw);
    assert.ok(row.nativeViewBox.w > 500 && row.nativeViewBox.w < 600);
    assert.equal(row.nativeViewBox.h, 70);
    assert.equal(row.measured.nodeCount, 3);
    assert.deepEqual(row.measured.missingLabels, []);
    assert.ok(row.measured.nodes.every((n) => n.fullyVisible));
    assert.equal(row.measured.svgWidth, 730);
    const left = row.measured.nodes[0];
    const right = row.measured.nodes[2];
    assert.match(left.label, /Service Definition/);
    assert.match(right.label, /Consumer/);
    assert.ok(right.left > 500, "Consumer must sit on the right of the column, not the top-left");
    assert.ok(row.measured.slackPx.left < 20 && row.measured.slackPx.right < 20);
  });
});
