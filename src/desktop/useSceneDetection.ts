import { useRef, useState } from "react";
import { buildSceneSplitCommand } from "../application/sceneSplitCommands";
import type { EditorCommand } from "../domain/commands";
import type { EditProject, TimelineClip } from "../domain/types";
import type { HaoDesktopApi } from "./types";
import type { ProjectSession } from "../application/projectSession";
import { acceptProjectTask } from "../application/projectTask";

interface UseSceneDetectionOptions {
  api?: HaoDesktopApi;
  project: EditProject;
  projectSession: ProjectSession;
  selectedClip?: TimelineClip;
  onCommand: (command: EditorCommand, message: string) => void;
  onStatus: (message: string) => void;
}

export function useSceneDetection({ api, project, projectSession, selectedClip, onCommand, onStatus }: UseSceneDetectionOptions) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const run = async () => {
    if (pending.current) return;
    const task = projectSession.beginTask(project);
    const current = () => acceptProjectTask(task, onStatus, "自动分镜");
    if (!current()) return;
    if (!api) return onStatus("自动分镜需要桌面版的本地 FFmpeg scdet 引擎。");
    if (!selectedClip) return onStatus("请先选一段要自动分镜的视频。");
    const asset = project.assets.find((item) => item.id === selectedClip.assetId);
    if (!asset || asset.kind !== "video") return onStatus("自动分镜只支持视频片段。");
    pending.current = true;
    try {
      setBusy(true);
      onStatus("正在本地寻找镜头切换；素材不会上传…");
      const result = await api.detectScenes({
        sourcePath: asset.uri,
        sourceStart: selectedClip.sourceStart,
        duration: selectedClip.duration,
        fps: project.fps,
        sourceSha256: asset.derivatives?.sourceSha256,
      });
      if (!current()) return;
      if (!result.cuts.length) return onStatus("这段视频没有侦测到明确硬切点，Timeline 保持原样。");
      const planned = buildSceneSplitCommand(project, selectedClip, result.cuts);
      if (!current()) return;
      onCommand(planned.command, `自动分镜完成：切成 ${planned.splitCount + 1} 个镜头 · ${result.cacheHit ? "缓存" : result.engine}`);
    } catch (error) {
      if (!current()) return;
      onStatus(error instanceof Error ? `自动分镜失败：${error.message}` : "自动分镜失败");
    } finally { pending.current = false; setBusy(false); }
  };
  return { busy, run };
}
