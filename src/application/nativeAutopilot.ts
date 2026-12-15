import { captionStyleFromPreset } from "../creative/corePack";
import { resolveAestheticSystem } from "./editkinAesthetic";
import { applyCommand, type EditorCommand } from "../domain/commands";
import { alignTime, projectDuration } from "../domain/editGraph";
import { conservativePolicy, validatePolicy, type NativeEditingPolicy } from "./nativeAutopilotPolicy";
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, type DirectorMarker, type EditProject, type EditorialProfileId, type MediaAsset, type TimelineClip } from "../domain/types";
import type { AutomaticCaptionDesktopResult, MotionTrackDesktopResult } from "../desktop/types";
import { buildSemanticAutoEditCommand } from "./semanticAutoEditCommands";
import type { SemanticAutoEditPlan, SemanticCue, SemanticCut } from "./semanticAutoEdit";
import { editorialProfile, type EditingRhythm } from "./editorialProfiles";
export type { EditingRhythm } from "./editorialProfiles";

export interface RhythmProfile {
  mode: EditingRhythm;
  targetBpm: number;
  speechCharsPerSecond: number;
  visualCutsPerMinute: number;
  emphasisRate: number;
  reasons: string[];
}

export interface NativeAutopilotCreativePlan {
  policy: NativeEditingPolicy;
  engine: "editkin-native-director-0.2";
  rhythm: RhythmProfile;
  captionPresetId: string;
  lookPresetId: string;
  effectPresetIds: string[];
  transitionPresetId: string;
  decisions: Array<{ family: string; selection: string; reason: string }>;
  tracking: { requested: boolean; initialRect: { x: number; y: number; width: number; height: number }; reason: string };
}

function round(value: number, digits = 3): number {
  return Number(value.toFixed(digits));
}

export function analyzeEditingRhythm(input: { duration: number; cues: readonly SemanticCue[]; cuts?: readonly SemanticCut[] }): RhythmProfile {
  const duration = Math.max(0.1, input.duration);
  const characters = input.cues.reduce((sum, cue) => sum + cue.text.replace(/\s/g, "").length, 0);
  const emphasis = input.cues.filter((cue) => /[!?！？]|重点|一定|关键|why|must|important/i.test(cue.text)).length;
  const speechCharsPerSecond = characters / duration;
  const visualCutsPerMinute = (input.cuts?.length ?? 0) * 60 / duration;
  const emphasisRate = emphasis / Math.max(1, input.cues.length);
  const energy = speechCharsPerSecond / 6 + visualCutsPerMinute / 18 + emphasisRate;
  const mode: EditingRhythm = energy >= 2.05 ? "energetic" : energy <= 0.95 ? "calm" : "balanced";
  const reasons = [
    `语速 ${round(speechCharsPerSecond, 2)} 字/秒`,
    `画面切换 ${round(visualCutsPerMinute, 1)} 次/分`,
    `强调句 ${Math.round(emphasisRate * 100)}%`,
  ];
  return { mode, targetBpm: mode === "energetic" ? 124 : mode === "calm" ? 88 : 106, speechCharsPerSecond: round(speechCharsPerSecond), visualCutsPerMinute: round(visualCutsPerMinute), emphasisRate: round(emphasisRate), reasons };
}

export function planNativeAutopilotCreative(input: { duration: number; width: number; height: number; cues: readonly SemanticCue[]; cuts?: readonly SemanticCut[]; video: boolean; profile?: EditorialProfileId; policy?: NativeEditingPolicy }): NativeAutopilotCreativePlan {
  const policy = validatePolicy(input.policy ?? conservativePolicy);
  const detectedRhythm = analyzeEditingRhythm(input);
  const profile = editorialProfile(input.profile ?? "auto");
  const rhythm = profile.rhythm ? { ...detectedRhythm, mode: profile.rhythm, targetBpm: profile.targetBpm ?? detectedRhythm.targetBpm, reasons: [...detectedRhythm.reasons, `用户片型：${profile.label}`] } : detectedRhythm;
  const energetic = rhythm.mode === "energetic";
  const calm = rhythm.mode === "calm";
  const captionPresetId = profile.captionPresetId ?? (energetic ? "cobalt_system" : calm ? "editorial_serif" : "clean_caption");
  const lookPresetId = profile.lookPresetId ?? (energetic ? "ai_cobalt_crisp" : calm ? "cinematic_warm_soft" : "vlog_bright_clean");
  const effectPresetIds = profile.effectPresetIds ?? (energetic ? ["scanline_focus"] : calm ? ["film_grain_soft"] : ["high_key_bloom"]);
  const transitionPresetId = profile.transitionPresetId ?? (energetic ? "chromatic_whip_cut" : calm ? "luma_fade" : "lens_blur_cut");
  const portrait = input.height > input.width;
  const initialRect = portrait
    ? { x: 0.18, y: 0.12, width: 0.64, height: 0.72 }
    : { x: 0.34, y: 0.12, width: 0.32, height: 0.68 };
  const rhythmReason = `${rhythm.mode}：${rhythm.reasons.join("、")}`;
  return {
    policy,
    engine: "editkin-native-director-0.2",
    rhythm,
    captionPresetId,
    lookPresetId,
    effectPresetIds,
    transitionPresetId,
    decisions: [
      { family: "format", selection: policy.format, reason: "用户本次明确选择；未指定则 unknown，不从比例推测" },
      { family: "styleOwnership", selection: policy.ownership, reason: "automatic 使用片型字幕规则及直接切换；manual 保留原字幕与仍存在的原边界转场" },
      { family: "editorialProfile", selection: profile.id, reason: `${profile.label} · ${profile.promptHint}` },
      { family: "rhythm", selection: rhythm.mode, reason: rhythmReason },
      { family: "caption", selection: policy.ownership === "manual" || policy.format === "unknown" ? "preserved-custom" : policy.format === "longform" ? "longform-monochrome" : captionPresetId, reason: "依明确片型与样式处理选择；未知片型保留原样式" },
      { family: "look", selection: "preserved-source", reason: `候选 ${lookPresetId} 尚需 AI 判读曝光与题材，不因语速自动应用` },
      { family: "effect", selection: "preserved-source", reason: `候选 ${effectPresetIds.join(",")} 尚缺画面语意证据，不自动添加 VFX` },
      { family: "transition", selection: policy.ownership === "manual" ? "preserved-original-edges" : "clean-cut", reason: "不以语速或节拍自动制造转场；保留模式只保留未剪掉的原边界" },
      { family: "motionGraphic", selection: "blocked-pending-art-review", reason: "用户已拒绝自动图卡候选；禁止以 generic v1 或未审核 v2 自动替补，既有手动图卡保留" },
    ],
    tracking: { requested: false, initialRect, reason: "中央框不是主体语意证据；自动跟踪禁用，请先由用户或具素材绑定的规划指定主体" },
  };
}

function mappedTime(relativeTime: number, clip: TimelineClip, plan: SemanticAutoEditPlan): number {
  let kept = 0;
  for (const range of plan.keepRanges) {
    if (relativeTime <= range.start) return clip.timelineStart + kept;
    if (relativeTime < range.end) return clip.timelineStart + kept + relativeTime - range.start;
    kept += range.end - range.start;
  }
  return clip.timelineStart + kept;
}

function voiceIntervals(clip: TimelineClip, cues: readonly SemanticCue[], plan: SemanticAutoEditPlan): Array<{ start: number; end: number }> {
  return cues.flatMap((cue) => plan.keepRanges.flatMap((range) => {
    const start = Math.max(cue.start, range.start);
    const end = Math.min(cue.end, range.end);
    return end > start ? [{ start: mappedTime(start, clip, plan), end: mappedTime(end, clip, plan) }] : [];
  })).sort((left, right) => left.start - right.start);
}

export function buildDuckedMusicCommands(project: EditProject, asset: MediaAsset, intervals: readonly { start: number; end: number }[]): EditorCommand[] {
  const duration = projectDuration(project);
  if (duration <= 0 || asset.duration <= 0) return [];
  const trackId = "audio-auto-music";
  const existing = project.tracks.find((track) => track.id === trackId);
  const commands: EditorCommand[] = [];
  if (existing) {
    commands.push(...existing.clips.map((clip): EditorCommand => ({ type: "delete_clip", clipId: clip.id })), { type: "delete_track", trackId });
  }
  if (!project.assets.some((item) => item.id === asset.id)) commands.push({ type: "import_asset", asset: { ...asset, role: "background-music" } });
  commands.push({ type: "add_track", track: { id: trackId, name: "配乐 · 自动压低旁白", kind: "audio", locked: false, muted: false, clips: [] } });
  const boundaries = new Set([0, duration]);
  for (const interval of intervals) {
    boundaries.add(Math.max(0, Math.min(duration, interval.start - 0.08)));
    boundaries.add(Math.max(0, Math.min(duration, interval.end + 0.12)));
  }
  for (let loop = asset.duration; loop < duration; loop += asset.duration) boundaries.add(loop);
  const sorted = [...boundaries].sort((left, right) => left - right);
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const start = sorted[index];
    const end = sorted[index + 1];
    if (end - start < 1 / project.fps) continue;
    const midpoint = (start + end) / 2;
    const speaking = intervals.some((interval) => midpoint >= interval.start && midpoint <= interval.end);
    const modulo = start % asset.duration;
    const sourceStart = asset.duration - modulo < 1e-6 ? 0 : modulo;
    const clipDuration = Math.min(end - start, asset.duration - sourceStart);
    commands.push({ type: "add_clip", clip: {
      id: `autopilot-music-${project.id}-${index}`, assetId: asset.id, trackId, timelineStart: start,
      sourceStart, duration: clipDuration, volume: speaking ? 0.12 : 0.25,
      transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, keyframes: [],
    } });
  }
  return commands;
}

function receiptMarker(id: string, clip: TimelineClip, creative: NativeAutopilotCreativePlan, selections: { music?: string; tracking: string; graphics: string }): DirectorMarker {
  const note = [...creative.decisions, { family: "music", selection: selections.music ?? "skipped", reason: selections.music ? `依 ${creative.rhythm.targetBpm} BPM 与片长选曲，旁白区间降至 12%` : "素材库未提供可用曲目" }, { family: "tracking", selection: selections.tracking, reason: creative.tracking.reason }, { family: "graphicSafety", selection: selections.graphics, reason: "可选重复图卡仅放字幕空档，无足够空档则略过；空间排版 solver 未完成" }]
    .map((item) => `${item.family}=${item.selection}（${item.reason}）`).join("\n");
  return { id, time: clip.timelineStart, title: `原生自动成片 · ${creative.rhythm.mode}`, note, kind: "beat", status: "open", createdAt: new Date().toISOString() };
}

function retainedTransition(transition: { presetId: string; duration: number } | undefined, availableDuration: number, fps: number) {
  // Preserve an authored effect only unchanged. Domain normalization otherwise
  // silently shortens it when Smart Cut keeps less than its original duration.
  return transition && Number.isFinite(transition.duration) && transition.duration >= 1 / fps
    && transition.duration <= Math.min(2, availableDuration) ? { ...transition } : null;
}

export function buildNativeAutopilotCommand(input: {
  project: EditProject;
  clip: TimelineClip;
  transcript: Pick<AutomaticCaptionDesktopResult, "cues">;
  semantic: SemanticAutoEditPlan;
  creative: NativeAutopilotCreativePlan;
  musicAsset?: MediaAsset;
  musicSelectionId?: string;
  trackingResult?: MotionTrackDesktopResult;
  idFactory?: (kind: string, index: number) => string;
}): { command: EditorCommand; segmentCount: number; addedCaptions: number; trackingStatus: string } {
  let idIndex = 0;
  const id = (kind: string) => input.idFactory?.(kind, idIndex++) ?? `autopilot-${kind}-${Date.now()}-${idIndex++}`;
  const base = buildSemanticAutoEditCommand(input.project, input.clip, input.transcript, input.semantic, (kind) => id(kind));
  const postBase = applyCommand(input.project, base.command);
  const policy = validatePolicy(input.creative.policy ?? conservativePolicy);
  const commands: EditorCommand[] = [base.command];
  if (policy.ownership === "automatic" && policy.format !== "unknown") {
    commands.push({ type: "set_aesthetic_system", aestheticSystem: resolveAestheticSystem(input.project.editorialProfile, policy.format) });
    commands.push({ type: "set_caption_style", patch: policy.format === "longform"
      ? { ...input.project.captionStyle, color: "#FFFFFF", backgroundColor: "#000000B3", outlineColor: "#000000", outlineWidth: Math.max(4, Math.round(16 * input.project.height / 1080)), shadow: 0, translationColor: "#FFFFFF" }
      : captionStyleFromPreset(input.creative.captionPresetId) });
  }
  base.segmentIds.forEach((clipId, index) => commands.push({ type: "set_clip_creative", clipId, patch: {
    // Undefined preserves; null deletes. Smart Cut inherits creative state, so
    // every newly created internal join must explicitly discard inherited edges.
    transitionIn: policy.ownership === "manual" && index === 0
      && alignTime(input.semantic.keepRanges[index].start, input.project.fps) === 0
      ? retainedTransition(input.clip.creative?.transitionIn,
        alignTime(input.semantic.keepRanges[index].end, input.project.fps) - alignTime(input.semantic.keepRanges[index].start, input.project.fps), input.project.fps) : null,
    transitionOut: policy.ownership === "manual" && index === base.segmentIds.length - 1
      && alignTime(input.semantic.keepRanges[index].end, input.project.fps) === alignTime(input.clip.duration, input.project.fps)
      ? retainedTransition(input.clip.creative?.transitionOut,
        alignTime(input.semantic.keepRanges[index].end, input.project.fps) - alignTime(input.semantic.keepRanges[index].start, input.project.fps), input.project.fps) : null,
  } }));
  // Rejected by the user in actual visual review. Do not silently substitute
  // generic v1 artwork; this gate affects generation, never existing graphics.
  const graphicDecisions = ["title:blocked-pending-art-review", "card:blocked-pending-art-review"];
  graphicDecisions.push(`aesthetic:${policy.ownership === "automatic" && policy.format !== "unknown"
    ? `${resolveAestheticSystem(input.project.editorialProfile, policy.format).primaryFamily}:REVIEW-not-scored`
    : "preserved-existing-contract"}`);
  const trackingStatus = "disabled-no-semantic-evidence";
  graphicDecisions.push("tag:disabled-no-semantic-evidence");
  if (input.musicAsset) commands.push(...buildDuckedMusicCommands(postBase, input.musicAsset, voiceIntervals(input.clip, input.transcript.cues, input.semantic)));
  commands.push({ type: "add_director_marker", marker: receiptMarker(id("receipt"), input.clip, input.creative, { music: input.musicSelectionId, tracking: trackingStatus, graphics: graphicDecisions.join(",") }) });
  return { command: { type: "batch", commands }, segmentCount: base.segmentCount, addedCaptions: base.addedCaptions, trackingStatus };
}
