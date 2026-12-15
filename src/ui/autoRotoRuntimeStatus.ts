import {
  PRODUCT_AUTO_ROTO_ENGINE,
  PRODUCT_AUTO_ROTO_MAX_ALPHA_BYTES,
  PRODUCT_AUTO_ROTO_MAX_FRAMES,
  productAutoRotoRouteReceiptShapeSchema,
} from "../domain/autoRotoProductReceipt";

export type AutoRotoRuntimeState = "activated_current" | "candidate_diagnostic" | "unavailable";

export interface AutoRotoRuntimeStatus {
  state: AutoRotoRuntimeState;
  canInvoke: boolean;
  badge: string;
  title: string;
  detail: string;
  receipt?: {
    engine: typeof PRODUCT_AUTO_ROTO_ENGINE;
    routeReceiptSha256: string;
    sequenceSha256: string;
    sequenceBytes: number;
    frameCount: number;
    qualityState: "diagnostic";
  };
}

const SHA256 = /^[a-f0-9]{64}$/;

export function initialAutoRotoRuntimeStatus(analyze: unknown): AutoRotoRuntimeStatus {
  if (typeof analyze !== "function") {
    return {
      state: "unavailable",
      canInvoke: false,
      badge: "当前不可用",
      title: "Auto Roto Runtime 未连上",
      detail: "这个运行环境没有 Auto Roto 调用入口。请使用含相符原生 Runtime 的 剪辑助手工具 桌面版。",
    };
  }
  return {
    state: "candidate_diagnostic",
    canInvoke: true,
    badge: "待运行验证",
    title: "Auto Roto 调用入口已侦测",
    detail: "尚未收到当前 Runtime 的 hash receipt；候选档、测试报告或旧项目都不算当前已启用。第一次成功分析后才会更新状态。",
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/**
 * Promotes the UI to `activated_current` only from a receipt returned by the
 * runtime used for the current analysis. Build candidates and persisted UI
 * flags cannot call this path without the bounded artifact receipt.
 */
export function autoRotoRuntimeStatusFromReceipt(value: unknown): AutoRotoRuntimeStatus {
  const result = record(value);
  const route = productAutoRotoRouteReceiptShapeSchema.safeParse(result?.routeReceipt);
  const routing = record(result?.regionMemoryRouting);
  const refinement = record(result?.alphaRefinement);
  const frames = Array.isArray(result?.frames) ? result.frames : [];
  const width = result?.width;
  const height = result?.height;
  const sequenceBytes = result?.sequenceBytes;
  const sequenceSha256 = result?.sequenceSha256;
  const manifestPath = result?.manifestPath;
  const validFrames = frames.length >= 1 && frames.length <= PRODUCT_AUTO_ROTO_MAX_FRAMES
    && frames.every((item, index) => {
      const frame = record(item);
      return frame?.frame === index
        && typeof frame.alphaPath === "string" && frame.alphaPath.length > 0
        && typeof frame.previewSha256 === "string" && SHA256.test(frame.previewSha256)
        && typeof frame.alphaFrameSha256 === "string" && SHA256.test(frame.alphaFrameSha256);
    });
  const validDimensions = Number.isInteger(width) && Number.isInteger(height)
    && Number(width) >= 16 && Number(height) >= 16
    && Number(width) <= 32_768 && Number(height) <= 32_768;
  const expectedSequenceBytes = validDimensions ? Number(width) * Number(height) * frames.length : 0;
  const valid = result?.schema === "editkin.auto-roto-matte/v1"
    && result.engine === PRODUCT_AUTO_ROTO_ENGINE
    && result.frozen === true
    && result.qualityState === "diagnostic"
    && route.success
    && route.data.quality.state === "diagnostic"
    && route.data.quality.claim === "unmeasured"
    && route.data.quality.humanReviewRequired === true
    && validFrames
    && validDimensions
    && Number.isSafeInteger(sequenceBytes)
    && sequenceBytes === expectedSequenceBytes
    && Number(sequenceBytes) > 0
    && Number(sequenceBytes) <= PRODUCT_AUTO_ROTO_MAX_ALPHA_BYTES
    && typeof sequenceSha256 === "string" && SHA256.test(sequenceSha256)
    && typeof manifestPath === "string" && manifestPath.length > 0
    && routing?.schema === "editkin.region-memory-routing/v1"
    && routing.requested === "fixed_baseline"
    && routing.executed === "fixed_baseline"
    && routing.candidateAttempted === false
    && routing.deterministicFallback === false
    && refinement?.schema === "editkin.optical-alpha-refinement-aggregate/v1"
    && refinement.engine === "editkin-self-authored-optical-alpha-refiner/v1"
    && refinement.appliedFrames === frames.length;

  if (!valid || !route.success || typeof sequenceSha256 !== "string" || typeof sequenceBytes !== "number") {
    throw new Error("Auto Roto Runtime 回传的 activation receipt 不完整；界面拒绝标示为当前已运行。");
  }

  return {
    state: "activated_current",
    canInvoke: true,
    badge: "当前 Runtime 已验证",
    title: "Auto Roto 已在本次工作阶段运行",
    detail: `已收到 ${frames.length} 格、hash 绑定的本地运行 receipt。质量仍是 diagnostic，必须人工检查；这不代表质量已通过。`,
    receipt: {
      engine: PRODUCT_AUTO_ROTO_ENGINE,
      routeReceiptSha256: route.data.receiptSha256,
      sequenceSha256,
      sequenceBytes,
      frameCount: frames.length,
      qualityState: "diagnostic",
    },
  };
}
