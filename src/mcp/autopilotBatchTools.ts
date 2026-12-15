import { basename, dirname, join, relative, resolve } from "node:path";
import { readdir, realpath, stat } from "node:fs/promises";
import { readBoundedFile } from "../shared/boundedFile";
import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { canonicalJson } from "../shared/canonicalJson";
import { autopilotPlanSha256, parseAutopilotPlan } from "../application/autopilotPlan";
import { createAutopilotProjectAuditIdentity } from "../application/autopilotInvocationIdentity";
import { autopilotBatchManifestSchema, executeAutopilotBatch, readAutopilotBatchState, summarizeAutopilotBatch,
  type AutopilotBatchManifest, type AutopilotBatchItem, type AutopilotBatchRuntime } from "../application/autopilotBatchExecution";
import { AutopilotBatchJobManager } from "../application/autopilotBatchJobs";
import { batchFileSha256 } from "../application/editorialBatchResume";
import { projectDuration } from "../domain/editGraph";
import { inspectMedia } from "../application/inspectMedia";
import { runAnalysisProcess } from "../application/analysisProcess";
import { auditAutopilotPlan, applyAutopilotPlan } from "./autopilotTools";
import { renderAutopilotProject } from "./renderTools";
import { errorResult, textResult } from "./toolRuntime";
import { readProject, resolveProjectPath, resolveRenderPath, resolveWorkspaceMediaPath, workspaceRoot } from "./storage";

const batchJobs = new AutopilotBatchJobManager();

async function boundedJson(path: string, limit = 4 * 1024 * 1024) {
  return JSON.parse((await readBoundedFile(path, limit, { followSymlinks: true, messages: { tooLarge: "批量或计划超出有界文档大小" } })).toString("utf8"));
}
function payload(result: { content: Array<{ type: string; text?: string }> }) {
  return JSON.parse(result.content.find(item => item.type === "text")?.text ?? "{}");
}
async function canonicalPath(path: string): Promise<string> {
  try { return await realpath(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const parent = dirname(path);
    if (parent === path) throw error;
    return join(await canonicalPath(parent), basename(path));
  }
}
async function verifyDistinctPaths(manifest: AutopilotBatchManifest, batchPath: string, statePath: string) {
  const seen = new Set<string>();
  const paths = [batchPath, statePath, ...manifest.items.flatMap(item => [item.projectPath, item.planPath, item.outputPath])];
  const inodes = new Set<string>();
  for (const path of paths) {
    await resolveWorkspaceMediaPath(path);
    const actual = await canonicalPath(path);
    const key = process.platform === "win32" ? actual.toLowerCase() : actual;
    if (seen.has(key)) throw new Error("批量项目不能共用 project／plan／output，含 junction、大小写别名");
    seen.add(key);
    try {
      const info = await stat(path, { bigint: true });
      const identity = `${info.dev}:${info.ino}`;
      if (info.ino !== 0n && inodes.has(identity)) throw new Error("批量路径不可通过 hard link 共用同一文档");
      if (info.ino !== 0n) inodes.add(identity);
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
}
async function loadBatch(batchPath: string) {
  const path = await resolveWorkspaceMediaPath(batchPath);
  if (!path.endsWith(".json")) throw new Error("批量清单须为 JSON");
  const manifest = autopilotBatchManifestSchema.parse(await boundedJson(path));
  for (const item of manifest.items) {
    item.projectPath = await resolveProjectPath(item.projectPath);
    item.planPath = await resolveWorkspaceMediaPath(item.planPath);
    item.outputPath = await resolveRenderPath(item.outputPath);
  }
  const statePath = await resolveWorkspaceMediaPath(`${path}.state.json`);
  await verifyDistinctPaths(manifest, path, statePath);
  return { path, manifest, statePath };
}
async function readCommittedReceipt(item: AutopilotBatchItem, planSha256: string) {
  const project = await readProject(item.projectPath);
  const expected = createAutopilotProjectAuditIdentity(item.projectPath, project);
  const directory = await resolveWorkspaceMediaPath(join(dirname(item.projectPath), ".editkin-receipts"));
  let names: string[];
  try { names = await readdir(directory); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error; }
  const prefix = `${basename(item.projectPath).replace(/\.(?:editkin|haoedit)\.json$/i, "")}.`;
  for (const name of names.filter(name => name.startsWith(prefix) && name.endsWith(".committed.json")).sort().reverse().slice(0, 512)) {
    const receipt = await boundedJson(await resolveWorkspaceMediaPath(join(directory, name)));
    if (receipt.schema !== "hao.video-autopilot.execution-receipt/v1" || receipt.state !== "committed" || receipt.planSha256 !== planSha256) continue;
    if (receipt.planSchema !== "hao.video-autopilot.edit-plan/v4" || !receipt.design ||
        canonicalJson(receipt.projectIdentityAfter ?? null) !== canonicalJson(expected)) {
      throw new Error("committed receipt 与当前项目不符；不推测应用结果");
    }
    return { ...receipt, receiptFile: name } as Record<string, unknown>;
  }
  return undefined;
}
function createRuntime(batch: Awaited<ReturnType<typeof loadBatch>>, preferGpu: boolean): AutopilotBatchRuntime {
  return {
    validatePaths: () => verifyDistinctPaths(batch.manifest, batch.path, batch.statePath),
    async readPlan(item) {
      const raw = await boundedJson(item.planPath);
      try {
        const plan = parseAutopilotPlan(raw);
        return { plan, sha256: autopilotPlanSha256(plan) };
      } catch {
        // Preserve the invalid item's identity; its audit fails without stopping other items.
        return { plan: raw, sha256: createHash("sha256").update(canonicalJson(raw)).digest("hex") };
      }
    },
    async audit(item, plan) { return payload(await auditAutopilotPlan(item.projectPath, plan)).auditReceipt; },
    async apply(item, plan, audit) { return payload(await applyAutopilotPlan(item.projectPath, plan, audit)).receipt; },
    reconcile: readCommittedReceipt,
    async render(item, candidate) { return payload(await renderAutopilotProject(item.projectPath, candidate, preferGpu)); },
    async verifyRender(item, candidate) {
      const project = await readProject(item.projectPath);
      const probe = await inspectMedia(candidate, process.env.HAO_FFPROBE_PATH);
      if (!probe.hasVideo || !probe.hasAudio || probe.width !== project.width || probe.height !== project.height
        || Math.abs(probe.duration - projectDuration(project)) > Math.max(0.15, 2 / project.fps)) {
        throw new Error("批量成片音画／尺寸／时长验证失败");
      }
      await runAnalysisProcess(process.env.HAO_FFMPEG_PATH ?? "ffmpeg", ["-v", "error", "-xerror", "-i", candidate, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"], {
        timeoutMs: 20 * 60_000, label: "批量成片完整解码", maximumStdout: 100_000, maximumStderr: 100_000,
      });
    },
  };
}
export function registerAutopilotBatchTools(server: McpServer) {
  server.registerTool("start_autopilot_batch_job", {
    description: "快速启动 current-v4 audit→apply→render→全片解码批量，回传此 MCP 行程的 jobId；用 get_autopilot_batch_job 轮询。工作中断或 MCP 重启后，以同一清单的持久 state 通过 get_autopilot_batch_status 查找，再重启续跑。人工审片仍需另行完成。",
    inputSchema: z.object({ batchPath: z.string(), itemId: z.string().optional(), through: z.enum(["apply", "render"]).default("render"), preferGpu: z.boolean().default(true) }),
  }, async ({ batchPath, itemId, through, preferGpu }) => {
    try {
      const batch = await loadBatch(batchPath);
      if (itemId && !batch.manifest.items.some(item => item.id === itemId)) throw new Error("未知批量项目");
      return textResult(batchJobs.start(batch.manifest, batch.statePath, createRuntime(batch, preferGpu), { itemId, through }));
    } catch (error) { return errorResult(error); }
  });
  server.registerTool("get_autopilot_batch_job", {
    description: "查找当前 MCP 行程内的异步批量工作；持久进度请另用 get_autopilot_batch_status。",
    inputSchema: z.object({ jobId: z.string().uuid() }),
  }, async ({ jobId }) => {
    try { return textResult(batchJobs.get(jobId)); }
    catch (error) { return errorResult(error); }
  });
  server.registerTool("cancel_autopilot_batch_job", {
    description: "要求异步批量在当前项目完成后、开始下一支视频前停止；不会中断或删除正在输出的文档。之后可用同一清单续跑。",
    inputSchema: z.object({ jobId: z.string().uuid() }),
  }, async ({ jobId }) => {
    try { return textResult(batchJobs.cancel(jobId)); }
    catch (error) { return errorResult(error); }
  });
  server.registerTool("run_autopilot_batch", {
    description: "运行完整 current-v4 批量的 audit→atomic apply→render→全片解码。AI 必须先逐支判读素材、取得 current designEvidence 并封存 v4 plan；本工具不代替 AI 判读。batchPath JSON schema=editkin.autopilot-batch/v1，含 batchId、expectedDeliverableCount、items[{id,projectPath,planPath,outputPath}]。各支保留独立时间轴与收据；失败不阻挡其他项目、相同清单可续跑、人工修改与既有输出不覆盖。through=apply 可先停在应用。永远不代签人审。",
    inputSchema: z.object({ batchPath: z.string(), itemId: z.string().optional(), through: z.enum(["apply", "render"]).default("render"), preferGpu: z.boolean().default(true) }),
  }, async ({ batchPath, itemId, through, preferGpu }) => {
    try {
      const batch = await loadBatch(batchPath);
      const result = await executeAutopilotBatch(batch.manifest, batch.statePath, createRuntime(batch, preferGpu), { itemId, through });
      return textResult({ ...result, statePath: relative(workspaceRoot(), result.statePath) });
    } catch (error) { return errorResult(error); }
  });
  server.registerTool("get_autopilot_batch_status", {
    description: "读取完整 v4 批量进度并重验已完成的项目／输出 SHA；不应用、不输出、不代签审片。",
    inputSchema: z.object({ batchPath: z.string() }),
  }, async ({ batchPath }) => {
    try {
      const batch = await loadBatch(batchPath);
      const state = await readAutopilotBatchState(batch.statePath, batch.manifest);
      if (!state) return textResult({ status: "READY", expected: batch.manifest.expectedDeliverableCount, completed: 0 });
      const runtime = createRuntime(batch, true);
      for (const [index, item] of batch.manifest.items.entries()) {
        const progress = state.items[index];
        try {
          if (!progress.planSha256 || !progress.beforeProjectSha256) throw new Error(progress.error ?? "输入未就绪");
          if ((await runtime.readPlan(item)).sha256 !== progress.planSha256) throw new Error("v4 计划已变更");
          const expectedProject = progress.appliedProjectSha256 ?? progress.beforeProjectSha256;
          if (await batchFileSha256(item.projectPath) !== expectedProject) throw new Error("项目已变更");
          if (progress.phase === "review_required" && await batchFileSha256(item.outputPath) !== progress.outputSha256) throw new Error("视频已变更");
        } catch (error) { progress.error = error instanceof Error ? error.message : String(error); }
      }
      return textResult(summarizeAutopilotBatch(state));
    } catch (error) { return errorResult(error); }
  });
}
