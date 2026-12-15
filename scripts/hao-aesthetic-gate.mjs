import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readRegularFile } from "./lib/regular-file.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundledPath = path.join(root, "src", "creative", "editkinAestheticStandard.json");
const canonicalPath = path.resolve(root, "..", "..", "video-autopilot-kit", "knowledge", "aesthetic_standard.json");
const bundledText = await readFile(bundledPath, "utf8");
const bundled = JSON.parse(bundledText);
assert.equal(bundled.standard_id, "editkin-community-aesthetic-standard");
assert.match(bundled.source_sha256, /^[a-f0-9]{64}$/);
assert.match(bundled.reference_basis.shared_dna_sha256, /^[a-f0-9]{64}$/);
assert.equal(Object.values(bundled.dimensions).reduce((sum, row) => sum + Number(row.weight), 0), 100);
assert.equal(Object.keys(bundled.dimensions).length, 10);
assert.ok(Object.keys(bundled.style_families).length >= 12);
assert.equal(bundled.score_contract.pass_score, 90);
assert.equal(bundled.score_contract.minimum_dimension_rating, 3.5);
assert.equal(bundled.score_contract.human_review_required, true);
assert.ok(!/[A-Z]:[\\/]|private_reference.*(?:path|file)|\.(?:png|jpe?g|webp)\b/i.test(bundledText), "可携美感契约不可泄漏私人路径或参考图文件名");
assert.ok(!/Hao|骆君昊|Hao0321|@[a-z0-9_]+/i.test(bundledText), "可携美感契约不可含创建者姓名或账号");
for (const [domain, route] of Object.entries(bundled.domain_routes)) {
  assert.ok(bundled.style_families[route.primary], `${domain} 缺 primary family`);
  for (const family of route.support ?? []) assert.ok(bundled.style_families[family], `${domain} 缺 support family ${family}`);
}
let canonicalChecked = false;
try {
  const canonicalText = (await readRegularFile(canonicalPath)).toString("utf8");
  const canonical = JSON.parse(canonicalText);
  assert.equal(bundled.source_sha256, createHash("sha256").update(canonicalText).digest("hex"), "Editkin 美感来源 hash 落后 canonical");
  assert.equal(bundled.version, canonical.version, "Editkin 美感契约版本落后 canonical；先跑 npm run aesthetic:sync");
  assert.deepEqual(Object.keys(bundled.dimensions), Object.keys(canonical.dimensions), "Editkin 十维评分维度与 canonical 漂移");
  for (const [id, row] of Object.entries(canonical.dimensions)) {
    assert.equal(bundled.dimensions[id].weight, row.weight, `Editkin ${id} 权重与 canonical 漂移`);
  }
  assert.deepEqual(bundled.style_families, canonical.style_families, "Editkin 美术家族与 canonical 漂移");
  assert.deepEqual(bundled.domain_routes, canonical.domain_routes, "Editkin 题材路由与 canonical 漂移");
  canonicalChecked = true;
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
console.log(JSON.stringify({ status: "GREEN", standard: `${bundled.standard_id}@${bundled.version}`, dimensions: Object.keys(bundled.dimensions).length, families: Object.keys(bundled.style_families).length, canonicalChecked, sha256: createHash("sha256").update(bundledText).digest("hex") }));
