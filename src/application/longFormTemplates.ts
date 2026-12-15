import { createMotionGraphic } from "../motion/composition";
import { applyCommand, type EditorCommand } from "../domain/commands";
import type { EditProject, EditorialProfileId, MotionGraphic, MotionGraphicKind } from "../domain/types";
import { resolveAestheticSystem } from "./editkinAesthetic";
import type { CinematicRecipeId } from "../creative/cinematicLanguage";
import {
  createTemplateApplicationState,
  templateApplicationBase,
  templateApplicationCleanupCommands,
  templateElementOwner,
  type TemplateApplicationIdentity,
} from "./templateLifecycle";

export type LongFormTemplateId = "hao_tutorial" | "product_deep_dive" | "proof_case_study" | "documentary_explainer" | "interview_story" | "narrative_vlog";

export const LONG_FORM_TEMPLATE_FEATURES = ["剪辑节奏", "纯白字幕", "标题", "字卡", "动态图", "VFX", "标签", "语意转场", "调色"] as const;

export interface LongFormTemplateDefinition {
  id: LongFormTemplateId;
  name: string;
  category: string;
  description: string;
  bestFor: string;
  profile: EditorialProfileId;
  lookPresetId: string;
  effectPresetIds: string[];
  introTransitionPresetId: "luma_fade";
  accent: string;
  surface: string;
  text: string;
  copy: { title: string; card: string; tag: string; counter: string; caption: string };
  cadence: { introSeconds: number; visualResetSeconds: number; rehookSeconds: number };
  cinematicRecipeId: CinematicRecipeId;
}

export const LONG_FORM_TEMPLATES: readonly LongFormTemplateDefinition[] = [
  { id: "hao_tutorial", name: "Hao 教学长片", category: "教学", description: "0–30 秒兑现承诺，中段放宽，章节重点再拉高能量。", bestFor: "AI 工具、软件教学", profile: "auto", lookPresetId: "ai_cobalt_crisp", effectPresetIds: ["high_key_bloom"], introTransitionPresetId: "luma_fade", accent: "#FFD23F", surface: "#17132EEF", text: "#FFFFFF", cadence: { introSeconds: 30, visualResetSeconds: 25, rehookSeconds: 75 }, cinematicRecipeId: "process_progress_result", copy: { title: "先看最后做出来的结果", card: "这一章只解决一个问题", tag: "实际操作", counter: "01", caption: "这段字幕维持全白，不变色也不放大" } },
  { id: "product_deep_dive", name: "产品深度评测", category: "评测", description: "先给结论，再用细节、实测和限制逐层证明。", bestFor: "科技、产品、功能评测", profile: "auto", lookPresetId: "clean_neutral", effectPresetIds: ["film_grain_soft"], introTransitionPresetId: "luma_fade", accent: "#65E6FF", surface: "#0D1C26EF", text: "#FFFFFF", cadence: { introSeconds: 25, visualResetSeconds: 30, rehookSeconds: 90 }, cinematicRecipeId: "process_progress_result", copy: { title: "它真的值得买吗？", card: "实测结果比规格表重要", tag: "深度评测", counter: "TEST 01", caption: "先从最直接的使用体验开始" } },
  { id: "proof_case_study", name: "证据案例拆解", category: "案例", description: "真实来源优先，图卡只解释证据，不替证据造假。", bestFor: "数据成果、项目复盘、案例", profile: "podcast_no_face", lookPresetId: "clean_neutral", effectPresetIds: ["analog_print_soft"], introTransitionPresetId: "luma_fade", accent: "#8BFF58", surface: "#0D2114EF", text: "#FFFFFF", cadence: { introSeconds: 30, visualResetSeconds: 25, rehookSeconds: 75 }, cinematicRecipeId: "reveal_ladder", copy: { title: "这是原始数据，不是示意图", card: "来源、时间与结果都能核对", tag: "真实证据", counter: "PROOF 01", caption: "先把原始证据放到画面上" } },
  { id: "documentary_explainer", name: "纪录式解说", category: "纪录", description: "用真来源、环境声和克制信息图形累积可信度。", bestFor: "调查、知识、历史与事件", profile: "podcast_no_face", lookPresetId: "cinematic_warm_soft", effectPresetIds: ["film_grain_soft"], introTransitionPresetId: "luma_fade", accent: "#FFB45A", surface: "#24180DEF", text: "#FFFFFF", cadence: { introSeconds: 30, visualResetSeconds: 35, rehookSeconds: 90 }, cinematicRecipeId: "spatial_orientation", copy: { title: "事情是从这一刻开始的", card: "先把时间线恢复清楚", tag: "现场纪录", counter: "CH. 01", caption: "这里先保留完整的前因后果" } },
  { id: "interview_story", name: "深度访谈", category: "访谈", description: "让人物和故事主导，字卡只在身份与核心观点出现。", bestFor: "Podcast、人物、对谈", profile: "podcast_on_camera", lookPresetId: "podcast_skin_neutral", effectPresetIds: ["film_grain_soft"], introTransitionPresetId: "luma_fade", accent: "#A985FF", surface: "#171126EF", text: "#FFFFFF", cadence: { introSeconds: 35, visualResetSeconds: 40, rehookSeconds: 105 }, cinematicRecipeId: "dialogue_flow", copy: { title: "这个决定改变了他的人生", card: "先听完他为什么这样选", tag: "人物访谈", counter: "QUOTE", caption: "保留停顿，让观众听懂这句话" } },
  { id: "narrative_vlog", name: "叙事 Vlog", category: "故事", description: "以地点、行动、反思组成节奏波，不把长片剪成 Shorts。", bestFor: "旅游、幕后、创作纪录", profile: "travel", lookPresetId: "travel_airy_local", effectPresetIds: ["film_grain_soft"], introTransitionPresetId: "luma_fade", accent: "#6FE0C1", surface: "#10231FEF", text: "#FFFFFF", cadence: { introSeconds: 30, visualResetSeconds: 35, rehookSeconds: 100 }, cinematicRecipeId: "spatial_orientation", copy: { title: "这趟路跟我想的不一样", card: "故事真正的转折在后面", tag: "TAIPEI · DAY 01", counter: "01", caption: "先跟着画面走，不急着把话说满" } },
] as const;

export const LONG_FORM_WHITE_CAPTION_STYLE = {
  presetId: "hao_longform_white",
  fontFamily: "Microsoft JhengHei",
  fontSize: 82,
  color: "#FFFFFF",
  outlineColor: "#000000",
  outlineWidth: 16,
  alignment: 2 as const,
  marginV: 72,
  bold: true,
  italic: false,
  shadow: 0,
  backgroundColor: "#000000B3",
  letterSpacing: 0,
  translationFontFamily: "Microsoft JhengHei",
  translationFontSize: 54,
  translationColor: "#FFFFFF",
  translationBold: true,
  translationItalic: false,
};

function boundDuration(start: number, duration: number, end: number, fps: number): number {
  return Math.max(1 / fps, Math.min(duration, Math.max(1 / fps, end - start)));
}

function longGraphicSeed(template: LongFormTemplateDefinition, kind: MotionGraphicKind): Partial<MotionGraphic> {
  const identity = { presetId: `editkin.template/long/${template.id}/${kind}` };
  if (kind === "title") return { ...identity, x: 0.07, y: 0.1, width: 0.62, fontSize: 64, textColor: template.text, backgroundColor: "#080A10D9", accentColor: template.accent, animation: "slide_up" };
  if (kind === "card") return { ...identity, x: 0.54, y: 0.66, width: 0.39, fontSize: 38, textColor: template.text, backgroundColor: template.surface, accentColor: template.accent, animation: "fade" };
  if (kind === "tag") return { ...identity, x: 0.07, y: 0.76, width: 0.23, fontSize: 30, textColor: "#07110A", backgroundColor: template.accent, accentColor: template.text, animation: "spring_soft" };
  return { ...identity, x: 0.81, y: 0.1, width: 0.12, fontSize: 52, textColor: template.text, backgroundColor: template.accent, accentColor: template.surface, animation: "pop" };
}

function addLongGraphics(commands: EditorCommand[], template: LongFormTemplateDefinition, identity: TemplateApplicationIdentity, start: number, end: number, fps: number, idFactory: (prefix: string) => string): void {
  const specs: Array<{ kind: MotionGraphicKind; text: string; offset: number; duration: number }> = [
    { kind: "title", text: template.copy.title, offset: 0, duration: 3.6 },
    { kind: "tag", text: template.copy.tag, offset: 3.8, duration: 4.2 },
    { kind: "counter", text: template.copy.counter, offset: 5.2, duration: 2.8 },
    { kind: "card", text: template.copy.card, offset: 7.8, duration: 4.5 },
  ];
  for (const spec of specs) {
    const graphicStart = Math.min(end - 1 / fps, start + spec.offset);
    const graphic = createMotionGraphic(idFactory(`long-template-${spec.kind}`), spec.kind, spec.text, graphicStart, boundDuration(graphicStart, spec.duration, end, fps));
    commands.push({ type: "add_motion_graphic", graphic: { ...graphic, ...longGraphicSeed(template, spec.kind), templateOwner: templateElementOwner(identity, spec.kind) } });
  }
}

export function buildLongFormTemplateCommand(project: EditProject, templateId: string, idFactory: (prefix: string) => string): EditorCommand {
  const template = LONG_FORM_TEMPLATES.find((item) => item.id === templateId);
  if (!template) throw new Error(`未知长片模板：${templateId}`);
  const baseProject = templateApplicationBase(project);
  const visualTracks = baseProject.tracks.filter((track) => track.kind === "video");
  const visualClips = visualTracks.flatMap((track) => track.clips).sort((a, b) => a.timelineStart - b.timelineStart);
  if (!visualClips.length) throw new Error("请先加入至少一段视频或图片，再应用长片模板。");
  const identity: TemplateApplicationIdentity = {
    sessionId: idFactory("template-session"), templateId: template.id, templateName: template.name,
    format: "long", createdAt: new Date().toISOString(),
  };
  const first = visualClips[0];
  const projectEnd = Math.max(...visualClips.map((clip) => clip.timelineStart + clip.duration));
  const configurationCommands: EditorCommand[] = [
    { type: "set_editorial_profile", profile: template.profile },
    { type: "set_aesthetic_system", aestheticSystem: resolveAestheticSystem(template.profile, "longform") },
    { type: "set_caption_style", patch: LONG_FORM_WHITE_CAPTION_STYLE },
  ];
  for (const clip of visualClips) configurationCommands.push({ type: "set_clip_creative", clipId: clip.id, patch: { lookPresetId: template.lookPresetId, effectPresetIds: [...template.effectPresetIds] } });
  const tolerance = 0.5 / baseProject.fps;
  for (const track of visualTracks) {
    const clips = [...track.clips].sort((left, right) => left.timelineStart - right.timelineStart);
    for (let index = 0; index < clips.length - 1; index += 1) {
      const current = clips[index];
      const next = clips[index + 1];
      if (Math.abs(current.timelineStart + current.duration - next.timelineStart) > tolerance) continue;
      const transition = { presetId: template.introTransitionPresetId, duration: Math.min(0.4, current.duration, next.duration) };
      configurationCommands.push({ type: "set_clip_creative", clipId: current.id, patch: { transitionOut: transition } }, { type: "set_clip_creative", clipId: next.id, patch: { transitionIn: transition } });
    }
  }
  const appliedProject = applyCommand(baseProject, { type: "batch", commands: configurationCommands });
  const commands: EditorCommand[] = [
    ...templateApplicationCleanupCommands(project),
    ...configurationCommands,
  ];
  if (!baseProject.captions.length) {
    const captionStart = Math.min(first.timelineStart + first.duration - 1 / baseProject.fps, first.timelineStart + 0.6);
    commands.push({ type: "add_caption", caption: { id: idFactory("long-template-caption"), text: template.copy.caption, start: captionStart, duration: boundDuration(captionStart, 3, first.timelineStart + first.duration, baseProject.fps), templateOwner: templateElementOwner(identity, "demo_caption") } });
  }
  addLongGraphics(commands, template, identity, first.timelineStart, first.timelineStart + first.duration, baseProject.fps, idFactory);
  const markerSpecs = [
    { at: first.timelineStart, title: `长片模板 · ${template.name}`, note: `${LONG_FORM_TEMPLATE_FEATURES.join("／")}；逐句字幕固定纯白，强调元素只走独立图卡轨。镜头路由 ${template.cinematicRecipeId} 必须由 Video Autopilot 素材证据 gate 通过后再编译。` },
    { at: Math.min(projectEnd, first.timelineStart + template.cadence.introSeconds), title: "30 秒承诺检查", note: "封面与标题承诺应在此之前以真画面兑现。" },
    { at: Math.min(projectEnd, first.timelineStart + template.cadence.rehookSeconds), title: "Re-hook／节奏换气", note: `一般视觉重置约 ${template.cadence.visualResetSeconds} 秒；依内容呼吸，不固定快切。` },
  ];
  markerSpecs.forEach((marker, index) => commands.push({ type: "add_director_marker", marker: { id: idFactory(`long-template-marker-${index}`), time: marker.at, title: marker.title, note: marker.note, kind: "beat", status: "open", createdAt: identity.createdAt, templateOwner: templateElementOwner(identity, `pace_marker_${index + 1}`) } }));
  commands.push({ type: "set_template_application", application: createTemplateApplicationState(baseProject, appliedProject, identity, visualClips.map((clip) => clip.id)) });
  return { type: "batch", commands };
}
