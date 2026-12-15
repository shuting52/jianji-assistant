import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import { resolveAestheticSystem } from "../application/editkinAesthetic";
import { findAsset, findClip, findTrack, projectDuration, summarizeProject } from "../domain/editGraph";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { analyzeSmartCut } from "../application/smartCut";
import { transcribeAutomaticCaptions } from "../application/automaticCaptions";
import { buildAutomaticCaptionCommand } from "../application/automaticCaptionCommands";
import { analyzeSceneCuts } from "../application/sceneDetection";
import { buildSceneSplitCommand } from "../application/sceneSplitCommands";
import { planSemanticAutoEdit } from "../application/semanticAutoEdit";
import { buildSemanticAutoEditCommand } from "../application/semanticAutoEditCommands";
import { inspectMedia } from "../application/inspectMedia";
import { creativeAssetIdFromUri, creativeAssetUri, listCreativeLibrary, resolveCreativeLibraryAsset } from "../application/creativeLibrary";
import { selectAutomaticMusicAsset } from "../creative/musicSelection";
import { EFFECT_PRESETS, LOOK_PRESETS, TEXT_STYLE_PRESETS, TRANSITION_PRESETS, captionStyleFromPreset, findEffectPreset, findLookPreset, findTransitionPreset } from "../creative/corePack";
import { DEFAULT_COLOR, DEFAULT_TRANSFORM } from "../domain/types";
import { editorCommandSchema } from "./schemas";
import { analyzeMotionTrack } from "../application/motionTracking";
import type { EditorCommand } from "../domain/commands";
import { createMotionGraphic } from "../motion/composition";
import { FLOATING_VIDEO_FRAME_PRESETS, floatingVideoFramePreset } from "../motion/floatingVideoFrame";
import { FLOATING_FRAME_SCENE_PRESETS, floatingFrameSceneCommands } from "../motion/floatingFrameScenes";
import { MOTION_CLIP_PRESETS, motionClipPresetCommands } from "../motion/motionClipPresets";
import { compactMotionGraphicPresets, findMotionGraphicPreset, motionGraphicPresets } from "../creative/motionGraphicPresets";
import { motionPresetVariantDescriptor } from "../application/motionPresetVariant";
import { compactCinematicLanguageIndex, resolveCinematicRecipe } from "../creative/cinematicLanguage";
import { SHORT_FORM_TEMPLATES } from "../application/shortFormTemplates";
import { LONG_FORM_TEMPLATES, LONG_FORM_WHITE_CAPTION_STYLE } from "../application/longFormTemplates";
import { editorialProfile } from "../application/editorialProfiles";
import { registerAutopilotTools } from "./autopilotTools";
import { EDITKIN_MCP_INSTRUCTIONS, registerMaterialIntelligenceTools } from "./materialIntelligenceTools";
import { registerPodcastTools } from "./podcastTools";
import { registerEditorialBatchTools } from "./editorialBatchTools";
import { registerAutopilotBatchTools } from "./autopilotBatchTools";
import { registerRenderTools } from "./renderTools";
import { registerPluginTools } from "./pluginTools";
import { registerRotoKeyerAutopilotTools } from "./rotoKeyerAutopilotTools";
import { registerMontageTools } from "./montageTools";
import { registerAutoColorTools } from "./autoColorTools";
import { registerRemoteOnboardingTools } from "./remoteOnboardingTools";
import { creativePackRoot, errorResult, personalMusicRoot, personalVisualRoot, textResult } from "./toolRuntime";
import {
  applyProjectCommands,
  createProjectFile,
  inspectProject,
  readProject,
  resolveWorkspaceMediaPath,
  workspaceRoot,
} from "./storage";

export const EDITKIN_REMOTE_ONLY_MCP_INSTRUCTIONS = [
  "Editkin Remote research plane. This server exposes exactly get_remote_setup_status, list_remote_provider_connectors, and prepare_remote_setup.",
  "Do not edit media or projects, do not deploy or log in to a tunnel provider, and never request, read, store, or echo secrets.",
  "List the closed connector registry before preparing proposal v2. prepare_remote_setup only creates a non-secret manifest- and plan-bound proposal; it never approves or executes provider actions. Stop for desktop review; no provider deployment, phone, or Mac verification may be claimed.",
].join(" ");

export function remoteOnlyMcpMode(environment: NodeJS.ProcessEnv = process.env): boolean {
  const mode = environment.EDITKIN_MCP_MODE;
  if (mode === undefined || mode === "") return false;
  if (mode === "remote-only") return true;
  throw new Error("EDITKIN_MCP_MODE is not a supported closed-world mode");
}

export function createServerForEnvironment(environment: NodeJS.ProcessEnv): McpServer {
  if (remoteOnlyMcpMode(environment)) {
    const server = new McpServer(
      { name: "editkin", version: "0.15.0" },
      { instructions: EDITKIN_REMOTE_ONLY_MCP_INSTRUCTIONS },
    );
    registerRemoteOnboardingTools(server, environment, { includeConfigure: false, includeVerify: false });
    return server;
  }
  // MCP is a standalone process, so it must initialize the same creative extensions
  // as the editor UI before any planner lists or applies a preset.
  motionGraphicPresets();
  const server = new McpServer(
    { name: "editkin", version: "0.15.0" },
    { instructions: EDITKIN_MCP_INSTRUCTIONS },
  );
  registerAutopilotTools(server);
  registerMaterialIntelligenceTools(server);
  registerPodcastTools(server);
  registerEditorialBatchTools(server);
  registerAutopilotBatchTools(server);
  registerRenderTools(server);
  registerPluginTools(server);
  registerRotoKeyerAutopilotTools(server);
  registerMontageTools(server);
  registerAutoColorTools(server);
  registerRemoteOnboardingTools(server);

  server.registerTool("list_creative_presets", {
    description: "列出 Editkin 可输出的调色、特效、转场、字幕、动态图文、2D 片段动态、2.5D 浮空视频框与镜头语言 presets。动态图文回低 Token 索引；motionPresetId 只展开单一 seed。",
    inputSchema: z.object({
      kind: z.enum(["all", "look", "effect", "transition", "text", "motion", "template", "cinematic"]).default("all"),
      motionPresetId: z.string().min(1).max(128).optional(),
    }),
  }, async ({ kind, motionPresetId }) => {
    const compact = (items: Array<{ id: string; name: string; renderer: string; renderers?: string[]; parameters?: unknown; routing?: unknown }>) => items.map(({ id, name, renderer, renderers, parameters, routing }) => ({ id, name, renderer, ...(renderers ? { renderers } : {}), ...(parameters ? { parameters } : {}), ...(routing ? { routing } : {}) }));
    if (motionPresetId && kind !== "all" && kind !== "motion") return errorResult(new Error("motionPresetId 只能搭配 all 或 motion"));
    let selectedMotionPreset: ReturnType<typeof findMotionGraphicPreset> | undefined;
    try {
      selectedMotionPreset = motionPresetId ? findMotionGraphicPreset(motionPresetId) : undefined;
    } catch (error) { return errorResult(error); }
    return textResult({ status: "GREEN", version: "0.15.0", presets: {
      looks: kind === "all" || kind === "look" ? compact(LOOK_PRESETS) : undefined,
      effects: kind === "all" || kind === "effect" ? compact(EFFECT_PRESETS) : undefined,
      transitions: kind === "all" || kind === "transition" ? compact(TRANSITION_PRESETS) : undefined,
      textStyles: kind === "all" || kind === "text" ? compact(TEXT_STYLE_PRESETS) : undefined,
      motionGraphics: !motionPresetId && (kind === "all" || kind === "motion") ? compactMotionGraphicPresets() : undefined,
        floatingVideoFrames: !motionPresetId && (kind === "all" || kind === "motion") ? FLOATING_VIDEO_FRAME_PRESETS.map(preset => ({
          id: preset.id, name: preset.name, capability: "editable_2.5d_perspective_video_frame", frame: floatingVideoFramePreset(preset.id),
          commandType: "set_clip_floating_frame", requires: ["rec709_video_clip", "no_scene25d", "no_mask_or_layout", ...(preset.id === "portrait_orbit" ? ["portrait_project"] : [])],
        })) : undefined,
        floatingFrameScenes: !motionPresetId && (kind === "all" || kind === "motion") ? FLOATING_FRAME_SCENE_PRESETS.map(preset => ({
          ...preset, capability: "editable_portrait_three_layer_video_scene", prepareTool: "prepare_floating_frame_scene",
          requires: ["portrait_project", "rec709_video_clip", "clean_clip_transform", "no_existing_keyframes"],
        })) : undefined,
      motionClipPresets: !motionPresetId && (kind === "all" || kind === "motion") ? MOTION_CLIP_PRESETS.map(preset => ({
        ...preset, prepareTool: "prepare_clip_motion_preset", commandType: "add_keyframe", requires: ["clip_without_existing_keyframes", "at_least_12_frames"],
      })) : undefined,
      formatTemplates: kind === "all" || kind === "template" ? {
        shortForm: SHORT_FORM_TEMPLATES.map(({ id, name, category, bestFor, rhythm, lookPresetId, effectPresetIds, transitionPresetId, captionPresetId, cinematicRecipeId }) => ({ id, name, category, bestFor, rhythm, lookPresetId, effectPresetIds, transitionPresetId, captionPresetId, cinematicRecipeId, executionBoundary: "visual_package_now_recipe_requires_evidence_gate" })),
        longForm: LONG_FORM_TEMPLATES.map(({ id, name, category, bestFor, lookPresetId, effectPresetIds, introTransitionPresetId, cinematicRecipeId, cadence }) => ({ id, name, category, bestFor, lookPresetId, effectPresetIds, introTransitionPresetId, cinematicRecipeId, cadence, captionColorPolicy: "white_only", executionBoundary: "visual_package_now_recipe_requires_evidence_gate" })),
      } : undefined,
      cinematicLanguage: kind === "all" || kind === "cinematic" ? compactCinematicLanguageIndex() : undefined,
      selectedMotionPreset,
      motionPresetVariant: selectedMotionPreset ? motionPresetVariantDescriptor(selectedMotionPreset) : undefined,
    } });
  });

  server.registerTool("prepare_clip_motion_preset", {
    description: "只读：依项目 fps 与片段时长产生浮空入场或缓推镜头的精确 add_keyframe commands。将结果放入同一份 v4 plan，再 audit/apply；本工具不修改项目。",
    inputSchema: z.object({ projectPath: z.string().min(1), clipId: z.string().min(1), presetId: z.enum(["float_in", "slow_push"]) }),
  }, async ({ projectPath, clipId, presetId }) => {
    try {
      const project = await readProject(projectPath);
      const clip = findClip(project, clipId);
      return textResult({ status: "GREEN", clipId, projectRevision: project.revision, presetId,
        commands: motionClipPresetCommands(clip, project.fps, presetId), readOnly: true, next: "bind commands to v4 motionTreatment and designEvidence, then audit/apply" });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("prepare_floating_frame_scene", {
    description: "只读：为直式项目中的用户视频编译前景环绕旋转 + 后方两片大型直式视频的五个 EditGraph commands。结果可编辑、可 Undo；放入 v4 plan 后 audit/apply，本工具不改项目。",
    inputSchema: z.object({ projectPath: z.string().min(1), clipId: z.string().min(1), presetId: z.literal("portrait_duo") }),
  }, async ({ projectPath, clipId, presetId }) => {
    try {
      const project = await readProject(projectPath);
      return textResult({ status: "GREEN", clipId, projectRevision: project.revision, presetId,
        commands: floatingFrameSceneCommands(project, clipId, presetId), readOnly: true,
        next: "bind commands to v4 motionTreatment and designEvidence, then audit/apply" });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("resolve_cinematic_recipe", {
    description: "用 caller 提供、尚未验证的素材能力提示解析镜头语言；只回 planning draft、read-only DRAFT_COMPILER_CANDIDATE、声明 fallback 或 BLOCKED。compiler candidate 仍是 caller-unverified，必须另调用指定 compiler tool，再把 command 放进 v4 plan 绑定素材 receipts，经 audit 才能 apply；本工具本身不编译或修改 EditGraph。",
    inputSchema: z.object({ recipeId: z.string().min(1).max(128), availableCapabilities: z.array(z.string().min(1).max(128)).max(64) }),
  }, async ({ recipeId, availableCapabilities }) => {
    try { return textResult(resolveCinematicRecipe(recipeId, availableCapabilities)); } catch (error) { return errorResult(error); }
  });

  server.registerTool("apply_creative_preset", {
    description: "原子应用调色／特效／片段入出场动画／字幕文本样式，或用已注册 seed 添加可编辑动态图文；设置会进 EditGraph，可 Undo。",
    inputSchema: z.object({
      projectPath: z.string(),
      clipId: z.string().optional(),
      lookPresetId: z.string().nullable().optional(),
      effectPresetIds: z.array(z.string()).max(4).optional(),
      transitionInPresetId: z.string().nullable().optional(),
      transitionOutPresetId: z.string().nullable().optional(),
      textStylePresetId: z.string().optional(),
      motionGraphic: z.object({
        presetId: z.string().min(1).max(128),
        graphicId: z.string().min(1).max(128),
        text: z.string().trim().min(1).max(180),
        timelineStart: z.number().nonnegative(),
        duration: z.number().positive().max(600),
        trackId: z.string().min(1).max(128).optional(),
      }).optional(),
    }),
  }, async ({ projectPath, clipId, lookPresetId, effectPresetIds, transitionInPresetId, transitionOutPresetId, textStylePresetId, motionGraphic }) => {
    try {
      const commands = [] as import("../domain/commands").EditorCommand[];
      if (lookPresetId) findLookPreset(lookPresetId);
      for (const id of effectPresetIds ?? []) findEffectPreset(id);
      const transitionIn = transitionInPresetId ? findTransitionPreset(transitionInPresetId) : undefined;
      const transitionOut = transitionOutPresetId ? findTransitionPreset(transitionOutPresetId) : undefined;
      const hasClipPatch = lookPresetId !== undefined || effectPresetIds !== undefined || transitionInPresetId !== undefined || transitionOutPresetId !== undefined;
      if (hasClipPatch) {
        if (!clipId) throw new Error("应用片段 Creative preset 时必须提供 clipId");
        commands.push({ type: "set_clip_creative", clipId, patch: {
          lookPresetId,
          effectPresetIds,
          transitionIn: transitionInPresetId === null ? null : transitionIn ? { presetId: transitionIn.id, duration: transitionIn.defaultDuration } : undefined,
          transitionOut: transitionOutPresetId === null ? null : transitionOut ? { presetId: transitionOut.id, duration: transitionOut.defaultDuration } : undefined,
        } });
      }
      if (textStylePresetId) commands.push({ type: "set_caption_style", patch: captionStyleFromPreset(textStylePresetId) });
      if (motionGraphic) {
        const preset = findMotionGraphicPreset(motionGraphic.presetId);
        const kind = preset.seed.kind ?? "card";
        commands.push({ type: "add_motion_graphic", graphic: createMotionGraphic(
          motionGraphic.graphicId,
          kind,
          motionGraphic.text,
          motionGraphic.timelineStart,
          motionGraphic.duration,
          motionGraphic.trackId,
          preset.seed,
        ) });
      }
      if (!commands.length) throw new Error("至少提供一个 Creative preset");
      const project = await applyProjectCommands(projectPath, commands);
      return textResult({ status: "GREEN", appliedCommandCount: commands.length, summary: summarizeProject(project) });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("list_creative_assets", {
    description: "搜索安装包内经授权与隐私 gate 的 Hao 素材库；只回传 metadata，不回传本地绝对路径。",
    inputSchema: z.object({ query: z.string().default(""), category: z.string().optional(), limit: z.number().int().min(1).max(100).default(30) }),
  }, async ({ query, category, limit }) => {
    try {
      const library = await listCreativeLibrary(creativePackRoot(), personalMusicRoot(), personalVisualRoot());
      const term = query.trim().toLocaleLowerCase();
      const assets = library.assets.filter((asset) => (!category || asset.category === category)
        && (!term || `${asset.name} ${asset.sourceFilename ?? ""} ${asset.role} ${asset.domains.join(" ")}`.toLocaleLowerCase().includes(term))).slice(0, limit);
      return textResult({ status: "GREEN", pack: { id: library.id, version: library.version }, total: library.assetCount, returned: assets.length, assets });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("add_creative_asset_to_timeline", {
    description: "验证 Creative Pack 素材 SHA-256 后，用可携 creative:// URI 导入项目并放上 Timeline；不把安装路径写入项目。",
    inputSchema: z.object({ projectPath: z.string(), creativeAssetId: z.string(), assetId: z.string(), clipId: z.string(), trackId: z.string(), timelineStart: z.number().nonnegative() }),
  }, async ({ projectPath, creativeAssetId, assetId, clipId, trackId, timelineStart }) => {
    try {
      const project = await readProject(projectPath);
      const track = findTrack(project, trackId);
      const resolved = await resolveCreativeLibraryAsset(creativePackRoot(), creativeAssetId, personalMusicRoot(), personalVisualRoot());
      const probe = await inspectMedia(resolved.absolutePath, process.env.HAO_FFPROBE_PATH);
      const duration = resolved.asset.mediaKind === "image" ? 5 : probe.duration;
      const kind = resolved.asset.mediaKind;
      if ((track.kind === "video" && kind === "audio") || (track.kind === "audio" && kind === "image")) throw new Error("Creative Pack 素材与目标轨道类型不兼容");
      const updated = await applyProjectCommands(projectPath, [
        { type: "import_asset", asset: { id: assetId, name: resolved.asset.name, kind, uri: creativeAssetUri(creativeAssetId), duration, width: probe.width, height: probe.height,
          color: { interpretation: "auto", primaries: probe.colorPrimaries, transfer: probe.colorTransfer, matrix: probe.colorMatrix, range: probe.colorRange },
          role: resolved.asset.role, bpm: resolved.asset.bpm, license: resolved.asset.license, provenance: resolved.asset.provenance,
          redistributable: resolved.asset.redistributable, rightsBasis: resolved.asset.rightsBasis, distributionScope: resolved.asset.distributionScope } },
        { type: "add_clip", clip: { id: clipId, assetId, trackId, timelineStart, sourceStart: 0, duration, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, keyframes: [] } },
      ]);
      return textResult({ status: "GREEN", creativeAssetId, assetId, clipId, sha256Verified: true, summary: summarizeProject(updated) });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("auto_add_music", {
    description: "从 Hao 社群授权 BGM 库依项目主题、长度与 BPM 自动选曲，验证 SHA-256 与可散布标记，铺满全片、crossfade 并标记 background-music 让输出自动 ducking。一次调用完成，不需要 Computer Use。",
    inputSchema: z.object({ projectPath: z.string(), targetBpm: z.number().min(55).max(190).optional() }),
  }, async ({ projectPath, targetBpm }) => {
    try {
      const project = await readProject(projectPath);
      const targetDuration = projectDuration(project);
      if (targetDuration <= 0) throw new Error("项目尚无可配乐的视频长度");
      const library = await listCreativeLibrary(creativePackRoot(), personalMusicRoot(), personalVisualRoot());
      const musicHints = project.editorialProfile === "gaming"
        ? ["game", "gaming", "玩具", "玩具开箱", "模型", "陀螺", "对战"]
        : project.editorialProfile === "food" ? ["food", "美食", "料理"]
          : project.editorialProfile === "travel" ? ["travel", "旅游", "出国"]
            : project.editorialProfile.startsWith("podcast") ? ["podcast", "访谈", "教学"] : [];
      const selected = selectAutomaticMusicAsset(library.assets, {
        projectName: project.name,
        duration: targetDuration,
        targetBpm: targetBpm ?? editorialProfile(project.editorialProfile).targetBpm,
        contentHints: musicHints,
        preferHighEnergy: project.editorialProfile === "gaming",
      });
      if (!selected) throw new Error("Hao 社群音乐库没有可选曲目");
      const resolved = await resolveCreativeLibraryAsset(creativePackRoot(), selected.id, personalMusicRoot(), personalVisualRoot());
      const probe = await inspectMedia(resolved.absolutePath, process.env.HAO_FFPROBE_PATH);
      const assetId = `asset-music-${randomUUID()}`;
      const commands: import("../domain/commands").EditorCommand[] = [];
      for (const track of project.tracks.filter((item) => item.id === "audio-music-a" || item.id === "audio-music-b")) {
        commands.push(...track.clips.map((clip) => ({ type: "delete_clip" as const, clipId: clip.id })), { type: "delete_track", trackId: track.id });
      }
      commands.push(
        { type: "import_asset", asset: { id: assetId, name: selected.name, kind: "audio", uri: creativeAssetUri(selected.id), duration: probe.duration, role: "background-music", bpm: selected.bpm, license: selected.license, provenance: selected.provenance, redistributable: selected.redistributable } },
        { type: "add_track", track: { id: "audio-music-a", name: "配乐 A", kind: "audio", locked: false, muted: false, clips: [] } },
        { type: "add_track", track: { id: "audio-music-b", name: "配乐 B", kind: "audio", locked: false, muted: false, clips: [] } },
      );
      const crossfade = Math.min(1.2, probe.duration / 5, targetDuration / 5);
      let cursor = 0; let index = 0; let clipCount = 0;
      while (cursor < targetDuration - 0.5 / project.fps) {
        const duration = Math.min(probe.duration, targetDuration - cursor);
        commands.push({ type: "add_clip", clip: { id: `music-clip-${randomUUID()}`, assetId, trackId: index % 2 ? "audio-music-b" : "audio-music-a", timelineStart: cursor, sourceStart: 0, duration, volume: 0.24, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, keyframes: [] } });
        clipCount += 1;
        if (duration >= targetDuration - cursor) break;
        cursor += Math.max(1 / project.fps, duration - crossfade); index += 1;
      }
      const updated = await applyProjectCommands(projectPath, commands);
      return textResult({ status: "GREEN", selected: { id: selected.id, name: selected.name, bpm: selected.bpm, category: selected.category }, clipCount, crossfade, ducking: true, sha256Verified: true, summary: summarizeProject(updated) });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("prepare_autopilot_template_package", {
    description: "只读编译已选短片／长片模板的原生 Look 与长片半透明黑底白字字幕命令。需要明确 clipIds；不带模板假文案、默认字卡、无证据 VFX／转场或自动重剪。Agent 把回传命令放入 v4 plan，根据设计 brief 选 Motion v2 图卡并逐项 audit/apply。",
    inputSchema: z.object({ projectPath: z.string(), format: z.enum(["short", "long"]), templateId: z.string().min(1),
      clipIds: z.array(z.string().min(1)).min(1).max(64) }),
  }, async ({ projectPath, format, templateId, clipIds }) => {
    try {
      if (new Set(clipIds).size !== clipIds.length) throw new Error("模板 clipIds 不可重复");
      const template = format === "short"
        ? SHORT_FORM_TEMPLATES.find(item => item.id === templateId)
        : LONG_FORM_TEMPLATES.find(item => item.id === templateId);
      if (!template) throw new Error(`未知 ${format} 模板：${templateId}`);
      findLookPreset(template.lookPresetId);
      const project = await readProject(projectPath);
      for (const clipId of clipIds) {
        const clip = findClip(project, clipId);
        const track = findTrack(project, clip.trackId);
        if (track.kind !== "video") throw new Error(`模板只能用于画面轨：${clipId}`);
      }
      const commands: EditorCommand[] = clipIds.map(clipId => ({ type: "set_clip_creative", clipId,
        patch: { lookPresetId: template.lookPresetId } }));
      if (format === "long") commands.push({ type: "set_caption_style", patch: LONG_FORM_WHITE_CAPTION_STYLE });
      return textResult({ status: "REVIEW_REQUIRED", projectId: project.id, projectRevision: project.revision,
        templateId, format, commands, suggestions: { effectPresetIds: template.effectPresetIds,
          transitionPresetId: "transitionPresetId" in template ? template.transitionPresetId : template.introTransitionPresetId,
          captionPresetId: "captionPresetId" in template ? template.captionPresetId : LONG_FORM_WHITE_CAPTION_STYLE.presetId,
          cinematicRecipeId: template.cinematicRecipeId },
        instruction: "Only the Look and long-form caption style are precompiled. Add motivated effects/transitions and exact Motion v2 graphics after material and design evidence; bind every command to motionTreatment and audit/apply once." });
    } catch (error) { return errorResult(error); }
  });

  const motionTrackInput = z.object({
    projectPath: z.string(), clipId: z.string(), initialTime: z.number().nonnegative().default(0),
    rect: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().min(0.02).max(1), height: z.number().min(0.02).max(1) }),
    label: z.string().min(1).max(120).default("跟踪重点"),
  });
  async function prepareMotionTrack(projectPath: string, clipId: string, initialTime: number,
    rect: { x: number; y: number; width: number; height: number }, label: string) {
    if (rect.x + rect.width > 1 || rect.y + rect.height > 1) throw new Error("跟踪框超出画面");
    const project = await readProject(projectPath);
    const clip = findClip(project, clipId);
    const asset = findAsset(project, clip.assetId);
    if (asset.kind !== "video") throw new Error("动态跟踪只支持视频片段");
    const creativeId = creativeAssetIdFromUri(asset.uri);
    const sourcePath = creativeId ? (await resolveCreativeLibraryAsset(creativePackRoot(), creativeId, personalMusicRoot(), personalVisualRoot())).absolutePath : await resolveWorkspaceMediaPath(asset.uri);
    const result = await analyzeMotionTrack({ sourcePath, sourceStart: clip.sourceStart, duration: clip.duration, fps: project.fps,
      sourceWidth: asset.width ?? project.width, sourceHeight: asset.height ?? project.height, initialTime, initialRect: rect,
      sourceSha256: asset.derivatives?.sourceSha256 }, {
      ffmpegPath: process.env.HAO_FFMPEG_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/ffmpeg/win32-x64/ffmpeg.exe") : "ffmpeg"),
      nativeCorePath: process.env.HAO_NATIVE_CORE_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../native/bin/win32-x64/hao-core.exe") : "hao-core"),
      cacheRoot: process.env.EDITKIN_CACHE_ROOT,
    });
    const trackId = `motion-track-${randomUUID()}`;
    const command: EditorCommand = { type: "add_motion_track", track: { id: trackId, clipId, name: label,
      engine: result.engine, analysisFps: result.analysisFps, initialRect: rect, points: result.points,
      lostRatio: result.lostRatio, createdAt: new Date().toISOString() } };
    return { project, clip, result, command, trackId };
  }

  server.registerTool("prepare_autopilot_motion_track", {
    description: "只读分析原生 Rust 跟踪并回传 add_motion_track 精确命令；Agent 必须将它放入 v4 plan、绑定 tracking_masks 与设计 beat，再走 audit_autopilot_plan → apply_autopilot_plan。若要标签，先用 list_creative_presets 选原生 Motion v2 preset，另写受审核的 add_motion_graphic。此工具不修改项目。",
    inputSchema: motionTrackInput,
  }, async ({ projectPath, clipId, initialTime, rect, label }) => {
    try {
      const prepared = await prepareMotionTrack(projectPath, clipId, initialTime, rect, label);
      return textResult({ status: "REVIEW_REQUIRED", projectId: prepared.project.id, projectRevision: prepared.project.revision,
        clipId, trackId: prepared.trackId, command: prepared.command,
        validPercent: Math.round((1 - prepared.result.lostRatio) * 100), cacheHit: prepared.result.cacheHit,
        instruction: "Bind this command to an actual narrative beat and tracking_masks decision in the same audited v4 plan." });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("track_subject_and_attach_label", {
    description: "用 FFmpeg 采样＋Rust 原生跟踪选定视频的自订区域，保存 confidence/lost 状态并绑定 hao.motion-composition/v1 标签；手动修正可再用 apply_edit_commands 写 set_motion_track_point。",
    inputSchema: motionTrackInput,
  }, async ({ projectPath, clipId, initialTime, rect, label }) => {
    try {
      const prepared = await prepareMotionTrack(projectPath, clipId, initialTime, rect, label);
      const graphic = createMotionGraphic(`motion-${randomUUID()}`, "tag", label, prepared.clip.timelineStart + initialTime, Math.max(0.5, prepared.clip.duration - initialTime), prepared.trackId);
      const updated = await applyProjectCommands(projectPath, [prepared.command, { type: "add_motion_graphic", graphic }]);
      return textResult({ status: "GREEN", trackId: prepared.trackId, graphicId: graphic.id, validPercent: Math.round((1 - prepared.result.lostRatio) * 100), cacheHit: prepared.result.cacheHit, summary: summarizeProject(updated) });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("create_project", {
    description: "创建新的 Editkin EditGraph 项目。所有路径限制在 EDITKIN_WORKSPACE。",
    inputSchema: z.object({
      projectPath: z.string().describe("相对 workspace 的 .editkin.json 路径（兼容旧 .haoedit.json）"),
      name: z.string().min(1),
      width: z.number().int().positive().default(1920),
      height: z.number().int().positive().default(1080),
      fps: z.number().positive().max(240).default(30),
      editorialProfile: z.enum(["auto", "gaming", "food", "travel", "podcast_on_camera", "podcast_no_face"]).default("auto"),
    }),
  }, async ({ projectPath, name, width, height, fps, editorialProfile: profile }) => {
    try {
      const project = await createProjectFile(projectPath, name, width, height, fps);
      const updated = await applyProjectCommands(projectPath, [{ type: "batch", commands: [
        { type: "set_editorial_profile", profile },
        { type: "set_aesthetic_system", aestheticSystem: resolveAestheticSystem(profile, width > height ? "longform" : "shorts") },
      ] }]);
      return textResult({ status: "GREEN", projectPath, editorialProfile: updated.editorialProfile, summary: summarizeProject(updated) });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("get_project_summary", {
    description: "取得精简项目摘要，不把完整 Timeline 塞进模型 context。",
    inputSchema: z.object({ projectPath: z.string() }),
  }, async ({ projectPath }) => {
    try { return textResult(await inspectProject(projectPath)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("get_timeline_window", {
    description: "只读指定时间窗的精简 Timeline，不回传素材路径；适合 Agent 低 Token 规划下一批剪辑。",
    inputSchema: z.object({
      projectPath: z.string(),
      start: z.number().nonnegative().default(0),
      end: z.number().positive(),
      maxItems: z.number().int().min(1).max(200).default(80),
    }),
  }, async ({ projectPath, start, end, maxItems }) => {
    try {
      if (end <= start) throw new Error("end 必须大于 start");
      const project = await readProject(projectPath);
      const assetNames = new Map(project.assets.map((asset) => [asset.id, { name: asset.name, kind: asset.kind }]));
      const allClips = project.tracks.flatMap((track) => track.clips
        .filter((clip) => clip.timelineStart < end && clip.timelineStart + clip.duration > start)
        .map((clip) => ({
          id: clip.id, trackId: track.id, trackName: track.name, trackKind: track.kind,
          assetId: clip.assetId, asset: assetNames.get(clip.assetId),
          timelineStart: clip.timelineStart, sourceStart: clip.sourceStart, duration: clip.duration, volume: clip.volume,
        })))
        .sort((left, right) => left.timelineStart - right.timelineStart);
      const allCaptions = project.captions.filter((caption) => caption.start < end && caption.start + caption.duration > start)
        .map((caption) => ({ id: caption.id, start: caption.start, duration: caption.duration, text: caption.text, translation: caption.translation }));
      const combined = [
        ...allClips.map((item) => ({ type: "clip" as const, time: item.timelineStart, item })),
        ...allCaptions.map((item) => ({ type: "caption" as const, time: item.start, item })),
      ].sort((left, right) => left.time - right.time);
      const page = combined.slice(0, maxItems);
      return textResult({
        status: "GREEN", window: { start, end }, totalItems: combined.length, returnedItems: page.length,
        hasMore: combined.length > page.length,
        clips: page.filter((entry) => entry.type === "clip").map((entry) => entry.item),
        captions: page.filter((entry) => entry.type === "caption").map((entry) => entry.item),
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("validate_project", {
    description: "验证 EditGraph schema、素材、时间范围、轨道兼容性与 clip overlap。",
    inputSchema: z.object({ projectPath: z.string() }),
  }, async ({ projectPath }) => {
    try { return textResult(await inspectProject(projectPath)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("apply_edit_commands", {
    description: "用一个 bounded call 原子应用一批剪辑 commands，成功后回传精简摘要。",
    inputSchema: z.object({
      projectPath: z.string(),
      commands: z.array(editorCommandSchema).min(1).max(100),
    }),
  }, async ({ projectPath, commands }) => {
    try {
      const project = await applyProjectCommands(projectPath, commands);
      return textResult({
        status: "GREEN",
        appliedCommandCount: commands.length,
        summary: summarizeProject(project),
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("auto_cut_silence", {
    description: "在本地用 FFmpeg 分析选定片段的停顿，再由 Rust 产生 frame-aligned Smart Cut；一次原子写回并保留可 Undo 的 EditGraph 语意。",
    inputSchema: z.object({
      projectPath: z.string(),
      clipId: z.string(),
      thresholdDb: z.number().min(-80).max(-10).default(-35),
      minSilence: z.number().min(0.1).max(10).default(0.35),
      padding: z.number().min(0).max(1).default(0.08),
      minKeep: z.number().min(0.05).max(10).default(0.25),
    }),
  }, async ({ projectPath, clipId, thresholdDb, minSilence, padding, minKeep }) => {
    try {
      const project = await readProject(projectPath);
      const clip = findClip(project, clipId);
      const asset = findAsset(project, clip.assetId);
      if (asset.kind === "image") throw new Error("Smart Cut 不支持图片片段");
      const creativeId = creativeAssetIdFromUri(asset.uri);
      const sourcePath = creativeId ? (await resolveCreativeLibraryAsset(creativePackRoot(), creativeId, personalMusicRoot(), personalVisualRoot())).absolutePath : await resolveWorkspaceMediaPath(asset.uri);
      const result = await analyzeSmartCut({
        sourcePath, sourceStart: clip.sourceStart, duration: clip.duration, fps: project.fps,
        options: { thresholdDb, minSilence, padding, minKeep },
      }, {
        ffmpegPath: process.env.HAO_FFMPEG_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/ffmpeg/win32-x64/ffmpeg.exe") : "ffmpeg"),
        nativeCorePath: process.env.HAO_NATIVE_CORE_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../native/bin/win32-x64/hao-core.exe") : "hao-core"),
      });
      if (result.removedFrames <= 0) return textResult({ status: "GREEN", changed: false, result, summary: summarizeProject(project) });
      const keepRanges = result.ranges.map((range) => ({ start: range.startFrame / result.fps, end: range.endFrame / result.fps }));
      const updated = await applyProjectCommands(projectPath, [{
        type: "smart_cut_clip",
        clipId,
        keepRanges,
        segmentIds: keepRanges.map((_, index) => index === 0 ? clipId : `${clipId}-smart-${Date.now()}-${index}`),
      }]);
      return textResult({
        status: "GREEN", changed: true, removedSeconds: result.removedFrames / result.fps,
        cutCount: result.cutCount, engine: result.engine, summary: summarizeProject(updated),
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("auto_transcribe_captions", {
    description: "在本地用 FFmpeg 内置 whisper.cpp 转录选定片段，验证固定模型 SHA-256，并用单一 EditGraph batch 取代该片段范围的旧字幕；素材不会上传。",
    inputSchema: z.object({
      projectPath: z.string(),
      clipId: z.string(),
      language: z.string().regex(/^(?:auto|[a-z]{2,3}(?:-[a-z0-9]{2,8})?)$/i).default("auto"),
      translationTarget: z.literal("en").optional().describe("设为 en 会产生原文＋英文双行字幕；两行都可再编辑"),
    }),
  }, async ({ projectPath, clipId, language, translationTarget }) => {
    try {
      const project = await readProject(projectPath);
      const clip = findClip(project, clipId);
      const asset = findAsset(project, clip.assetId);
      if (asset.kind === "image") throw new Error("自动字幕不支持图片片段");
      const creativeId = creativeAssetIdFromUri(asset.uri);
      const sourcePath = creativeId ? (await resolveCreativeLibraryAsset(creativePackRoot(), creativeId, personalMusicRoot(), personalVisualRoot())).absolutePath : await resolveWorkspaceMediaPath(asset.uri);
      const modelRoot = process.env.EDITKIN_MODEL_ROOT ?? resolve(workspaceRoot(), ".editkin-models");
      const result = await transcribeAutomaticCaptions({
        sourcePath,
        sourceStart: clip.sourceStart,
        duration: clip.duration,
        sourceSha256: asset.derivatives?.sourceSha256,
        language,
        translationTarget,
      }, {
        ffmpegPath: process.env.HAO_FFMPEG_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/ffmpeg/win32-x64/ffmpeg.exe") : "ffmpeg"),
        whisperCliPath: process.env.EDITKIN_WHISPER_CLI_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/whisper/win32-x64/whisper-cli.exe") : "whisper-cli"),
        modelRoot,
        modelPath: process.env.EDITKIN_WHISPER_MODEL_PATH,
        cacheRoot: process.env.EDITKIN_CACHE_ROOT ?? resolve(modelRoot, "../media-cache"),
      });
      const planned = buildAutomaticCaptionCommand(project, clip, result, () => `caption-auto-${Date.now()}-${randomUUID()}`);
      const updated = await applyProjectCommands(projectPath, [planned.command]);
      return textResult({
        status: "GREEN",
        addedCaptions: planned.added,
        replacedCaptions: planned.replaced,
        engine: result.engine,
        acceleration: result.acceleration,
        modelDownloaded: result.modelDownloaded,
        cacheHit: result.cacheHit,
        summary: summarizeProject(updated),
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("auto_split_scenes", {
    description: "用本地 FFmpeg scdet 找出选定视频的硬切场景，frame-align 后以单一 EditGraph batch 分割；不使用 Computer Use、不上传素材，且一次 Undo 可复原。",
    inputSchema: z.object({
      projectPath: z.string(),
      clipId: z.string(),
      threshold: z.number().min(1).max(100).default(10),
      minSceneDuration: z.number().min(0.05).max(30).default(0.5),
    }),
  }, async ({ projectPath, clipId, threshold, minSceneDuration }) => {
    try {
      const project = await readProject(projectPath);
      const clip = findClip(project, clipId);
      const asset = findAsset(project, clip.assetId);
      if (asset.kind !== "video") throw new Error("自动分镜只支持视频片段");
      const creativeId = creativeAssetIdFromUri(asset.uri);
      const sourcePath = creativeId ? (await resolveCreativeLibraryAsset(creativePackRoot(), creativeId, personalMusicRoot(), personalVisualRoot())).absolutePath : await resolveWorkspaceMediaPath(asset.uri);
      const result = await analyzeSceneCuts({
        sourcePath,
        sourceStart: clip.sourceStart,
        duration: clip.duration,
        fps: project.fps,
        sourceSha256: asset.derivatives?.sourceSha256,
        threshold,
        minSceneDuration,
      }, {
        ffmpegPath: process.env.HAO_FFMPEG_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/ffmpeg/win32-x64/ffmpeg.exe") : "ffmpeg"),
        cacheRoot: process.env.EDITKIN_CACHE_ROOT,
      });
      if (!result.cuts.length) return textResult({ status: "GREEN", changed: false, sceneCount: 1, result, summary: summarizeProject(project) });
      const planned = buildSceneSplitCommand(project, clip, result.cuts, () => `clip-scene-${Date.now()}-${randomUUID()}`);
      const updated = await applyProjectCommands(projectPath, [planned.command]);
      return textResult({
        status: "GREEN", changed: true, splitCount: planned.splitCount, sceneCount: planned.splitCount + 1,
        engine: result.engine, cacheHit: result.cacheHit, summary: summarizeProject(updated),
      });
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("auto_edit_highlights", {
    description: "一键在本地转录内容、分析场景并以可解释分数保留重点；字幕与剪辑共用单一 EditGraph batch，可一次 Undo，不通过 Computer Use。",
    inputSchema: z.object({
      projectPath: z.string(),
      clipId: z.string(),
      language: z.string().regex(/^(?:auto|[a-z]{2,3}(?:-[a-z0-9]{2,8})?)$/i).default("auto"),
      targetRatio: z.number().min(0.2).max(1).default(0.65),
    }),
  }, async ({ projectPath, clipId, language, targetRatio }) => {
    try {
      const project = await readProject(projectPath);
      const clip = findClip(project, clipId);
      const asset = findAsset(project, clip.assetId);
      if (asset.kind === "image") throw new Error("智能成片不支持图片片段");
      const creativeId = creativeAssetIdFromUri(asset.uri);
      const sourcePath = creativeId ? (await resolveCreativeLibraryAsset(creativePackRoot(), creativeId, personalMusicRoot(), personalVisualRoot())).absolutePath : await resolveWorkspaceMediaPath(asset.uri);
      const ffmpegPath = process.env.HAO_FFMPEG_PATH ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/ffmpeg/win32-x64/ffmpeg.exe") : "ffmpeg");
      const modelRoot = process.env.EDITKIN_MODEL_ROOT ?? resolve(workspaceRoot(), ".editkin-models");
      const transcriptPromise = transcribeAutomaticCaptions({
        sourcePath, sourceStart: clip.sourceStart, duration: clip.duration,
        sourceSha256: asset.derivatives?.sourceSha256, language,
      }, {
        ffmpegPath,
        whisperCliPath: process.env.EDITKIN_WHISPER_CLI_PATH
          ?? (process.platform === "win32" ? resolve(import.meta.dirname, "../../vendor/whisper/win32-x64/whisper-cli.exe") : "whisper-cli"),
        modelRoot, modelPath: process.env.EDITKIN_WHISPER_MODEL_PATH,
        cacheRoot: process.env.EDITKIN_CACHE_ROOT ?? resolve(modelRoot, "../media-cache"),
      });
      const scenesPromise = asset.kind === "video" ? analyzeSceneCuts({
        sourcePath, sourceStart: clip.sourceStart, duration: clip.duration, fps: project.fps,
        sourceSha256: asset.derivatives?.sourceSha256,
      }, { ffmpegPath, cacheRoot: process.env.EDITKIN_CACHE_ROOT }) : Promise.resolve({ cuts: [] });
      const [transcript, scenes] = await Promise.all([transcriptPromise, scenesPromise]);
      const plan = planSemanticAutoEdit({ duration: clip.duration, fps: project.fps, cues: transcript.cues, cuts: scenes.cuts, targetRatio });
      const built = buildSemanticAutoEditCommand(project, clip, transcript, plan, (kind, index) => `${kind}-highlight-${Date.now()}-${index}-${randomUUID()}`);
      const updated = await applyProjectCommands(projectPath, [built.command]);
      return textResult({
        status: "GREEN", changed: plan.removedDuration > 0, engine: plan.engine,
        originalSeconds: plan.originalDuration, keptSeconds: plan.keptDuration, removedSeconds: plan.removedDuration,
        segmentCount: built.segmentCount, addedCaptions: built.addedCaptions,
        selectedReasons: plan.segments.filter((segment) => segment.selected).map(({ start, end, score, reasons }) => ({ start, end, score, reasons })),
        transcriptEngine: transcript.engine, sceneEngine: asset.kind === "video" ? "ffmpeg-scdet-8" : "not-applicable",
        summary: summarizeProject(updated),
      });
    } catch (error) { return errorResult(error); }
  });

  return server;
}

export function createServer(): McpServer {
  return createServerForEnvironment(process.env);
}

const handle = serveStdio(createServer);
console.error(`Editkin MCP 0.15.0 ready; workspace=${workspaceRoot()}`);

let closingMaterialJobs = false;
async function closeOwnedMaterialJobs() {
  if (closingMaterialJobs) return;
  closingMaterialJobs = true;
  const { closeMaterialPreparationJobs } = await import("../application/materialPreparationJobs");
  await closeMaterialPreparationJobs();
  await handle.close();
}
process.on("SIGINT", () => { void closeOwnedMaterialJobs(); });
process.on("SIGTERM", () => { void closeOwnedMaterialJobs(); });
process.stdin.on("end", () => { void closeOwnedMaterialJobs(); });
