export function assessSmartCutBenchmark(measurement) {
  const findings = [];
  const add = (pass, code, message) => findings.push({ status: pass ? "PASS" : "FAIL", code, message });
  const ranges = Array.isArray(measurement?.ranges) ? measurement.ranges : [];
  const validRanges = ranges.length > 0 && ranges.every((range, index) => (
    Number.isInteger(range.startFrame)
    && Number.isInteger(range.endFrame)
    && range.startFrame >= 0
    && range.endFrame > range.startFrame
    && (index === 0 || range.startFrame >= ranges[index - 1].endFrame)
  ));
  add(measurement?.inputSilenceCount === 10_000, "frozen-dataset", "必须使用 10,000 段冻结 silence fixture");
  add(measurement?.equivalentToReference === true, "reference-equivalence", "Rust 结果必须逐项等同独立 TypeScript reference");
  add(validRanges, "range-contract", "输出区间必须非空、递增、互不重叠且使用整数 frame");
  add(Number.isFinite(measurement?.p95Ms) && measurement.p95Ms <= 100, "latency-p95", "10,000 段决策 p95 必须不高于 100ms");
  add(typeof measurement?.engine === "string" && measurement.engine.startsWith("hao-core-rust-"), "native-engine", "正式候选必须由 hao-core Rust 产生");
  add(Number.isInteger(measurement?.removedFrames) && measurement.removedFrames > 0, "non-trivial-output", "fixture 必须实际移除内容，避免空操作假绿灯");
  return { status: findings.every((finding) => finding.status === "PASS") ? "GREEN" : "BLOCK", findings };
}
