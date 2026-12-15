import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, type TimelineClip } from "../domain/types";
import MaskStudio from "./MaskStudio";
import { initialAutoRotoRuntimeStatus, type AutoRotoRuntimeStatus } from "./autoRotoRuntimeStatus";
import { createClipMask } from "../domain/masks";

const clip: TimelineClip = {
  id: "clip",
  assetId: "asset",
  trackId: "video-main",
  timelineStart: 0,
  sourceStart: 0,
  duration: 3,
  volume: 1,
  transform: { ...DEFAULT_TRANSFORM },
  color: { ...DEFAULT_COLOR },
  keyframes: [],
};

function renderStudio(autoRotoRuntimeStatus: AutoRotoRuntimeStatus, options: { clip?: TimelineClip; playhead?: number; projectFps?: number } = {}): string {
  const noop = vi.fn();
  return renderToStaticMarkup(<MaskStudio
    playhead={options.playhead ?? 0}
    projectFps={options.projectFps ?? 30}
    clip={options.clip ?? clip}
    motionTracks={[]}
    trackingBusy={false}
    trackingSelectionActive={false}
    onAdd={noop}
    onUpdate={noop}
    onDelete={noop}
    onBindTrack={noop}
    onKeyframe={noop}
    onFreeze={noop}
    onAutoRoto={noop}
    onQuickAutoRoto={noop}
    onChromaKeyChange={noop}
    autoRotoBusy={false}
    autoRotoRuntimeStatus={autoRotoRuntimeStatus}
    onBeginMotionTrack={noop}
  />);
}

describe("MaskStudio Auto Roto runtime truth surface", () => {
  it.each([
    [30, .099, 0], [30, .1, 1], [60, .05, 0], [30_000 / 1_001, 3 * 1_001 / 30_000, 1],
  ])("brush uses the same project-to-matte floor clock at fps=%s time=%s", (projectFps, localTime, expectedFrame) => {
    const mask = createClipMask("clock-mask", "subject");
    mask.matteSequence = {
      schema: "editkin.auto-roto-matte/v1", engine: "editkin-native-color-temporal-roto/v1",
      width: 16, height: 16, analysisFps: 12, frameCount: 8,
      sequenceUri: "C:/fixture/matte.alpha8", manifestUri: "C:/fixture/matte.json",
      framePreviewUris: Array.from({ length: 8 }, (_, index) => `asset://frame-${index}`),
      meanBoundaryChatter: 0, frozen: true, qualityState: "diagnostic",
    };
    const html = renderStudio(initialAutoRotoRuntimeStatus(vi.fn()), {
      projectFps, playhead: 10 + localTime, clip: { ...clip, timelineStart: 10, masks: [mask] },
    });
    expect(html).toContain(`src="asset://frame-${expectedFrame}"`);
    expect(html).toContain(`人工笔刷修正 · 第 ${expectedFrame + 1} 格`);
  });

  it("does not turn an exposed call entry into a built-in or activated claim", () => {
    const html = renderStudio(initialAutoRotoRuntimeStatus(vi.fn()));
    expect(html).toContain("data-runtime-state=\"candidate_diagnostic\"");
    expect(html).toContain("待运行验证");
    expect(html).toContain("候选档、测试报告或旧项目都不算当前已启用");
    expect(html).toContain("成功取得 hash receipt 后才标示已运行");
    expect(html.match(/<button[^>]*data-testid=\"quick-auto-roto\"[^>]*>/)?.[0]).not.toContain("disabled");
    expect(html).not.toMatch(/已内置|当前 Runtime 已验证|自研原生时序分割与光学 Alpha 引擎在本地产生/);
    expect(html).not.toMatch(/选择模型包|安装模型|重新安装|视频记忆模型/);
  });

  it("disables one-click Auto Roto when the runtime entry is absent", () => {
    const html = renderStudio(initialAutoRotoRuntimeStatus(undefined));
    expect(html).toContain("data-runtime-state=\"unavailable\"");
    expect(html).toContain("当前不可用");
    expect(html).toMatch(/data-testid=\"quick-auto-roto\"[^>]*disabled/);
    expect(html).toContain("不会假装已完成逐像素抠像");
    expect(html).not.toContain("已内置");
  });

  it("keeps the diagnostic quality boundary visible after runtime activation", () => {
    const active: AutoRotoRuntimeStatus = {
      state: "activated_current",
      canInvoke: true,
      badge: "当前 Runtime 已验证",
      title: "Auto Roto 已在本次工作阶段运行",
      detail: "已收到 1 格、hash 绑定的本地运行 receipt。质量仍是 diagnostic，必须人工检查；这不代表质量已通过。",
      receipt: {
        engine: "editkin-native-color-temporal-roto/v1",
        routeReceiptSha256: "a".repeat(64),
        sequenceSha256: "b".repeat(64),
        sequenceBytes: 256,
        frameCount: 1,
        qualityState: "diagnostic",
      },
    };
    const html = renderStudio(active);
    expect(html).toContain("data-runtime-state=\"activated_current\"");
    expect(html).toContain("当前 Runtime 已验证");
    expect(html).toContain("质量仍是 diagnostic");
    expect(html).toContain("这不代表质量已通过");
    expect(html).not.toContain("已内置");
  });
});
