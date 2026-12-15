import type { Dispatch, SetStateAction } from "react";
import { resolveAestheticSystem } from "./editkinAesthetic";
import type { HaoDesktopApi, OpenProjectResult } from "../desktop/types";
import { createEmptyProject } from "../domain/editGraph";
import type { ProjectSession } from "./projectSession";
import type { TrackingMode } from "../ui/editorShellTypes";

export interface AppProjectFileActionsInput {
  api?: HaoDesktopApi;
  session: ProjectSession;
  loadOpenedProject: (opened: OpenProjectResult) => void;
  setRuntimeUrls: Dispatch<SetStateAction<Record<string, string>>>;
  setSelectedClipId: Dispatch<SetStateAction<string | undefined>>;
  setSelectedCaptionId: Dispatch<SetStateAction<string | undefined>>;
  setPlayhead: Dispatch<SetStateAction<number>>;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setTrackingMode: Dispatch<SetStateAction<TrackingMode | undefined>>;
  setTrackingSelection: Dispatch<SetStateAction<undefined | { x: number; y: number; width: number; height: number }>>;
  setStatus: Dispatch<SetStateAction<string>>;
}

export function createAppProjectFileActions(input: AppProjectFileActionsInput) {
  const newProject = () => {
    if (input.session.getSnapshot().dirty && !window.confirm("创建新项目会舍弃当前尚未保存的修改。要继续吗？")) return;
    const next = createEmptyProject();
    next.aestheticSystem = resolveAestheticSystem("auto", "longform");
    input.session.replaceProject(next);
    input.setRuntimeUrls({});
    input.setSelectedClipId(undefined);
    input.setSelectedCaptionId(undefined);
    input.setPlayhead(0);
    input.setPlaying(false);
    input.setTrackingMode(undefined);
    input.setTrackingSelection(undefined);
    input.setStatus("新项目已创建。先导入视频、声音或图片吧。");
  };
  const openProject = async () => {
    if (!input.api) return;
    const started = input.session.getSnapshot();
    if (started.dirty && !window.confirm("打开其他项目会舍弃当前尚未保存的修改。要继续吗？")) return;
    try {
      const opened = await input.api.openProject();
      if (!input.session.isCurrentSession(started.sessionId)) return;
      if (opened.canceled || !opened.project) return;
      const current = input.session.getSnapshot();
      if (current.dirty && current.history.present !== started.history.present
        && !window.confirm("选择文档期间又有新的修改。确定舍弃这些修改并打开其他项目吗？")) return;
      input.loadOpenedProject(opened);
      input.setStatus(`已打开 ${opened.path}`);
    } catch (error) {
      if (input.session.isCurrentSession(started.sessionId)) input.setStatus(fileActionError(error, "无法打开项目"));
    }
  };
  const saveProject = async (saveAs = false) => {
    if (!input.api) return;
    const request = input.session.beginSave(saveAs);
    if (!request) {
      input.setStatus("上一版仍在保存；你可以继续编辑，完成后请再保存当前修改。");
      return;
    }
    try {
      input.setStatus("正在保存送出时的版本；你可以继续编辑。");
      const saved = await input.api.saveProject(request.project, request.projectPath, request.saveAs);
      if (!input.session.isCurrentSession(request.sessionId)) return;
      if (saved.canceled) return input.setStatus("已取消保存，修改仍保留。");
      if (!input.session.completeSave(request, saved)) return;
      input.setStatus(input.session.getSnapshot().dirty
        ? `已保存送出时的版本：${saved.path}；后续修改已保留，尚未保存。`
        : `项目已保存：${saved.path}`);
    } catch (error) {
      if (input.session.isCurrentSession(request.sessionId)) input.setStatus(fileActionError(error, "无法保存项目"));
    } finally {
      input.session.finishSave(request);
    }
  };
  return { newProject, openProject, saveProject };
}

function fileActionError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : typeof error === "string" && error.trim() ? error : fallback;
}
