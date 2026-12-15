import { captionStyleFromPreset } from "../creative/corePack";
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

export type ShortFormTemplateId =
  | "clean_tutorial"
  | "bold_hook"
  | "product_showcase"
  | "podcast_clip"
  | "before_after"
  | "fast_list"
  | "mini_vlog"
  | "beat_montage"
  | "ugc_review"
  | "documentary_proof";

export const SHORT_FORM_TEMPLATE_FEATURES = ["标题", "文本配色", "字幕", "字卡", "动态图", "标签", "特效", "转场", "调色"] as const;

interface TemplatePalette {
  title: string;
  text: string;
  accent: string;
  surface: string;
  caption: string;
  captionBackground: string;
}

interface TemplateCopy {
  title: string;
  card: string;
  tag: string;
  counter: string;
  caption: string;
}

export interface ShortFormTemplateDefinition {
  id: ShortFormTemplateId;
  name: string;
  category: string;
  description: string;
  bestFor: string;
  profile: EditorialProfileId;
  lookPresetId: string;
  effectPresetIds: string[];
  transitionPresetId: string;
  captionPresetId: string;
  palette: TemplatePalette;
  copy: TemplateCopy;
  rhythm: "calm" | "balanced" | "energetic";
  /** Video Autopilot must satisfy the recipe evidence gate before it may recut shots. */
  cinematicRecipeId: CinematicRecipeId;
}

const cyan = { title: "#FFFFFF", text: "#07111F", accent: "#49DDF2", surface: "#F4FBFFEE", caption: "#FFFFFF", captionBackground: "#07111FCC" };
const yellow = { title: "#FFF6D6", text: "#161104", accent: "#FFD22E", surface: "#FFF7D6F2", caption: "#FFF6D6", captionBackground: "#120E02DD" };
const lime = { title: "#FFFFFF", text: "#07110A", accent: "#8BFF58", surface: "#F6FFF2F2", caption: "#FFFFFF", captionBackground: "#07110ADD" };
const pink = { title: "#FFFFFF", text: "#1B0712", accent: "#FF4FA3", surface: "#FFF4FAF2", caption: "#FFFFFF", captionBackground: "#1B0712DD" };
const amber = { title: "#FFF9ED", text: "#1F1305", accent: "#FFAE35", surface: "#FFF8ECF2", caption: "#FFF9ED", captionBackground: "#1F1305DD" };
const violet = { title: "#FFFFFF", text: "#120B24", accent: "#A985FF", surface: "#F7F3FFF2", caption: "#FFFFFF", captionBackground: "#120B24DD" };

export const SHORT_FORM_TEMPLATES: readonly ShortFormTemplateDefinition[] = [
  { id: "clean_tutorial", name: "一步一操作", category: "教学", description: "一个画面只讲一个操作，步骤标签跟着重点走。", bestFor: "AI 工具、软件教学", profile: "auto", lookPresetId: "clean_neutral", effectPresetIds: ["high_key_bloom"], transitionPresetId: "exp26_clean_hold_cut", captionPresetId: "exp26_system_title", palette: cyan, rhythm: "balanced", cinematicRecipeId: "process_progress_result", copy: { title: "3 步完成这个操作", card: "现在只做这一步", tag: "步骤教学", counter: "01", caption: "先选择要处理的素材" } },
  { id: "bold_hook", name: "首秒大 Hook", category: "流量", description: "首秒主标最大，警示标签和高能转场快速兑现承诺。", bestFor: "观点、挑战、揭秘", profile: "gaming", lookPresetId: "ai_cobalt_crisp", effectPresetIds: ["scanline_focus"], transitionPresetId: "chromatic_whip_cut", captionPresetId: "hero_white", palette: yellow, rhythm: "energetic", cinematicRecipeId: "semantic_punch_in", copy: { title: "你可能一直都做错了", card: "真正关键在这里", tag: "先别滑走", counter: "3 秒", caption: "我直接把结果给你看" } },
  { id: "product_showcase", name: "产品展示", category: "商品", description: "干净特写、卖点标签与轻量推近，信息完整但不堆效果。", bestFor: "开箱、商品、功能示范", profile: "auto", lookPresetId: "vlog_bright_clean", effectPresetIds: ["high_key_bloom"], transitionPresetId: "exp26_depth_push", captionPresetId: "exp26_feature_pill", palette: lime, rhythm: "balanced", cinematicRecipeId: "reveal_ladder", copy: { title: "一眼看懂它值不值得", card: "内核功能：更快完成工作", tag: "实测重点", counter: "01", caption: "先看最常用的这个功能" } },
  { id: "podcast_clip", name: "访谈精华", category: "Podcast", description: "先保留上下文，再用引言字卡锁定真正值得分享的一句。", bestFor: "Podcast、访谈切片", profile: "podcast_on_camera", lookPresetId: "podcast_skin_neutral", effectPresetIds: ["film_grain_soft"], transitionPresetId: "luma_fade", captionPresetId: "exp26_quote_human", palette: amber, rhythm: "calm", cinematicRecipeId: "dialogue_flow", copy: { title: "这句话我记了很久", card: "真正的问题不是能力，是选择", tag: "本集精华", counter: "精华", caption: "先把前因后果说清楚" } },
  { id: "before_after", name: "前后对比", category: "对比", description: "先给改造结果，再回到之前；分割字卡让差异一眼可懂。", bestFor: "修图、改造、成果展示", profile: "auto", lookPresetId: "cinematic_warm_soft", effectPresetIds: ["mono_halftone"], transitionPresetId: "exp26_marker_wipe", captionPresetId: "exp26_versus_split", palette: pink, rhythm: "balanced", cinematicRecipeId: "parallel_ab_montage", copy: { title: "改造前 → 改造后", card: "同一份素材，差别在这里", tag: "实测对比", counter: "VS", caption: "左边是原版，右边是优化后" } },
  { id: "fast_list", name: "清单连发", category: "知识", description: "编号、标签和重点卡创建节奏，不靠毫无理由的乱切。", bestFor: "工具清单、重点整理", profile: "auto", lookPresetId: "clean_neutral", effectPresetIds: ["scanline_focus"], transitionPresetId: "exp26_data_shutter", captionPresetId: "exp26_signal_number", palette: cyan, rhythm: "energetic", cinematicRecipeId: "rhythmic_crescendo", copy: { title: "今天只讲 3 个重点", card: "每一点都能立刻使用", tag: "重点清单", counter: "01/03", caption: "第一个，先把目的讲清楚" } },
  { id: "mini_vlog", name: "迷你 Vlog", category: "生活", description: "地点眉题、生活字幕与柔和调色，保留环境和人的呼吸感。", bestFor: "日常、旅行、幕后", profile: "travel", lookPresetId: "travel_airy_local", effectPresetIds: ["film_grain_soft"], transitionPresetId: "exp26_editorial_page", captionPresetId: "exp26_location_postcard", palette: amber, rhythm: "calm", cinematicRecipeId: "spatial_orientation", copy: { title: "跟我过完今天", card: "一个普通但很喜欢的瞬间", tag: "TAIPEI · 08:30", counter: "DAY 01", caption: "今天从这个地方开始" } },
  { id: "beat_montage", name: "节拍蒙太奇视觉包", category: "节奏", description: "先应用高能视觉包；真正快切与对拍必须由素材分析、beat grid 与镜头证据通过后再编译。", bestFor: "活动、运动、作品集", profile: "gaming", lookPresetId: "night_neon_controlled", effectPresetIds: ["scanline_focus"], transitionPresetId: "prism_flash_cut", captionPresetId: "neon_signal", palette: violet, rhythm: "energetic", cinematicRecipeId: "beat_aligned_montage", copy: { title: "READY FOR THE DROP", card: "分析镜头后再决定切点", tag: "BEAT PLAN", counter: "04", caption: "重点落在下一个节拍" } },
  { id: "ugc_review", name: "真实心得", category: "UGC", description: "像朋友推荐的口吻，用证据章和功能标签取代硬广告。", bestFor: "心得、推荐、使用纪录", profile: "auto", lookPresetId: "vlog_bright_clean", effectPresetIds: ["high_key_bloom"], transitionPresetId: "exp26_shape_swap", captionPresetId: "exp26_soft_subtitle", palette: pink, rhythm: "balanced", cinematicRecipeId: "process_progress_result", copy: { title: "用了 7 天后，我的真实感受", card: "优点很明确，但也不是人人适合", tag: "非业配实测", counter: "7 DAYS", caption: "先说我最喜欢的地方" } },
  { id: "documentary_proof", name: "证据叙事", category: "纪录", description: "真来源、证据章与克制调色，适合不露脸的信息型短片。", bestFor: "案例、调查、幕后证据", profile: "podcast_no_face", lookPresetId: "clean_neutral", effectPresetIds: ["analog_print_soft"], transitionPresetId: "exp26_paper_pull", captionPresetId: "exp26_proof_stamp", palette: lime, rhythm: "calm", cinematicRecipeId: "reveal_ladder", copy: { title: "这不是猜测，这是原始纪录", card: "来源与时间都能核对", tag: "已查证", counter: "FILE 01", caption: "先看当时留下的第一份数据" } },
] as const;

function boundedDuration(start: number, requested: number, clipEnd: number, fps: number): number {
  return Math.max(1 / fps, Math.min(requested, Math.max(1 / fps, clipEnd - start)));
}

function graphicSeed(template: ShortFormTemplateDefinition, kind: MotionGraphicKind): Partial<MotionGraphic> {
  const { palette } = template;
  const identity = { presetId: `editkin.template/short/${template.id}/${kind}` };
  if (kind === "title") return { ...identity, x: 0.08, y: 0.1, width: 0.62, fontSize: 68, textColor: palette.title, backgroundColor: "#05080BCC", accentColor: palette.accent, animation: template.rhythm === "energetic" ? "pop" : "slide_up" };
  if (kind === "card") return { ...identity, x: 0.08, y: 0.68, width: 0.78, fontSize: 42, textColor: palette.text, backgroundColor: palette.surface, accentColor: palette.accent, animation: "slide_up" };
  if (kind === "tag") return { ...identity, x: 0.08, y: 0.28, width: 0.3, fontSize: 32, textColor: palette.text, backgroundColor: palette.accent, accentColor: palette.title, animation: "spring_soft" };
  return { ...identity, x: 0.76, y: 0.1, width: 0.16, fontSize: 60, textColor: palette.title, backgroundColor: palette.accent, accentColor: palette.surface, animation: "pop" };
}

function addTemplateGraphics(commands: EditorCommand[], template: ShortFormTemplateDefinition, identity: TemplateApplicationIdentity, firstStart: number, firstEnd: number, fps: number, idFactory: (prefix: string) => string): void {
  const specs: Array<{ kind: MotionGraphicKind; text: string; offset: number; duration: number }> = [
    { kind: "title", text: template.copy.title, offset: 0, duration: 2.8 },
    { kind: "tag", text: template.copy.tag, offset: 0.18, duration: 3.8 },
    { kind: "counter", text: template.copy.counter, offset: 0.72, duration: 2.4 },
    { kind: "card", text: template.copy.card, offset: 2.25, duration: 3.4 },
  ];
  for (const spec of specs) {
    const start = Math.min(firstEnd - 1 / fps, firstStart + spec.offset);
    const graphic = createMotionGraphic(idFactory(`template-${spec.kind}`), spec.kind, spec.text, start, boundedDuration(start, spec.duration, firstEnd, fps));
    commands.push({ type: "add_motion_graphic", graphic: { ...graphic, ...graphicSeed(template, spec.kind), templateOwner: templateElementOwner(identity, spec.kind) } });
  }
}

export function buildShortFormTemplateCommand(project: EditProject, templateId: string, idFactory: (prefix: string) => string): EditorCommand {
  const template = SHORT_FORM_TEMPLATES.find((item) => item.id === templateId);
  if (!template) throw new Error(`未知短影音模板：${templateId}`);
  const baseProject = templateApplicationBase(project);
  const visualTracks = baseProject.tracks.filter((track) => track.kind === "video");
  const visualClips = visualTracks.flatMap((track) => track.clips).sort((left, right) => left.timelineStart - right.timelineStart);
  if (!visualClips.length) throw new Error("请先加入至少一段视频或图片，再应用模板。");
  const identity: TemplateApplicationIdentity = {
    sessionId: idFactory("template-session"), templateId: template.id, templateName: template.name,
    format: "short", createdAt: new Date().toISOString(),
  };
  const captionStyle = captionStyleFromPreset(template.captionPresetId);
  const configurationCommands: EditorCommand[] = [
    { type: "set_editorial_profile", profile: template.profile },
    { type: "set_aesthetic_system", aestheticSystem: resolveAestheticSystem(template.profile, "shorts") },
    { type: "set_caption_style", patch: { ...captionStyle, color: template.palette.caption, backgroundColor: template.palette.captionBackground, outlineColor: "#05080B", translationColor: template.palette.caption } },
  ];
  for (const clip of visualClips) {
    configurationCommands.push({ type: "set_clip_creative", clipId: clip.id, patch: { lookPresetId: template.lookPresetId, effectPresetIds: [...template.effectPresetIds] } });
  }
  const first = visualClips[0];
  const tolerance = 0.5 / project.fps;
  for (const track of visualTracks) {
    const clips = [...track.clips].sort((left, right) => left.timelineStart - right.timelineStart);
    for (let index = 0; index < clips.length - 1; index += 1) {
      const current = clips[index];
      const next = clips[index + 1];
      if (Math.abs(current.timelineStart + current.duration - next.timelineStart) > tolerance) continue;
      const transition = { presetId: template.transitionPresetId, duration: Math.min(0.35, current.duration, next.duration) };
      configurationCommands.push(
        { type: "set_clip_creative", clipId: current.id, patch: { transitionOut: transition } },
        { type: "set_clip_creative", clipId: next.id, patch: { transitionIn: transition } },
      );
    }
  }
  const appliedProject = applyCommand(baseProject, { type: "batch", commands: configurationCommands });
  const commands: EditorCommand[] = [
    ...templateApplicationCleanupCommands(project),
    ...configurationCommands,
  ];
  const firstEnd = first.timelineStart + first.duration;
  if (!baseProject.captions.length) {
    const captionStart = Math.min(firstEnd - 1 / baseProject.fps, first.timelineStart + 0.45);
    commands.push({ type: "add_caption", caption: { id: idFactory("template-caption"), text: template.copy.caption, start: captionStart, duration: boundedDuration(captionStart, 2.4, firstEnd, baseProject.fps), templateOwner: templateElementOwner(identity, "demo_caption") } });
  }
  addTemplateGraphics(commands, template, identity, first.timelineStart, firstEnd, baseProject.fps, idFactory);
  commands.push({ type: "add_director_marker", marker: {
    id: idFactory("template-receipt"), time: first.timelineStart, title: `短影音模板 · ${template.name}`,
    note: `${SHORT_FORM_TEMPLATE_FEATURES.join("／")}皆为可编辑原生元素；${template.bestFor}。镜头路由 ${template.cinematicRecipeId} 必须先通过素材证据 gate，本次模板不会冒充已完成重剪。未复制第三方品牌资产。`, kind: "beat", status: "open", createdAt: identity.createdAt,
    templateOwner: templateElementOwner(identity, "template_receipt"),
  } });
  commands.push({ type: "set_template_application", application: createTemplateApplicationState(baseProject, appliedProject, identity, visualClips.map((clip) => clip.id)) });
  return { type: "batch", commands };
}
