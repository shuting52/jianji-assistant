import { findCaption, findClip, findTrack } from "./editGraph";
import type { EditorCommand } from "./commands";
import type { EditProject } from "./types";

export interface AgentContext {
  selectedClipId?: string;
  selectedCaptionId?: string;
  playhead: number;
}

export interface AgentPlan {
  message: string;
  command: EditorCommand;
}

export function isSmartCutInstruction(instruction: string): boolean {
  const text = instruction.trim();
  if (/(智能粗剪|自动粗剪|remove silence|smart cut)/i.test(text)) return true;
  return /(停顿|沉默|空白)/i.test(text) && /(自动|去掉|删|移除|清掉)/i.test(text);
}

export function isAutomaticCaptionInstruction(instruction: string): boolean {
  return /(自动字幕|语音转字幕|识别字幕|双语字幕|中英字幕|auto(?:matic)? captions?|bilingual captions?|transcribe)/i.test(instruction.trim());
}

export function isSceneSplitInstruction(instruction: string): boolean {
  return /(自动分镜|场景切分|镜头切分|scene (?:split|detect)|detect scenes?)/i.test(instruction.trim());
}

export function isSemanticAutoEditInstruction(instruction: string): boolean {
  return /(智能成片|自动成片|一键成片|重点剪辑|精华剪辑|highlight (?:edit|cut)|auto(?:matic)? edit)/i.test(instruction.trim());
}

function selected(project: EditProject, context: AgentContext): string {
  if (!context.selectedClipId) throw new Error("请先在 Timeline 选一个片段");
  findClip(project, context.selectedClipId);
  return context.selectedClipId;
}

function firstNumber(text: string): number | undefined {
  const match = text.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : undefined;
}

export function compileAgentInstruction(
  project: EditProject,
  instruction: string,
  context: AgentContext,
  newId = `clip-agent-${Date.now()}`,
): AgentPlan {
  const text = instruction.trim().toLowerCase();
  if (!text) throw new Error("请输入想修改的内容");

  if (/(undo|复原|回上一步)/i.test(text)) {
    throw new Error("UNDO_SIGNAL");
  }
  if (/(redo|重做)/i.test(text)) {
    throw new Error("REDO_SIGNAL");
  }
  if (/(压紧|移除空隙|删除空隙|compact)/i.test(text)) {
    const clipId = selected(project, context);
    const trackId = findClip(project, clipId).trackId;
    findTrack(project, trackId);
    return { message: "已把选择轨道的片段压紧。", command: { type: "compact_track", trackId } };
  }
  if (/(加字幕|添加字幕|add caption)/i.test(text)) {
    const match = instruction.match(/(?:字幕|caption)\s*[:：]\s*(.+)$/i);
    const captionText = match?.[1]?.trim();
    if (!captionText) throw new Error("请用「在 3 秒加字幕：字幕内容」告诉我文本");
    const start = firstNumber(text) ?? context.playhead;
    return {
      message: `已在 ${start.toFixed(2)} 秒加入字幕。`,
      command: { type: "add_caption", caption: { id: newId.replace(/^clip/, "caption"), text: captionText, start, duration: 3 } },
    };
  }
  if (/(字幕改成|修改字幕|caption to)/i.test(text)) {
    if (!context.selectedCaptionId) throw new Error("请先在 Timeline 选一段字幕");
    findCaption(project, context.selectedCaptionId);
    const match = instruction.match(/(?:改成|to)\s*[:：]?\s*(.+)$/i);
    if (!match?.[1]?.trim()) throw new Error("请告诉我要改成什么文本");
    return {
      message: "已修改选择字幕。",
      command: { type: "update_caption", captionId: context.selectedCaptionId, patch: { text: match[1].trim() } },
    };
  }
  if (/(删除选择|删掉选择|delete selected)/i.test(text)) {
    if (context.selectedCaptionId) {
      findCaption(project, context.selectedCaptionId);
      return { message: "已删除选择字幕。", command: { type: "delete_caption", captionId: context.selectedCaptionId } };
    }
    const clipId = selected(project, context);
    return { message: "已删除选择片段并自动补上空隙。", command: { type: "ripple_delete_clip", clipId } };
  }
  if (/(删掉前|删除前|trim first)/i.test(text)) {
    const seconds = firstNumber(text);
    if (!seconds) throw new Error("请告诉我要裁掉前几秒");
    const clipId = selected(project, context);
    return {
      message: `已裁掉选择片段开头 ${seconds} 秒。`,
      command: { type: "trim_clip_start", clipId, seconds },
    };
  }
  if (/(删掉后|删除后|裁掉后|trim last)/i.test(text)) {
    const seconds = firstNumber(text);
    if (!seconds) throw new Error("请告诉我要裁掉片尾几秒");
    const clipId = selected(project, context);
    return {
      message: `已裁掉选择片段结尾 ${seconds} 秒。`,
      command: { type: "trim_clip_end", clipId, seconds },
    };
  }
  if (/(音量|volume)/i.test(text)) {
    const percent = firstNumber(text);
    if (percent === undefined) throw new Error("请用百分比告诉我音量，例如：音量 80%");
    const clipId = selected(project, context);
    return {
      message: `已把选择片段音量设为 ${percent}%。`,
      command: { type: "set_clip_volume", clipId, volume: percent / 100 },
    };
  }
  if (/(移到|move)/i.test(text)) {
    const timelineStart = firstNumber(text);
    if (timelineStart === undefined) throw new Error("请告诉我要移到第几秒");
    const clipId = selected(project, context);
    return {
      message: `已把选择片段移到 ${timelineStart} 秒。`,
      command: { type: "move_clip", clipId, timelineStart },
    };
  }
  if (/(切开|分割|split)/i.test(text)) {
    const statedTime = firstNumber(text);
    const at = statedTime ?? context.playhead;
    const clipId = selected(project, context);
    return {
      message: `已在 ${at.toFixed(2)} 秒分割选择片段。`,
      command: { type: "split_clip", clipId, at, newClipId: newId },
    };
  }

  throw new Error("当前可理解：在 5 秒切开、在 3 秒加字幕：内容、字幕改成内容、删掉前／后 2 秒、音量 80%、删除选择、移到 3 秒、压紧空隙、复原。");
}
