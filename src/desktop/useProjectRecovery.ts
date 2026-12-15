import { useEffect, useRef, useState } from "react";
import type { EditProject } from "../domain/types";
import type { HaoDesktopApi } from "./types";
import { createRecoveryQueue } from "./recoveryQueue";

export function preventDirtyProjectUnload(event: Pick<BeforeUnloadEvent, "preventDefault" | "returnValue">, dirty: boolean): boolean {
  if (!dirty) return false;
  event.preventDefault();
  event.returnValue = "";
  return true;
}

export type RecoveryState = "idle" | "waiting" | "saving" | "saved" | "error";
export const RECOVERY_AUTOSAVE_DELAY_MS = 500;

export function recoveryFailureMessage(error: unknown, prefix: string): string {
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return detail.trim() ? `${prefix}：${detail}` : `${prefix}；请立即手动保存`;
}

interface ProjectRecoveryOptions {
  api?: HaoDesktopApi;
  project: EditProject;
  projectPath?: string;
  cleanUpdatedAt: string;
  dirty: boolean;
  recoveryOwner: object;
  isRecoveryOwnerCurrent: (owner: object) => boolean;
  onRestore: (project: EditProject, projectPath: string | undefined, cleanUpdatedAt: string, runtimeUrls: Record<string, string>) => void;
  onStatus: (message: string) => void;
}

export function useProjectRecovery({ api, project, projectPath, cleanUpdatedAt, dirty, recoveryOwner, isRecoveryOwnerCurrent, onRestore, onStatus }: ProjectRecoveryOptions) {
  const [ready, setReady] = useState(!api);
  const [state, setState] = useState<RecoveryState>("idle");
  const [queue] = useState(createRecoveryQueue);
  const autosaveReadyPass = useRef(false);
  const initializing = useRef(Boolean(api));
  const onRestoreRef = useRef(onRestore);
  const onStatusRef = useRef(onStatus);
  onRestoreRef.current = onRestore;
  onStatusRef.current = onStatus;

  useEffect(() => {
    if (!api) return;
    let canceled = false;
    initializing.current = true;
    setReady(false);
    const token = queue.invalidate();
    const owner = recoveryOwner;
    const current = () => !canceled && isRecoveryOwnerCurrent(owner);
    const clearInitialRecovery = () => queue.enqueue(token, () => api.clearRecovery(), current);
    void api.loadRecovery().then(async (result) => {
      if (!current()) return;
      if (!result.found) {
        if (result.reason !== "missing") {
          if (await clearInitialRecovery()) onStatusRef.current(result.reason === "stale" ? "已清除超过 30 天的自动复原数据。" : "侦测到损坏的自动复原数据，已安全清除。正常项目档不受影响。");
        }
        return;
      }
      const savedAt = new Date(result.snapshot.savedAt).toLocaleString();
      const integrationAutoRestore = await api.integrationSmokeEnabled?.().catch(() => false) ?? false;
      if (!current()) return;
      if (!integrationAutoRestore && !window.confirm(`Editkin 找到 ${savedAt} 的未保存修改。\n要恢复这次工作吗？`)) {
        await clearInitialRecovery();
        return;
      }
      let runtimeUrls: Record<string, string> = {};
      try { runtimeUrls = await api.previewUrls(result.snapshot.project.assets); }
      catch { /* missing media stays visible in the graph and can be relinked later */ }
      if (current()) {
        onRestoreRef.current(result.snapshot.project, result.snapshot.projectPath, result.snapshot.cleanUpdatedAt, runtimeUrls);
        onStatusRef.current(result.source === "previous" ? "主要复原数据损坏，已从上一个有效 autosave 恢复。请保存项目。" : "已恢复未保存的工作。请确认后保存项目。");
      }
    }).catch((error) => {
      if (current()) onStatusRef.current(recoveryFailureMessage(error, "读取自动复原数据失败"));
    }).finally(() => { if (!canceled) { initializing.current = false; setReady(true); } });
    return () => { canceled = true; queue.invalidate(); };
    // Owner changes must invalidate old work, never restart startup restoration.
  }, [api, queue, isRecoveryOwnerCurrent]);

  useEffect(() => {
    if (!api || !ready || initializing.current) return;
    const initialReadyPass = !autosaveReadyPass.current;
    autosaveReadyPass.current = true;
    const currentGeneration = queue.invalidate();
    const owner = recoveryOwner;
    const current = () => queue.current() === currentGeneration && isRecoveryOwnerCurrent(owner);
    if (!dirty) {
      if (initialReadyPass) {
        setState("idle");
        return;
      }
      void queue.enqueue(currentGeneration, () => api.clearRecovery(), current).then((applied) => {
        if (applied) setState("idle");
      }).catch((error) => {
        if (current()) { setState("error"); onStatusRef.current(recoveryFailureMessage(error, "清理已保存项目的复原数据失败")); }
      });
      return;
    }
    setState("waiting");
    const timer = window.setTimeout(() => {
      if (!current()) return;
      setState("saving");
      void queue.enqueue(currentGeneration, () => api.saveRecovery(project, projectPath, cleanUpdatedAt), current).then((applied) => {
        if (applied) setState("saved");
      }).catch((error) => {
        if (current()) {
          setState("error");
          onStatusRef.current(recoveryFailureMessage(error, "Autosave 失败"));
        }
      });
    }, RECOVERY_AUTOSAVE_DELAY_MS);
    return () => { window.clearTimeout(timer); queue.invalidate(); };
  }, [api, cleanUpdatedAt, dirty, queue, project, projectPath, ready, recoveryOwner, isRecoveryOwnerCurrent]);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      preventDirtyProjectUnload(event, dirty);
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  useEffect(() => {
    document.title = `${dirty ? "● " : ""}${project.name} — 剪辑助手工具`;
  }, [dirty, project.name]);

  return { dirty, ready, recoveryState: state };
}
