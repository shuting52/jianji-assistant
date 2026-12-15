import type { EditorialProfileId } from "../domain/types";

export type EditingRhythm = "calm" | "balanced" | "energetic";

export interface EditorialProfile {
  id: EditorialProfileId;
  label: string;
  shortLabel: string;
  description: string;
  rhythm?: EditingRhythm;
  targetBpm?: number;
  captionPresetId?: string;
  lookPresetId?: string;
  effectPresetIds?: string[];
  transitionPresetId?: string;
  visualPolicy: "content_adaptive" | "subject_first" | "speaker_director" | "no_face_documentary";
  promptHint: string;
}

export const EDITORIAL_PROFILES: readonly EditorialProfile[] = [
  { id: "auto", label: "让 剪辑助手工具 判断", shortLabel: "自动", description: "依画面、语音与节奏自动决定", visualPolicy: "content_adaptive", promptHint: "先识别题材，再依证据选择节奏与视觉。" },
  { id: "gaming", label: "游戏／实况", shortLabel: "游戏", description: "快节奏、强 Hook、反应与关键操作", rhythm: "energetic", targetBpm: 132, captionPresetId: "neon_signal", lookPresetId: "toy_arena_punch", effectPresetIds: ["scanline_focus"], transitionPresetId: "prism_flash_cut", visualPolicy: "subject_first", promptHint: "优先保留关键操作、失败反差、胜负转折与可理解的游戏状态。" },
  { id: "food", label: "美食／料理", shortLabel: "美食", description: "食物质感、步骤、反应与成品先行", rhythm: "balanced", targetBpm: 106, captionPresetId: "candy_ticket", lookPresetId: "food_warm_appetite", effectPresetIds: ["high_key_bloom"], transitionPresetId: "lens_blur_cut", visualPolicy: "subject_first", promptHint: "先兑现成品，再呈现材料、关键步骤、质地与真实反应。" },
  { id: "travel", label: "旅游／Vlog", shortLabel: "旅游", description: "地点、过程、体验与呼吸感", rhythm: "balanced", targetBpm: 98, captionPresetId: "editorial_serif", lookPresetId: "travel_airy_local", effectPresetIds: ["film_grain_soft"], transitionPresetId: "luma_fade", visualPolicy: "content_adaptive", promptHint: "以抵达、探索、发现、反思创建旅程；保留环境声与视觉呼吸。" },
  { id: "podcast_on_camera", label: "Podcast／访谈（人物）", shortLabel: "访谈", description: "框主持人与来宾，自动切近景与双格", rhythm: "calm", targetBpm: 92, captionPresetId: "clean_caption", lookPresetId: "podcast_skin_neutral", effectPresetIds: [], transitionPresetId: "luma_fade", visualPolicy: "speaker_director", promptHint: "保持对话自然，以 active speaker、双人反应、J/L cut、上下双格与可操作重点组织画面。" },
  { id: "podcast_no_face", label: "Podcast／访谈（不露脸）", shortLabel: "不露脸", description: "声音＋真证据＋B-roll＋图卡", rhythm: "calm", targetBpm: 88, captionPresetId: "clean_caption", lookPresetId: "clean_neutral", effectPresetIds: [], transitionPresetId: "luma_fade", visualPolicy: "no_face_documentary", promptHint: "禁止人脸替代物；依真来源→同题 B-roll→图解→字卡→clean hold 降级，证据不得由库存片冒充。" },
] as const;

export function editorialProfile(id: EditorialProfileId): EditorialProfile {
  return EDITORIAL_PROFILES.find((profile) => profile.id === id) ?? EDITORIAL_PROFILES[0];
}

export function compactEditorialProfile(id: EditorialProfileId) {
  const profile = editorialProfile(id);
  return { id: profile.id, visualPolicy: profile.visualPolicy, promptHint: profile.promptHint, targetBpm: profile.targetBpm };
}
