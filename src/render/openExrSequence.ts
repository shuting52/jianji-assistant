import { projectDuration, validateProject } from "../domain/editGraph";
import type { EditProject } from "../domain/types";
import { buildEngineRenderGraph, type EngineRenderGraph } from "./engineGraph";
import { nativeMediaPath } from "./gpuCompositor";

export interface OpenExrSequenceRenderRequest {
  projectName: string;
  graph: EngineRenderGraph;
  assetBindings: Record<string, string>;
  startFrame: 0;
  frameCount: number;
}

export function buildOpenExrSequenceRenderRequest(input: EditProject): OpenExrSequenceRenderRequest {
  const project = validateProject(structuredClone(input));
  // OpenEXR is a scene-linear interchange boundary. Project display management must not leak
  // into per-clip color nodes; the measured display transform is appended explicitly by the
  // SDR/HDR delivery builder only after the complete float composite.
  if (project.colorManagement) project.colorManagement.mode = "rec709";
  const graph = buildEngineRenderGraph(project);
  if (graph.workingFormat !== "rgba32_float") {
    throw new Error("OpenEXR 串行输出需要至少一个 scene-linear Rec.709 EXR 素材。");
  }
  const unsupported = graph.nodes.find((node) => ["caption", "motion_graphic", "effect"].includes(node.kind));
  if (unsupported) {
    throw new Error(`OpenEXR 场景线性输出尚未校准 ${unsupported.kind} 节点；已安全阻挡，避免字卡或效果亮度错误。`);
  }
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const assetBindings: Record<string, string> = {};
  for (const node of graph.nodes.filter((candidate) => candidate.kind === "source" && candidate.mediaKind !== "generator")) {
    const assetId = String(node.assetId ?? "");
    const asset = assets.get(assetId);
    const path = asset ? nativeMediaPath(asset.uri) : undefined;
    if (!asset || asset.kind !== "image" || asset.color?.interpretation !== "linear_rec709" || !path
      || !/\.(?:exr|ekf32|json)$/i.test(path)) {
      throw new Error(`OpenEXR 串行只接受已解读的本地 scene-linear 图像来源：${asset?.name ?? assetId}`);
    }
    assetBindings[assetId] = path;
  }
  if (!Object.keys(assetBindings).length) throw new Error("OpenEXR 串行没有可输出的场景线性图层。");
  const duration = projectDuration(project);
  const frameCount = Math.round(duration * project.fps);
  if (!Number.isSafeInteger(frameCount) || frameCount < 1 || frameCount > 1_000_000
    || Math.abs(frameCount / project.fps - duration) > 0.5 / project.fps) {
    throw new Error("OpenEXR 串行片长必须精确对齐 1..=1,000,000 格。请先把片段边界吸附到影格。");
  }
  return { projectName: project.name, graph: { ...graph, audio: undefined }, assetBindings, startFrame: 0, frameCount };
}
