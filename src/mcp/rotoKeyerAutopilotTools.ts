import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { resolve } from "node:path";
import { creativeAssetIdFromUri, resolveCreativeLibraryAsset } from "../application/creativeLibrary";
import {
  buildRotoKeyerDecision,
  defaultRotoKeyerRuntimePaths,
  inspectRotoKeyerCapabilities,
  inspectRotoKeyerMaterialEvidence,
  prepareAutopilotAutoRoto,
  recordRotoKeyerEvidence,
  rotoKeyerEvidenceInputSchema,
  verifyRotoKeyerEvidence,
  verifyRotoKeyerSourceFile,
} from "../application/rotoKeyerAutopilot";
import { autopilotPlanSourceFromIdentity, readLiveAutopilotIdentity } from "../application/autopilotInvocationIdentity";
import type { ChromaKeySettings } from "../domain/types";
import { editorCommandSchema } from "../domain/schema";
import { findAsset } from "../domain/editGraph";
import { creativePackRoot, errorResult, personalMusicRoot, personalVisualRoot, textResult } from "./toolRuntime";
import { readProject, resolveWorkspaceMediaPath } from "./storage";

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

async function resolveAssetSource(uri: string): Promise<string> {
  const creativeId = creativeAssetIdFromUri(uri);
  if (creativeId) return (await resolveCreativeLibraryAsset(creativePackRoot(), creativeId, personalMusicRoot(), personalVisualRoot())).absolutePath;
  return resolveWorkspaceMediaPath(uri);
}

function runtime() {
  const paths = defaultRotoKeyerRuntimePaths();
  return {
    ...paths,
    ffmpegPath: process.env.HAO_FFMPEG_PATH ?? resolve(process.cwd(), "vendor/ffmpeg/win32-x64/ffmpeg.exe"),
    nativeCorePath: process.env.HAO_NATIVE_CORE_PATH ?? resolve(process.cwd(), "native/bin/win32-x64/hao-core.exe"),
  };
}

export const ROTO_KEYER_AUTOPILOT_TOOL_IDS = [
  "inspect_roto_keyer_capabilities",
  "record_roto_keyer_evidence",
  "build_autopilot_roto_keyer_decision",
  "prepare_autopilot_auto_roto",
] as const;

export function registerRotoKeyerAutopilotTools(server: McpServer): void {
  server.registerTool("inspect_roto_keyer_capabilities", {
    description: "在不修改项目的情况下，核对当前 clip／asset／material／semantic receipt，并回传 closed-world Roto／Keyer 能力快照。产品路径只列 no-op、手动遮罩、自研 native Auto Roto、自研绿／蓝幕 Keyer；外部与 research-only 引擎只列为禁止。",
    inputSchema: z.object({
      projectPath: z.string(),
      materialId: sha256Schema,
      semanticReceiptSha256: sha256Schema,
    }),
  }, async ({ projectPath, materialId, semanticReceiptSha256 }) => {
    try {
      const project = await readProject(projectPath);
      const [capability, material] = await Promise.all([
        inspectRotoKeyerCapabilities(runtime()),
        inspectRotoKeyerMaterialEvidence(project, runtime().cacheRoot, materialId, semanticReceiptSha256),
      ]);
      const sourceAsset = findAsset(project, material.packet.source.assetId);
      await verifyRotoKeyerSourceFile(await resolveAssetSource(sourceAsset.uri), material.packet.source.sourceSha256);
      return textResult({
        status: "GREEN",
        capability,
        material: {
          schema: material.packet.schema,
          materialId: material.packet.materialId,
          source: material.packet.source,
          keyframes: material.packet.keyframes.map(({ fileName: _fileName, ...frame }) => frame),
          semanticReceiptSha256,
          clipState: material.clipState,
        },
        next: "先 view_material_keyframes，再 record_roto_keyer_evidence；含糊／无色幕不可自动 Key。",
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("record_roto_keyer_evidence", {
    description: "把当前 Codex／Claude 已看过的 hash-bound keyframes、幕色／主体／边缘观察保存成不可变 evidence receipt。色幕含糊、低信心或无幕判定都会保留 uncertainty，不能被后续 plan 偷换成自动 Key。",
    inputSchema: z.object({ projectPath: z.string(), evidence: rotoKeyerEvidenceInputSchema }),
  }, async ({ projectPath, evidence }) => {
    try {
      const project = await readProject(projectPath);
      const receipt = await recordRotoKeyerEvidence(runtime().cacheRoot, evidence);
      const clip = project.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === receipt.clipId);
      const asset = project.assets.find((candidate) => candidate.id === receipt.assetId);
      if (!clip || !asset || clip.assetId !== asset.id || (asset.derivatives?.sourceSha256 && asset.derivatives.sourceSha256 !== receipt.sourceSha256)) {
        throw new Error("Roto／Keyer evidence 不是当前项目 revision 的素材");
      }
      await verifyRotoKeyerSourceFile(await resolveAssetSource(asset.uri), receipt.sourceSha256);
      return textResult({ status: "GREEN", receipt });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("build_autopilot_roto_keyer_decision", {
    description: "为 no-op、手动遮罩或自研 green／blue screen keyer 创建 exact-command、capability、evidence、Token budget 与 pending human-review 绑定。这个工具只产生 v4 plan fragment，不修改项目；Screen Keyer 在无幕、幕色不一致或 evidence 含糊时 fail closed。",
    inputSchema: z.object({
      projectPath: z.string(),
      materialId: sha256Schema,
      evidenceReceiptSha256: sha256Schema,
      route: z.enum(["no_op", "manual_mask", "self_authored_screen_keyer"]),
      decisionContextTokens: z.number().int().min(1).max(400),
      screen: z.enum(["green", "blue"]).optional(),
      settings: z.unknown().optional(),
      manualCommand: editorCommandSchema.optional(),
    }),
  }, async ({ projectPath, materialId, evidenceReceiptSha256, route, decisionContextTokens, screen, settings, manualCommand }) => {
    try {
      const [project, evidence, capability, invocation] = await Promise.all([
        readProject(projectPath),
        verifyRotoKeyerEvidence(runtime().cacheRoot, materialId, evidenceReceiptSha256),
        inspectRotoKeyerCapabilities(runtime()),
        readLiveAutopilotIdentity(),
      ]);
      const sourceAsset = findAsset(project, evidence.assetId);
      await verifyRotoKeyerSourceFile(await resolveAssetSource(sourceAsset.uri), evidence.sourceSha256);
      const built = await buildRotoKeyerDecision(project, evidence, capability, {
        route,
        decisionContextTokens,
        ...(screen ? { screen } : {}),
        ...(settings ? { settings: settings as ChromaKeySettings } : {}),
        ...(manualCommand ? { command: editorCommandSchema.parse(manualCommand) } : {}),
      });
      if (built.command) editorCommandSchema.parse(built.command);
      return textResult({
        status: "PLAN_FRAGMENT_READY",
        requiredPlanSource: autopilotPlanSourceFromIdentity(invocation),
        rotoKeyer: { schema: "hao.video-autopilot.roto-keyer-plan/v1", decisions: [built.decision] },
        commands: built.command ? [built.command] : [],
        warning: "尚未修改项目；把 fragment 合并进同一 v4 plan，维持 quality.state=review_required，再 audit_autopilot_plan。",
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("prepare_autopilot_auto_roto", {
    description: "以事先绑定的 duration／frame／matte-byte 预算，运行唯一允许的自研 native Auto Roto product route，冻结逐格 matte 与自研 optical-alpha receipt，再回传 exact editable add/update mask command 与 v4 decision。外部、ONNX、SAM、research/debug route 不接受也不会 fallback。这个工具只写内容寻址 cache，不修改项目。",
    inputSchema: z.object({
      projectPath: z.string(),
      materialId: sha256Schema,
      evidenceReceiptSha256: sha256Schema,
      maskId: z.string().trim().min(1).max(128),
      initialTime: z.number().nonnegative(),
      initialRect: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
      decisionContextTokens: z.number().int().min(1).max(400),
      computeBudget: z.object({
        maxSourceDurationSeconds: z.number().positive().max(14_400),
        maxAnalyzedFrames: z.number().int().positive().max(172_800),
        maxMatteBytes: z.number().int().positive().max(8 * 1024 * 1024 * 1024),
      }),
      refine: z.object({
        temporalStability: z.number().min(0).max(.9).optional(),
        feather: z.number().min(0).max(.25).optional(),
        edgeShift: z.number().min(-.25).max(.25).optional(),
        contrast: z.number().min(0).max(4).optional(),
      }).optional(),
    }),
  }, async ({ projectPath, materialId, evidenceReceiptSha256, ...input }) => {
    try {
      const paths = runtime();
      const [project, evidence, capability, invocation] = await Promise.all([
        readProject(projectPath),
        verifyRotoKeyerEvidence(paths.cacheRoot, materialId, evidenceReceiptSha256),
        inspectRotoKeyerCapabilities(paths),
        readLiveAutopilotIdentity(),
      ]);
      const asset = findAsset(project, evidence.assetId);
      const sourcePath = await resolveAssetSource(asset.uri);
      const prepared = await prepareAutopilotAutoRoto(project, sourcePath, evidence, capability, input, paths);
      return textResult({
        status: "PLAN_FRAGMENT_READY",
        requiredPlanSource: autopilotPlanSourceFromIdentity(invocation),
        rotoKeyer: { schema: "hao.video-autopilot.roto-keyer-plan/v1", decisions: [prepared.decision] },
        commands: [prepared.command],
        preparationReceiptSha256: prepared.preparationReceiptSha256,
        warning: "尚未修改项目；合并进同一 v4 plan 后仍须 audit→atomic apply→人工检查 Preview／formal render／reopen。",
      });
    } catch (error) { return errorResult(error); }
  });
}
