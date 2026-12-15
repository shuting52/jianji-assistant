import index from "../generated/fontFaceIndex.json";

type FontFamilyEntry = readonly [family: string, id: string, weights: readonly number[]];

/** Numeric tokens in physical aliases (e.g. "... 850") are not valid unquoted
 * CSS family identifiers. ASS uses the raw name; CSS consumers need a string. */
export function cssFontFamily(family: string | undefined): string | undefined {
  return family === undefined ? undefined : `"${family.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replace(/[\r\n\f]/g, " ")}"`;
}

export interface ResolvedFontFace {
  fontFamily: string;
  fontWeight: number;
  fontFile: string;
  faceId: string;
  requestedWeight: number;
  weightSubstituted: boolean;
}

/** Generated index is gate-bound to the canonical, licensed physical font pack. */
export function resolveBundledFontFace(family: string, requestedWeight: number): ResolvedFontFace | undefined {
  if (!Number.isFinite(requestedWeight) || requestedWeight < 100 || requestedWeight > 900) {
    throw new Error("字重必须在 100 到 900 之间。");
  }
  // JSON tuple shape is produced and independently validated by open-font-gate.
  // 简体界面使用 SC 字体名，内置字体包为 TC 字形，解析时做别名映射
  const canonical = family === "Noto Sans SC" ? "Noto Sans TC" : family === "Noto Serif SC" ? "Noto Serif TC" : family;
  const entry = (index as unknown as readonly FontFamilyEntry[]).find(([name]) => name === canonical);
  if (!entry) return undefined; // Custom font paths retain their separate, unverified contract.
  const [, id, weights] = entry;
  let resolved = weights[0];
  if (resolved === undefined) throw new Error(`字体未提供实体字重：${family}`);
  for (const weight of weights) {
    const delta = Math.abs(weight - requestedWeight);
    if (delta < Math.abs(resolved - requestedWeight) || (delta === Math.abs(resolved - requestedWeight) && weight < resolved)) resolved = weight;
  }
  const faceId = `EditkinFace-${id}-${resolved}`;
  return {
    fontFamily: `EditkinFace ${id} ${resolved}`,
    fontWeight: resolved,
    fontFile: `render/${faceId}.ttf`,
    faceId,
    requestedWeight,
    weightSubstituted: resolved !== requestedWeight,
  };
}
