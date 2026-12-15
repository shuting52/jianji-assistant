import type { BatchAutoEditSession } from "../desktop/types";
import "./batchAutoEdit.css";

interface BatchAutoEditPanelProps {
  session: BatchAutoEditSession;
  onClose: () => void;
  onRetry: (jobId: string) => void;
  onOpenProject: (jobId: string) => void;
}

const STATUS_LABEL = {
  queued: "等待中",
  running: "本地粗剪中",
  completed: "粗剪完成，待审片",
  failed: "需要重试",
} as const;

export function BatchAutoEditPanel({ session, onClose, onRetry, onOpenProject }: BatchAutoEditPanelProps) {
  const completed = session.jobs.filter((job) => job.status === "completed").length;
  return (
    <div className="modal-backdrop batch-backdrop" role="presentation">
      <section className="batch-panel" role="dialog" aria-modal="true" aria-labelledby="batch-title" data-testid="batch-auto-edit-panel">
        <header className="batch-header">
          <div>
            <span className="eyebrow">本地批量粗剪</span>
            <h2 id="batch-title">先整理素材，再逐支精修</h2>
            <p>{completed}/{session.jobs.length} 支完成 · 每支都有 MP4、可编辑项目与处理收据</p>
          </div>
          <button type="button" className="round-action" onClick={onClose} aria-label="关闭批量工作台">×</button>
        </header>
        <div className="batch-explainer">
          <span>1 选新视频</span><i>→</i><span>2 本地粗剪</span><i>→</i><span>3 打开时间轴微调</span>
        </div>
        <div className="batch-jobs" aria-live="polite">
          {session.jobs.map((job, index) => (
            <article className={`batch-job ${job.status}`} key={job.id}>
              <div className="batch-index">{String(index + 1).padStart(2, "0")}</div>
              <div className="batch-job-copy">
                <strong title={job.sourcePath}>{job.sourceName}</strong>
                <span><i className={`batch-status-dot ${job.status}`} /> {STATUS_LABEL[job.status]}</span>
                {job.warnings.length > 0 && <small>{job.warnings[0]}</small>}
                {job.error && <small className="batch-error">{job.error}</small>}
              </div>
              <div className="batch-job-actions">
                {job.status === "completed" && <button type="button" className="primary-button" onClick={() => onOpenProject(job.id)}>继续编辑</button>}
                {job.status === "failed" && <button type="button" className="secondary-action" onClick={() => onRetry(job.id)}>重试这支</button>}
                {job.status === "running" && <span className="batch-spinner" aria-label="处理中" />}
              </div>
            </article>
          ))}
        </div>
        <footer className="batch-footer">
          <span>输出文档夹</span><strong title={session.outputRoot}>{session.outputRoot}</strong>
          <small>完整 Video Autopilot 美感剪辑请从「连接 AI」交给 Codex／Claude，逐支判读素材并应用你当前的 Skill。这里提供本地粗剪，按「继续编辑」可调整剪点、字幕与配乐。</small>
        </footer>
      </section>
    </div>
  );
}
