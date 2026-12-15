import { useEffect, useState } from "react";
import { EDITKIN_AGENT_STARTER_PROMPT, type AgentTarget } from "../application/agentSetup";
import type { AgentSetupResult } from "../desktop/types";
import "./agentConnectModal.css";

interface AgentConnectModalProps {
  onClose: () => void;
  onConnect: (target: AgentTarget) => Promise<AgentSetupResult | undefined>;
}

const AGENT_NAME: Record<AgentTarget, string> = { codex: "Codex", claude: "Claude Code" };

export function AgentConnectModal({ onClose, onConnect }: AgentConnectModalProps) {
  const [busyTarget, setBusyTarget] = useState<AgentTarget>();
  const [result, setResult] = useState<AgentSetupResult>();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape" && !busyTarget) onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [busyTarget, onClose]);

  const connect = async (target: AgentTarget) => {
    setBusyTarget(target);
    setResult(undefined);
    setCopied(false);
    setCopyFailed(false);
    const nextResult = await onConnect(target);
    setResult(nextResult?.canceled ? undefined : nextResult);
    setBusyTarget(undefined);
  };

  const copyStarterPrompt = async () => {
    const prompt = result?.starterPrompt ?? EDITKIN_AGENT_STARTER_PROMPT;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = prompt;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.append(textarea);
      textarea.select();
      const copiedByFallback = document.execCommand("copy");
      textarea.remove();
      setCopied(copiedByFallback);
      setCopyFailed(!copiedByFallback);
    }
  };

  const setupVerified = (result?.status === "installed" || result?.status === "already_configured")
    && result.runtimeVerified === true;
  const connected = setupVerified && result.health === "connected";
  const manual = result?.status === "command_copied";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busyTarget) onClose(); }}>
      <section className="agent-connect-modal" role="dialog" aria-modal="true" aria-labelledby="agent-connect-title" data-testid="agent-connect-modal">
        <button type="button" className="modal-close" onClick={onClose} disabled={Boolean(busyTarget)} aria-label="关闭">×</button>

        {!busyTarget && !result && <>
          <span className="agent-connect-kicker">EDITKIN × YOUR AI</span>
          <h2 id="agent-connect-title">连上你已经在用的 AI</h2>
          <p className="agent-connect-lead">不用申请 API key，也不会读取或保存登录数据。剪辑助手工具 只把本地剪辑工具接进你自己的 Codex／Claude Code session。</p>
          <div className="agent-choice-grid">
            <button type="button" onClick={() => void connect("codex")} data-testid="connect-codex-button">
              <span className="agent-choice-icon codex">⌘</span><strong>连接 Codex</strong><small>沿用 Codex 登录与订阅额度</small><em>一键设置 →</em>
            </button>
            <button type="button" onClick={() => void connect("claude")} data-testid="connect-claude-button">
              <span className="agent-choice-icon claude">◆</span><strong>连接 Claude Code</strong><small>沿用 Claude Code 登录与订阅额度</small><em>一键设置 →</em>
            </button>
          </div>
          <p className="agent-workspace-note">按下后，请选择要授权给 AI 的工作文档夹。项目与素材需在这个范围内；每次都可重新选择，取消不会变更设置。</p>
          <div className="agent-trust-row"><span>✓ 素材留在本地</span><span>✓ 不保存密钥</span><span>✓ 可随时移除 editkin MCP</span></div>
          <p className="agent-connect-note">连上后，AI 负责看懂题材与规划；剪辑助手工具 在本地运行剪辑、字幕、音乐、效果与可编辑 Timeline。</p>
        </>}

        {busyTarget && <div className="agent-connect-progress" aria-live="polite">
          <span className="agent-connect-spinner" aria-hidden="true" />
          <h2 id="agent-connect-title">正在连接 {AGENT_NAME[busyTarget]}</h2>
          <ol><li className="active">选择要授权给 AI 的工作文档夹</li><li>验证 剪辑助手工具 本地 MCP 并设置 {AGENT_NAME[busyTarget]}</li><li>读回设置并确认可用</li></ol>
          <small>完成文档夹选择后才会开始设置；可以取消，不会要求 API key。</small>
        </div>}

        {!busyTarget && result && <div className={`agent-connect-result ${setupVerified ? "success" : manual ? "manual" : "failed"}`} aria-live="polite">
          <span className="agent-result-icon" aria-hidden="true">{setupVerified ? "✓" : manual ? "!" : "×"}</span>
          <span className="agent-connect-kicker">{connected ? "CONNECTION VERIFIED" : setupVerified ? "CURRENT MCP VERIFIED" : manual ? "MANUAL SETUP" : "NEEDS ATTENTION"}</span>
          <h2 id="agent-connect-title">{connected ? `${AGENT_NAME[result.target ?? "codex"]} 已连上最新版` : setupVerified ? `${AGENT_NAME[result.target ?? "codex"]} 已设置最新版 MCP` : manual ? "需要手动完成连接" : "这次没有连成功"}</h2>
          <p className="agent-connect-lead">{result.message}</p>
          {result.verification && <div className="agent-verification"><i />{result.verification}</div>}
          {setupVerified && <>
            <ol className="agent-next-steps">
              <li><b>1</b><span>重新打开 {AGENT_NAME[result.target ?? "codex"]}，或创建新 session</span></li>
              <li><b>2</b><span>粘贴下面这句，AI 就会自己启动完整流程</span></li>
            </ol>
            <div className="agent-starter-prompt">{result.starterPrompt ?? EDITKIN_AGENT_STARTER_PROMPT}</div>
            <button type="button" className="agent-primary-action" onClick={() => void copyStarterPrompt()} data-testid="copy-agent-starter-prompt">{copied ? "✓ 开工指令已复制" : "复制开工指令"}</button>
            {copyFailed && <small className="agent-copy-failed">系统不允许自动复制，请在上方文本框手动选择。</small>}
          </>}
          {!setupVerified && <>
            <ol className="agent-repair-steps">{(result.repairSteps ?? ["打开终端机", "粘贴已复制的安全设置指令并按 Enter", "重新打开 AI session，输入 /mcp 确认 editkin"]).map((step) => <li key={step}>{step}</li>)}</ol>
            {manual && <button type="button" className="agent-primary-action" onClick={() => result.target && void connect(result.target)}>完成后重新检查</button>}
          </>}
          <button type="button" className="agent-secondary-action" onClick={() => { setResult(undefined); setCopied(false); setCopyFailed(false); }}>{setupVerified ? "连接另一个 AI" : "返回重试"}</button>
        </div>}
      </section>
    </div>
  );
}
