import { useRef, useState } from "react";
import type { HaoDesktopApi } from "./types";
import type { EditorCommand } from "../domain/commands";
import type { EditProject, TimelineClip } from "../domain/types";
import { buildAutomaticCaptionCommand } from "../application/automaticCaptionCommands";
import type { ProjectSession } from "../application/projectSession";
import { acceptProjectTask } from "../application/projectTask";

interface UseAutomaticCaptionsOptions {
  api?: HaoDesktopApi;
  project: EditProject;
  projectSession: ProjectSession;
  selectedClip?: TimelineClip;
  onCommand: (command: EditorCommand, message: string) => void;
  onStatus: (message: string) => void;
}

export function useAutomaticCaptions({ api, project, projectSession, selectedClip, onCommand, onStatus }: UseAutomaticCaptionsOptions) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const run = async (mode: "original" | "bilingual-en" = "original") => {
    if (pending.current) return;
    const task = projectSession.beginTask(project);
    const current = () => acceptProjectTask(task, onStatus, "自动字幕");
    if (!current()) return;
    if (!api) return onStatus("自动字幕需要桌面版的本地 FFmpeg／whisper.cpp 引擎。");
    if (!selectedClip) return onStatus("请先选一段有人声的视频或声音片段。");
    const asset = project.assets.find((item) => item.id === selectedClip.assetId);
    if (!asset || asset.kind === "image") return onStatus("自动字幕只支持含声音的视频或音频。");
    pending.current = true;
    try {
      setBusy(true);
      onStatus(mode === "bilingual-en"
        ? "正在本地识别原文并翻成英文；两行都会放进 Timeline，完成后可逐句修改…"
        : "正在本地产生字幕；第一次会下载并验证约 190 MB 的多语 Whisper 模型，素材不会上传…");
      const result = await api.automaticCaptionMedia({
        sourcePath: asset.uri,
        sourceStart: selectedClip.sourceStart,
        duration: selectedClip.duration,
        sourceSha256: asset.derivatives?.sourceSha256,
        language: "auto",
        translationTarget: mode === "bilingual-en" ? "en" : undefined,
      });
      if (!current()) return;
      const planned = buildAutomaticCaptionCommand(project, selectedClip, result);
      const source = result.cacheHit ? "缓存" : `${result.acceleration.toUpperCase()} · 本地 whisper.cpp`;
      const download = result.modelDownloaded ? " · 模型已验证安装" : "";
      const bilingual = result.translationTarget ? " · 原文＋英文双行可编辑" : "";
      if (!current()) return;
      onCommand(planned.command, `自动字幕完成：${planned.added} 句${planned.replaced ? ` · 取代 ${planned.replaced} 句旧字幕` : ""}${bilingual} · ${source}${download}`);
    } catch (error) {
      if (!current()) return;
      onStatus(error instanceof Error ? `自动字幕失败：${error.message}` : "自动字幕失败");
    } finally { pending.current = false; setBusy(false); }
  };
  return { busy, run };
}
