import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { resolve } from "node:path";
import { findAsset } from "../domain/editGraph";
import type { EditProject } from "../domain/types";
import { autoColorGoalSchema, referenceWhiteBalanceGoalSchema } from "../application/autoColorDecision";
import { proposeAutoColorExposure, proposeReferenceWhiteBalance } from "../application/autoColorEvidence";
import { creativeAssetIdFromUri, resolveCreativeLibraryAsset } from "../application/creativeLibrary";
import { creativePackRoot, personalMusicRoot, personalVisualRoot, textResult, errorResult } from "./toolRuntime";
import { readProject, resolveWorkspaceMediaPath } from "./storage";

export function autoColorRuntime(project: EditProject) {
  const modelRoot = process.env.EDITKIN_MODEL_ROOT ?? resolve(process.cwd(), ".editkin-models");
  return { ffmpegPath: process.env.HAO_FFMPEG_PATH ?? "ffmpeg", ffprobePath: process.env.HAO_FFPROBE_PATH,
    cacheRoot: process.env.EDITKIN_CACHE_ROOT ?? resolve(modelRoot, "../media-cache"),
    resolveSource: async (assetId: string) => {
      const asset = findAsset(project, assetId), id = creativeAssetIdFromUri(asset.uri);
      return id ? (await resolveCreativeLibraryAsset(creativePackRoot(), id, personalMusicRoot(), personalVisualRoot())).absolutePath : resolveWorkspaceMediaPath(asset.uri);
    } };
}
export function registerAutoColorTools(server: McpServer) {
  server.registerTool("propose_reference_white_balance", {
    description: "依调用者明确指定为中性的首尾影格ROI，从原始来源的FLOAT线性Rec709量测三信道白平衡增益，先于tone/look。maxGainStops为相对baseline的log2幅度；回传whiteBalanceRed/Green/Blue是绝对stops，不覆盖创意temperature/tint。ROI使用未裁切upright来源影格的0..1座标。此功能不会自行识别白点，也不认证肤色/美感。只有applicable=true可将command与autoColor[{mode:reference_white_balance,decisionSha256,commandIndex,clipId}]放入v4再audit/apply；不直接改项目。reference_unusable/target_unreachable会阻挡应用。",
    inputSchema: z.object({ projectPath: z.string(), materialId: z.string().regex(/^[a-f0-9]{64}$/),
      semanticReceiptSha256: z.string().regex(/^[a-f0-9]{64}$/), goal: referenceWhiteBalanceGoalSchema }),
  }, async ({ projectPath, ...request }) => {
    try { const project = await readProject(projectPath); return textResult(await proposeReferenceWhiteBalance(project, request, autoColorRuntime(project))); }
    catch (error) { return errorResult(error); }
  });
  server.registerTool("propose_auto_color_exposure", {
    description: "素材语意完成后，依明确创作亮度目标实测最多9组曝光候选，回传可编辑绝对曝光命令与不可变决策ID。不修改项目、不猜白平衡、不认证美感。将command与autoColor[{decisionSha256,commandIndex,clipId}]一起放入v4，仍须audit/apply及人审；target_unreachable不是成功调色。",
    inputSchema: z.object({ projectPath: z.string(), materialId: z.string().regex(/^[a-f0-9]{64}$/),
      semanticReceiptSha256: z.string().regex(/^[a-f0-9]{64}$/), goal: autoColorGoalSchema }),
  }, async ({ projectPath, ...request }) => {
    try { const project = await readProject(projectPath); return textResult(await proposeAutoColorExposure(project, request, autoColorRuntime(project))); }
    catch (error) { return errorResult(error); }
  });
}
