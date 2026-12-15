import { useState } from "react";
import { BULLET_TIME_CAPABILITIES, CINEMATIC_LANGUAGE_RECIPES, type BulletTimeCapability, type CinematicLanguageRecipe } from "../creative/cinematicLanguage";
import { LOOK_PRESETS, TRANSITION_PRESETS } from "../creative/corePack";
import "./cinematicLanguageExplorer.css";

export type CinematicExplorerGroup = "language" | "montage" | "bullet-time";

const RECIPE_DESCRIPTIONS: Record<CinematicLanguageRecipe["id"], string> = {
  spatial_orientation: "先交代空间，再接人物与细节，避免观众看不懂位置关系。",
  dialogue_flow: "以干净主音轨带出正反打、反应镜头与 J／L Cut 企划。",
  match_action_carry: "找出相同方向与动作，在动作中点安排接力剪接。",
  reveal_ladder: "从局部线索逐步揭示，最后才交代完整答案或产品。",
  semantic_punch_in: "只在真正的语意重点安排受限推近，并保护字幕安全区。",
  process_progress_result: "依问题、过程、修正与成果创建可跟踪的叙事顺序。",
  parallel_ab_montage: "把 A／B 两条故事线对位交错，最后回到可比较的结果。",
  rhythmic_crescendo: "镜头逐步缩短、保留一次停顿，再把成果落在节拍上。",
  beat_aligned_montage: "依镜头显着度与故事顺序选镜，裁切来源并把剪点对齐 caller 提供的节拍格。",
  multicam_performance: "同步多机位后，依句子、动作与反应安排镜头切换。",
  time_sculpt: "先检查帧率与运动质量，再规划变速、慢动作或定格。",
};

const REQUIREMENT_LABELS: Record<string, string> = {
  shot_scale_labels: "已识别远／中／近景",
  scene_boundaries: "已识别场景边界",
  speaker_turns: "已识别说话者轮替",
  clean_dialogue: "干净对话音轨",
  motion_vectors_or_track: "可用的动态跟踪或运动矢量",
  shot_handles: "镜头前后保留帧",
  detail_and_wide_shots: "同时具备细节与全景镜头",
  semantic_timestamps: "已标出语意重点时间",
  source_resolution_headroom: "来源分辨率可安全推近",
  semantic_segments: "已完成内容分段",
  two_semantic_groups: "两组可识别的 A／B 素材",
  shared_match_feature: "A／B 有可对位的动作或对象",
  enough_distinct_shots: "足够且不同的镜头",
  beat_grid_or_event_peaks: "节拍格或事件高峰",
  shot_evidence: "含显着度、故事顺序与来源范围的镜头证据",
  caller_beat_grid: "caller 提供且待验证的节拍格",
  two_or_more_synced_cameras: "至少两个已同步机位",
  frame_rate_metadata: "正确帧率信息",
  motion_quality_analysis: "动态质量分析",
  subject_matte: "主体遮罩",
  depth_map: "深度图",
  background_inpaint: "背景补全",
  bounded_camera_arc: "受限的环绕角度",
  camera_poses: "相机姿态",
  intrinsics: "镜头内参",
  dynamic_depth_or_3dgs: "动态深度或 3D Gaussian",
  temporal_occlusion_qa: "时序遮挡 QA",
  synchronized_cameras: "同步摄影机",
  intrinsics_extrinsics: "相机内／外参",
  lens_calibration: "镜头校正",
  timecode_or_genlock: "Timecode／Genlock",
  volumetric_reconstruction: "体积重建",
};

const BULLET_STATUS_LABELS: Record<BulletTimeCapability["status"], string> = {
  prototype: "原型规划",
  research: "研究中",
  capture_required: "需专用拍摄",
};

function requirementLabel(requirement: string): string {
  return REQUIREMENT_LABELS[requirement] ?? requirement.replaceAll("_", " ");
}

export function cinematicExplorerItems(group: CinematicExplorerGroup): readonly CinematicLanguageRecipe[] | readonly BulletTimeCapability[] {
  if (group === "bullet-time") return BULLET_TIME_CAPABILITIES;
  if (group === "montage") return CINEMATIC_LANGUAGE_RECIPES.filter((recipe) => recipe.family === "montage");
  return CINEMATIC_LANGUAGE_RECIPES.filter((recipe) => recipe.family !== "montage");
}

function RecipeCard({ recipe }: { recipe: CinematicLanguageRecipe }) {
  const fallback = recipe.fallbackId ? CINEMATIC_LANGUAGE_RECIPES.find((candidate) => candidate.id === recipe.fallbackId) : undefined;
  const compilable = recipe.executionStatus === "evidence_compilable";
  return <article className="cinematic-recipe-card" data-execution-status={recipe.executionStatus} data-compiler-tool={recipe.compilerTool}>
    <header><strong>{recipe.name}</strong><span className={`capability-state ${compilable ? "compilable" : "planning"}`}>{compilable ? "条件通过可编译" : "仅规划"}</span></header>
    <p>{RECIPE_DESCRIPTIONS[recipe.id]}</p>
    <div className="evidence-requirements"><b>{compilable ? "编译前要有素材证据" : "创建企划前要有素材证据"}</b><ul>{recipe.requirements.map((requirement) => <li key={requirement}>{requirementLabel(requirement)}</li>)}</ul></div>
    <footer>{compilable ? "只产生唯读 draft command；正式修改仍须走 Video Autopilot v4 audit → apply" : fallback ? `条件不足时改用「${fallback.name}」企划` : "条件不足就停止，不会自动乱剪"}</footer>
  </article>;
}

function BulletTimeCard({ capability }: { capability: BulletTimeCapability }) {
  return <article className="cinematic-recipe-card bullet-time-card" data-execution-status={capability.executionStatus}>
    <header><strong>{capability.name}</strong><span className="capability-state evidence">{BULLET_STATUS_LABELS[capability.status]}</span></header>
    <p>{capability.honestLabel}</p>
    <div className="evidence-requirements"><b>需要素材／拍摄证据</b><ul>{capability.requirements.map((requirement) => <li key={requirement}>{requirementLabel(requirement)}</li>)}</ul></div>
    <footer>当前只能创建企划，不会宣称已生成「{capability.forbiddenClaim}」</footer>
  </article>;
}

export function CinematicLanguageExplorer() {
  const [group, setGroup] = useState<CinematicExplorerGroup>("montage");
  const recipes = cinematicExplorerItems(group);
  const tabs: Array<{ id: CinematicExplorerGroup; label: string; count: number }> = [
    { id: "language", label: "镜头语言", count: cinematicExplorerItems("language").length },
    { id: "montage", label: "蒙太奇", count: cinematicExplorerItems("montage").length },
    { id: "bullet-time", label: "子弹时间", count: cinematicExplorerItems("bullet-time").length },
  ];

  return <section className="cinematic-language-explorer" aria-label="镜头语言与高级剪法" data-testid="cinematic-language-explorer">
    <header className="cinematic-explorer-heading">
      <div><strong>镜头语言与高级剪法</strong><small>先看懂能不能做，再让 Video Autopilot 创建剪辑企划</small></div>
      <span>{CINEMATIC_LANGUAGE_RECIPES.length} 套剪法</span>
    </header>
    <div className="execution-state-map" aria-label="能力状态说明">
      <div className="direct"><b>可直接应用</b><span>{LOOK_PRESETS.length} 款滤镜、上方 {TRANSITION_PRESETS.length} 款片段入／出场</span></div>
      <div className="planning"><b>仅规划</b><span>10 套镜头语言只创建方案，不冒充已重剪</span></div>
      <div className="compilable"><b>条件通过可编译</b><span>1 套节拍剪法需素材证据，且只产生 draft command</span></div>
    </div>
    <nav className="cinematic-explorer-tabs" role="tablist" aria-label="高级剪法分类">
      {tabs.map((tab) => <button type="button" role="tab" key={tab.id} aria-selected={group === tab.id} className={group === tab.id ? "active" : ""} onClick={() => setGroup(tab.id)}>{tab.label}<small>{tab.count}</small></button>)}
    </nav>
    <div className="cinematic-recipe-list" role="tabpanel" data-testid={`cinematic-group-${group}`}>
      {group === "bullet-time"
        ? (recipes as readonly BulletTimeCapability[]).map((capability) => <BulletTimeCard key={capability.id} capability={capability} />)
        : (recipes as readonly CinematicLanguageRecipe[]).map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} />)}
    </div>
  </section>;
}
