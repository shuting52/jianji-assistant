import type { Dispatch, SetStateAction } from "react";
import { downloadEditGraph } from "./exportGraph";
import type { HaoDesktopApi } from "../desktop/types";
import type { EditProject } from "../domain/types";
import type { ProjectSession } from "./projectSession";
import type { RenderArtifactIdentity } from "../render/renderArtifactIdentity";

export function createAppRenderActions(input: {
  api?: HaoDesktopApi;
  project: EditProject;
  setStatus: Dispatch<SetStateAction<string>>;
  session?: ProjectSession;
  onArtifactReady?: (project: EditProject, artifact: RenderArtifactIdentity) => Promise<boolean>;
}) {
  const exportGraph = () => {
    downloadEditGraph(input.project);
    input.setStatus("已导出 Editkin EditGraph。");
  };
  const renderVideo = async () => {
    if (!input.api) return exportGraph();
    const task = input.session?.beginTask(input.project);
    if (task && !task.isCurrent()) return;
    try {
      input.setStatus("正在以 Rust 调度并通过 GPU／FFmpeg 输出视频…");
      const result = await input.api.renderProject(input.project);
      if (task && !task.isCurrent()) {
        if (task.isSessionCurrent()) input.setStatus("前一版视频已输出；当前项目已修改，该输出不会应用到新版美感审查。");
        return;
      }
      if (result.canceled) return input.setStatus("已取消输出。");
      const bound = result.artifactIdentity && input.onArtifactReady
        ? await input.onArtifactReady(input.project, result.artifactIdentity) : false;
      if (task && !task.isCurrent()) return;
      input.setStatus(`视频输出完成：${result.outputPath} · ${result.encoder} · ${bound ? "已绑定本次输出，请到导演台做美感审查" : "尚未绑定美感审查"} · 尚未取得人工质量认证`);
    } catch (error) {
      if (task && !task.isCurrent()) return;
      input.setStatus(error instanceof Error ? error.message : "视频输出失败");
    }
  };
  const renderOpenExrSequence = async () => {
    if (!input.api?.renderOpenExrSequence) return input.setStatus("当前运行环境没有 OpenEXR 串行输出内核。");
    try {
      input.setStatus("正在以单一 GPU 工作阶段输出场景线性 OpenEXR 影格串行…");
      const result = await input.api.renderOpenExrSequence(input.project);
      if (result.canceled) return input.setStatus("已取消 OpenEXR 串行输出。");
      input.setStatus(`OpenEXR 串行完成：${result.outputDirectory} · ${result.receipt?.frameCount ?? 0} 格 · RGBA32F`);
    } catch (error) {
      input.setStatus(error instanceof Error ? error.message : "OpenEXR 串行输出失败");
    }
  };
  const renderAlphaMaster = async () => {
    if (!input.api?.renderAlphaMaster) return input.setStatus("当前运行环境没有 ProRes 4444 Alpha 输出内核。");
    try {
      input.setStatus("正在检查 FFmpeg ProRes 4444／高比特 Alpha 能力并输出透明背景主档…");
      const result = await input.api.renderAlphaMaster(input.project);
      if (result.canceled) return input.setStatus("已取消 ProRes 4444 Alpha 输出。");
      const receipt = result.alphaDelivery;
      if (!receipt || receipt.status !== "GREEN") throw new Error("ProRes 4444 Alpha 输出缺少正式 delivery receipt。");
      input.setStatus(`Alpha 主档完成：${result.outputPath} · ${receipt.probedOutputPixelFormat} · 至少 ${receipt.effectiveMinimumAlphaBits}-bit Alpha`);
    } catch (error) {
      input.setStatus(error instanceof Error ? error.message : "ProRes 4444 Alpha 输出失败");
    }
  };
  return { exportGraph, renderVideo, renderOpenExrSequence, renderAlphaMaster };
}
