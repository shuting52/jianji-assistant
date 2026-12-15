import { useCallback } from "react";
import type { HaoDesktopApi } from "./types";
import type { AgentSetupResult } from "./types";
import type { AgentTarget } from "../application/agentSetup";

export function useDesktopActions(api: HaoDesktopApi | undefined, onStatus: (message: string) => void) {
  const connectAgent = useCallback(async (target: AgentTarget) => {
    if (!api) return undefined;
    try {
      const agentName = target === "codex" ? "Codex" : "Claude Code";
      onStatus(`请选择要授权给 ${agentName} 的工作文档夹；取消不会变更设置。`);
      const result = await api.copyAgentSetup(target);
      if (result.canceled) {
        onStatus(result.message ?? "已取消选择工作文档夹；没有变更 AI 设置。");
        return result;
      }
      onStatus(result.message ?? (result.status === "installed" && result.runtimeVerified
        ? `${agentName} 已设置最新版 Editkin MCP；打开新 session 后才能确认 Agent 连接。`
        : `已复制 ${agentName} 备援指令；只需贴到终端运行一次。`));
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法创建 Agent 串接设置";
      onStatus(message);
      return { canceled: false, target, status: "failed", health: "failed", message } satisfies AgentSetupResult;
    }
  }, [api, onStatus]);

  const checkForUpdates = useCallback(async () => {
    if (!api) return;
    try {
      onStatus("正在检查并验证更新…");
      const result = await api.checkForUpdates({ download: true });
      onStatus(result.message);
      if (result.status === "ready" && window.confirm(`${result.message}\n现在安装吗？`)) {
        const installed = await api.installUpdate();
        onStatus(installed.message);
      }
    } catch (error) {
      onStatus(error instanceof Error ? `更新检查失败：${error.message}` : "更新检查失败");
    }
  }, [api, onStatus]);

  return { connectAgent, checkForUpdates };
}
