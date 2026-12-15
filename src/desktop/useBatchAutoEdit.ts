import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BatchAutoEditSession, HaoDesktopApi, OpenProjectResult } from "./types";
import type { EditorialProfileId } from "../domain/types";
import type { ProjectSession } from "../application/projectSession";

interface UseBatchAutoEditOptions {
  api?: HaoDesktopApi;
  projectSession: ProjectSession;
  onOpenProject: (opened: OpenProjectResult) => void;
  onStatus: (message: string) => void;
}

export function useBatchAutoEdit({ api, projectSession, onOpenProject, onStatus }: UseBatchAutoEditOptions) {
  const [session, setSession] = useState<BatchAutoEditSession>();
  const [show, setShow] = useState(false);
  const processing = useRef(false);
  const opening = useRef(false);

  const runQueue = useCallback(async (initial: BatchAutoEditSession, onlyJobId?: string) => {
    if (!api || processing.current) return;
    processing.current = true;
    let current = initial;
    try {
      const candidates = onlyJobId
        ? current.jobs.filter((job) => job.id === onlyJobId)
        : current.jobs.filter((job) => job.status === "queued");
      for (const candidate of candidates) {
        onStatus(`批量自动剪辑 ${candidate.sourceName}：正在本地分析、配乐并输出…`);
        try {
          current = (await api.runBatchAutoEditItem(current.id, candidate.id)).session;
          setSession(current);
        } catch (error) {
          onStatus(error instanceof Error ? `批量项目失败：${error.message}` : "批量项目失败");
          const refreshed = await api.getBatchSession();
          if (refreshed.session) {
            current = refreshed.session;
            setSession(current);
          }
        }
      }
      const completed = current.jobs.filter((job) => job.status === "completed").length;
      const failed = current.jobs.filter((job) => job.status === "failed").length;
      onStatus(`批量处理完成：${completed} 支成片可继续编辑${failed ? ` · ${failed} 支可个别重试` : ""}。`);
    } finally {
      processing.current = false;
    }
  }, [api, onStatus]);

  useEffect(() => {
    let active = true;
    if (!api) return;
    void api.getBatchSession().then(({ session: restored }) => {
      if (!active || !restored) return;
      setSession(restored);
      if (restored.jobs.some((job) => job.status === "queued" || job.status === "running")) {
        setShow(true);
        void runQueue(restored);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [api, runQueue]);

  const start = useCallback(async (editorialProfile: EditorialProfileId) => {
    if (!api || processing.current) return;
    try {
      const picked = await api.pickBatchMedia(editorialProfile);
      if (picked.canceled || !picked.session) return;
      setSession(picked.session);
      setShow(true);
      onStatus(`已创建 ${picked.session.jobs.length} 个独立批量工作；原始视频保持唯读。`);
      await runQueue(picked.session);
    } catch (error) {
      onStatus(error instanceof Error ? error.message : "无法创建批量自动剪辑工作");
    }
  }, [api, onStatus, runQueue]);

  const retry = useCallback(async (jobId: string) => {
    if (!session) return;
    await runQueue(session, jobId);
  }, [runQueue, session]);

  const openProject = useCallback(async (jobId: string) => {
    if (!api || !session || opening.current) return;
    opening.current = true;
    const started = projectSession.getSnapshot();
    try {
      if (started.dirty && !window.confirm("当前项目有尚未保存的修改。要放弃修改并打开批量成片吗？")) return;
      if (!projectSession.isCurrentSession(started.sessionId)) return;
      const opened = await api.openBatchProject(session.id, jobId);
      if (!projectSession.isCurrentSession(started.sessionId) || opened.canceled || !opened.project) return;
      const current = projectSession.getSnapshot();
      // Saving only changes metadata; only new content needs renewed consent.
      if (current.dirty && current.contentOwner !== started.contentOwner
        && !window.confirm("打开批量成片期间，项目又有新的未保存修改。确定要放弃这些修改并打开吗？")) return;
      if (!projectSession.isCurrentSession(started.sessionId)) return;
      onOpenProject(opened);
      setShow(false);
      onStatus(`已打开批量成片的可编辑时间轴：${opened.path}`);
    } catch (error) {
      if (projectSession.isCurrentSession(started.sessionId)) {
        onStatus(error instanceof Error ? error.message : typeof error === "string" && error.trim() ? error : "无法打开批量项目");
      }
    } finally {
      opening.current = false;
    }
  }, [api, onOpenProject, onStatus, projectSession, session]);

  const summary = useMemo(() => session ? {
    total: session.jobs.length,
    completed: session.jobs.filter((job) => job.status === "completed").length,
    failed: session.jobs.filter((job) => job.status === "failed").length,
    running: session.jobs.some((job) => job.status === "running" || job.status === "queued"),
  } : undefined, [session]);

  return { session, summary, show, setShow, start, retry, openProject };
}
