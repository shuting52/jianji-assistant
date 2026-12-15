import type { MediaAsset, MediaColorMetadata } from "../domain/types";
import { HLG_DISPLAY_LINEAR_FILTER } from "../color/displayTransfer";
import { hasLinearWhiteBalance, linearWhiteBalanceFilters, rec709OetfDecodeFilters, type LinearWhiteBalanceColor } from "../color/linearWhiteBalance";
import { strictMediaColorInterpretation } from "../application/sourceDisplayMetadata";

export type LinearWhiteBalanceInputConvention = "rec709-oetf" | "hlg-linear" | "pq-display-linear";
const PQ_WHITE_BALANCE_UNAVAILABLE = "PQ 线性／参考白平衡尚未完成版本化与输出验证；已停止应用并保留原有参数，零白平衡与一般曝光不受影响";

/** Only the new linear correction opts into this strict interpretation boundary.
 * Missing metadata is not used to override an explicit input transform. Unknown,
 * contradictory and camera-Log transforms cannot silently become Rec709.
 */
export function linearWhiteBalanceInput(asset: MediaAsset): "rec709" | "hlg" | "pq" {
  const metadata = asset.color, selected = metadata?.interpretation ?? "auto";
  const transfer = metadata?.transfer?.toLowerCase();
  const hdrSelected = selected === "hlg" || selected === "pq";
  const hdrTagged = transfer !== undefined && ["arib-std-b67", "hlg", "smpte2084", "pq"].includes(transfer);
  if (hdrSelected || hdrTagged) {
    try {
      if (!metadata) throw Error("missing-color-metadata");
      return strictMediaColorInterpretation(metadata);
    } catch {
      throw Error("线性白平衡的 HDR 色彩标记不完整或彼此矛盾；不能猜测 BT.2100 Input Transform");
    }
  }
  if (transfer && transfer !== "bt709") throw Error("线性白平衡尚未验证此 Transfer；请保留原调整，不能当作 Rec.709 应用");
  if (selected !== "auto" && selected !== "rec709") throw Error("线性白平衡的 Input Transform 不支持或与来源标记矛盾");
  if ((metadata?.primaries && metadata.primaries !== "bt709")
    || (metadata?.matrix && !["bt709", "gbr", "rgb"].includes(metadata.matrix))
    || (metadata?.range && !["full", "limited", "pc", "tv"].includes(metadata.range))) {
    throw Error("线性白平衡尚未验证此原色／矩阵／范围组合");
  }
  if (selected === "auto" && transfer !== "bt709") throw Error("线性白平衡缺少可验证的 Rec.709 Input Transform");
  return "rec709";
}

/** A zero-start reference request must not authorise the unversioned PQ gain
 * route. Identification and zero-gain source decoding remain available.
 */
export function assertReferenceWhiteBalanceInput(asset: MediaAsset): "rec709" | "hlg" {
  const input = linearWhiteBalanceInput(asset);
  if (input === "pq") throw Error(PQ_WHITE_BALANCE_UNAVAILABLE);
  return input;
}

/** Bind discovered render metadata without hiding a conflicting project override. */
export function whiteBalanceAssetWithMetadata(asset: MediaAsset, discovered: Omit<MediaColorMetadata, "interpretation">): MediaAsset {
  for (const key of ["primaries", "transfer", "matrix", "range"] as const) {
    const authored = asset.color?.[key], actual = discovered[key];
    const normalizedRange = (value: string) => value === "tv" ? "limited" : value === "pc" ? "full" : value;
    if (authored && actual && (key === "range" ? normalizedRange(authored) !== normalizedRange(actual) : authored !== actual)) {
      throw Error(`线性白平衡的来源 ${key} 已变更或与项目解读不一致`);
    }
  }
  const color: MediaColorMetadata = { interpretation: asset.color?.interpretation ?? "auto", ...discovered, ...asset.color };
  const result = { ...asset, color };
  linearWhiteBalanceInput(result);
  return result;
}

function straightFloatAlphaFilters(asset: MediaAsset): string[] {
  if (asset.alphaMode === "premultiplied") return ["unpremultiply=inplace=1"];
  // lut=a=255 is an integer filter and would silently quantize a FLOAT stream.
  if (asset.alphaMode === "opaque") return ["geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a=1:i=nearest"];
  return [];
}

/** Source-derived normalized FLOAT RGBA, before exposure, tone map, look or text.
 * PQ is display-linear at the existing npl=100 convention, not reconstructed
 * scene radiometry. HLG uses exact luminance-coupled BT.2100 OOTF at the
 * 1000-nit reference display, in 100-nit units; not reconstructed scene light.
 * No crop, resize, quantization, creative adjustment or alpha multiplication.
 */
export function sourceLinearWhiteBalancePlan(asset: MediaAsset, color: LinearWhiteBalanceColor) {
  const input = linearWhiteBalanceInput(asset);
  // The legacy zero-PQ and corrected paths use different tone/gamut order.
  // Any nonzero gain (including tiny values) is unsafe until that contract is
  // versioned. Never reset authored controls or reroute the zero-PQ output.
  if (hasLinearWhiteBalance(color) && input === "pq") throw Error(PQ_WHITE_BALANCE_UNAVAILABLE);
  const decode = input === "rec709" ? rec709OetfDecodeFilters()
    : [input === "hlg" ? HLG_DISPLAY_LINEAR_FILTER : "zscale=t=linear:npl=100", "zscale=p=bt709"];
  return {
    basis: "linear-rec709" as const,
    inputConvention: (input === "rec709" ? "rec709-oetf" : input === "hlg" ? "hlg-linear" : "pq-display-linear") as LinearWhiteBalanceInputConvention,
    filters: ["format=gbrapf32le", ...straightFloatAlphaFilters(asset), ...decode, ...linearWhiteBalanceFilters(color),
      "setparams=range=full:color_primaries=bt709:color_trc=linear:colorspace=gbr"],
  };
}
