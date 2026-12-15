import { useState } from "react";
import type { SemanticAutoEditStage } from "../desktop/useSemanticAutoEdit";
import "./agentPanelGuide.css";
import "./agentProgress.css";

interface AgentPanelProps {
  status: string;
  onSubmit: (instruction: string) => void;
  onSmartCut?: () => void;
  smartCutBusy?: boolean;
  onAutomaticCaptions?: (mode: "original" | "bilingual-en") => void;
  automaticCaptionsBusy?: boolean;
  onSceneSplit?: () => void;
  sceneSplitBusy?: boolean;
  onSemanticAutoEdit?: () => void;
  semanticAutoEditBusy?: boolean;
  semanticAutoEditStage?: SemanticAutoEditStage;
  onOpenAgentConnect?: () => void;
  /** Set when the runtime cannot run the local engines (browser build); the one-click actions are disabled with this reason. */
  unavailableReason?: string;
  hasMedia: boolean;
}

export function AgentPanel({ status, onSubmit, onSmartCut, smartCutBusy = false, onAutomaticCaptions, automaticCaptionsBusy = false, onSceneSplit, sceneSplitBusy = false, onSemanticAutoEdit, semanticAutoEditBusy = false, semanticAutoEditStage, onOpenAgentConnect, unavailableReason, hasMedia }: AgentPanelProps) {
  const [instruction, setInstruction] = useState("");
  const [captionMode, setCaptionMode] = useState<"original" | "bilingual-en">("original");
  const submit = () => {
    if (!instruction.trim()) return;
    onSubmit(instruction);
    setInstruction("");
  };
  return (
    <section className="agent-panel" aria-label="用一句话修改视频">
      <div className="agent-lead">
        <div className="agent-orb" aria-hidden="true"><span>2</span>✦</div>
        <div className="agent-copy">
          <div><strong>让 剪辑助手工具 自动剪</strong><span>完成后每一段都还能改</span></div>
          <p data-testid="agent-status" aria-live="polite">{status}</p>
        </div>
      </div>
      <div className="agent-primary-workbench">
        {onSemanticAutoEdit && <button type="button" className="semantic-edit-button auto-complete-button" onClick={onSemanticAutoEdit} disabled={semanticAutoEditBusy || !hasMedia || Boolean(unavailableReason)} title={unavailableReason} data-testid="semantic-edit-panel-button" data-stage={semanticAutoEditStage?.step} data-beginner-action="一键自动完成"><b>✦</b><span><strong>{semanticAutoEditStage?.title ?? (hasMedia ? "一键自动完成" : "请先加入你的视频")}</strong><small>{unavailableReason ?? semanticAutoEditStage?.detail ?? "分析画面与语音，自动处理停顿、场景、字幕、配乐、调色、转场与适合的效果"}</small></span><i>{semanticAutoEditStage ? `${semanticAutoEditStage.step} / 4` : hasMedia ? "开始 →" : "先做第 1 步"}</i></button>}
        <details className="agent-panel-disclosure" data-testid="agent-panel-disclosure">
          <summary>自订修改与更多功能</summary>
          <div className="agent-panel-disclosure-body">
            <div className="auto-edit-how" data-testid="auto-edit-how"><strong>操作顺序</strong><span className={hasMedia ? "done" : "current"}>1 加入视频</span><span>2 选片型</span><span>3 按下自动剪辑</span><i>本地原生 · 0 AI 额度</i></div>
            <div className="agent-input-row">
              <span className="agent-input-icon" aria-hidden="true">✦</span>
              <input
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") submit(); }}
                placeholder="例如：字幕放大、节奏再快一点"
                data-testid="agent-input"
                aria-label="剪辑指令"
              />
              <button type="button" onClick={submit} data-testid="agent-submit">应用修改</button>
            </div>
            <div className="agent-secondary-row">
              <details className="agent-tools">
                <summary>更多一键功能</summary>
                {unavailableReason && <p className="agent-unavailable-note" data-testid="agent-unavailable-note">{unavailableReason}</p>}
                <div className="automation-actions" aria-label="一键自动剪辑">
                  {onOpenAgentConnect && <button type="button" className="agent-long-source" onClick={onOpenAgentConnect} title="让你的 Codex／Claude 看懂一支长片，再拆成多个独立可编辑 Reels"><b>AI</b><span>长片拆多支 Reels</span></button>}
                  {onSmartCut && <button type="button" className="smart-cut-button" onClick={onSmartCut} disabled={smartCutBusy || !hasMedia || Boolean(unavailableReason)} title={unavailableReason ?? (hasMedia ? "自动找出并删除停顿" : "请先加入你的视频")} data-testid="smart-cut-button"><b aria-hidden="true">✂</b><span><strong>{smartCutBusy ? "分析中…" : "删掉停顿"}</strong><small>自动找出空白</small></span></button>}
                  {onAutomaticCaptions && <div className="automatic-caption-choice">
                    <label htmlFor="automatic-caption-mode">字幕类型</label>
                    <select id="automatic-caption-mode" value={captionMode} onChange={(event) => setCaptionMode(event.target.value as "original" | "bilingual-en")} disabled={automaticCaptionsBusy} data-testid="automatic-caption-mode">
                      <option value="original">原文本幕</option>
                      <option value="bilingual-en">原文＋英文双语</option>
                    </select>
                    <button type="button" className="automatic-caption-button" onClick={() => onAutomaticCaptions(captionMode)} disabled={automaticCaptionsBusy || !hasMedia || Boolean(unavailableReason)} title={unavailableReason ?? (hasMedia ? "把语音转成逐句可编辑字幕" : "请先加入你的视频")} data-testid="automatic-caption-button"><b aria-hidden="true">字</b><span><strong>{automaticCaptionsBusy ? "识别中…" : "加上字幕"}</strong><small>{captionMode === "bilingual-en" ? "本地识别＋英文翻译" : "本地把语音变文本"}</small></span></button>
                  </div>}
                  {onSceneSplit && <button type="button" className="scene-split-button" onClick={onSceneSplit} disabled={sceneSplitBusy || !hasMedia || Boolean(unavailableReason)} title={unavailableReason ?? (hasMedia ? "依画面变化自动分段" : "请先加入你的视频")} data-testid="scene-split-button"><b aria-hidden="true">▤</b><span><strong>{sceneSplitBusy ? "找场景…" : "依画面分段"}</strong><small>自动找镜头变化</small></span></button>}
                </div>
              </details>
              <span className="agent-safe-note">✓ 完成后仍能逐段修改、复原</span>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
