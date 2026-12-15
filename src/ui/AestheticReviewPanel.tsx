import { useEffect, useId, useState } from "react";
import { AESTHETIC_BENCHMARKS, BENCHMARK_AXES, evaluateAestheticBenchmarks, validAestheticArtifact } from "../domain/aestheticBenchmarks";
import { scoreAestheticReview } from "../domain/aestheticReview";
import type { AestheticArtifactBinding, AestheticBenchmarkAxis, AestheticBenchmarkReview, AestheticReview, AestheticSystem } from "../domain/types";
import "./aestheticReviewPanel.css";

export interface AestheticReviewPanelProps {
  system: AestheticSystem;
  playhead: number;
  timelineFps: number;
  timelineDurationFrames: number;
  /** Supplied only by the current output owner. Never reconstructed from review data. */
  currentArtifact?: AestheticArtifactBinding;
  onSeek: (time: number) => void;
  onReviewChange: (review: AestheticReview, message: string) => void;
}

interface EvidenceDraft { fromTime: string; toTime: string; observation: string }
interface ItemDraft { rating?: number; evidence: EvidenceDraft[] }
export interface AestheticReviewDraft {
  ratings: Record<string, number>;
  artifact?: AestheticArtifactBinding;
  axes: Partial<Record<AestheticBenchmarkAxis, Record<string, ItemDraft>>>;
}
const AXIS_LABELS: Record<AestheticBenchmarkAxis, string> = {
  mrbeast_information_energy: "MrBeast · 信息能量",
  yingshi_hurricane_cinematic_craft: "影视飓风 · 电影工艺",
};
const AXIS_DESCRIPTIONS: Record<AestheticBenchmarkAxis, string> = {
  mrbeast_information_energy: "承诺是否清楚、重点是否看懂、最后有没有回报。",
  yingshi_hurricane_cinematic_craft: "镜头、剪点、声音与光影，是否一起服务叙事。",
};

export function sameAestheticArtifact(left?: AestheticArtifactBinding, right?: AestheticArtifactBinding): boolean {
  return validAestheticArtifact(left) && validAestheticArtifact(right)
    && left.outputSha256 === right.outputSha256 && left.fps === right.fps && left.durationFrames === right.durationFrames;
}

export function formatReviewTime(frame: number, fps: number): string {
  const milliseconds = Math.round(frame / fps * 1000);
  const minutes = Math.floor(milliseconds / 60_000);
  const seconds = Math.floor(milliseconds % 60_000 / 1000);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(milliseconds % 1000).padStart(3, "0")}`;
}

/** Accept seconds or MM:SS.mmm / HH:MM:SS.mmm; convert once to the output frame grid. */
export function parseReviewTime(value: string, fps: number): number | undefined {
  if (!Number.isFinite(fps) || fps <= 0 || !/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,6})?$/.test(value.trim())) return undefined;
  const parts = value.trim().split(":").map(Number);
  if (parts.length > 1 && parts.slice(1).some(part => part >= 60)) return undefined;
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  const frame = Math.round(seconds * fps);
  return Number.isSafeInteger(frame) && frame >= 0 ? frame : undefined;
}

export function createAestheticReviewDraft(system: AestheticSystem, currentArtifact: AestheticArtifactBinding | undefined, timelineFps: number): AestheticReviewDraft {
  const saved = system.review.benchmarkReview;
  const artifact = validAestheticArtifact(currentArtifact) ? structuredClone(currentArtifact) : undefined;
  // A reviewed output must not silently become a review of another output (or an unbound timeline).
  const canReuse = (!saved?.artifact && !artifact) || sameAestheticArtifact(saved?.artifact, artifact);
  const fps = artifact?.fps ?? timelineFps;
  const axes: AestheticReviewDraft["axes"] = {};
  if (canReuse) for (const axis of BENCHMARK_AXES) {
    axes[axis] = Object.fromEntries(Object.entries(saved?.axes[axis] ?? {}).map(([id, item]) => [id, {
      rating: item.rating,
      evidence: item.evidence.map(e => ({ fromTime: formatReviewTime(e.fromFrame, fps), toTime: formatReviewTime(e.toFrame, fps), observation: e.observation })),
    }]));
  }
  return { ratings: { ...system.review.ratings }, artifact, axes };
}

export function prepareAestheticReviewDraft(draft: AestheticReviewDraft, fps: number, durationFrames: number) {
  const errors: string[] = [];
  const axes: AestheticBenchmarkReview["axes"] = {};
  for (const axis of BENCHMARK_AXES) {
    axes[axis] = {};
    for (const criterion of AESTHETIC_BENCHMARKS[axis]) {
      const item = draft.axes[axis]?.[criterion.id];
      if (!item) continue;
      const evidence: NonNullable<AestheticBenchmarkReview["axes"][typeof axis]>[string]["evidence"] = [];
      for (const [index, row] of item.evidence.entries()) {
        const fromFrame = parseReviewTime(row.fromTime, fps);
        const toFrame = parseReviewTime(row.toTime, fps);
        if (fromFrame === undefined || toFrame === undefined || toFrame <= fromFrame || toFrame > durationFrames) {
          errors.push(`${criterion.label}：第 ${index + 1} 笔时间码需在片长内，且结束晚于开始。`);
        } else evidence.push({ fromFrame, toFrame, observation: row.observation });
      }
      axes[axis]![criterion.id] = { rating: item.rating, evidence };
    }
  }
  const benchmarkReview: AestheticBenchmarkReview = { schema: "editkin.aesthetic-benchmark-review/v1", artifact: draft.artifact, axes };
  return { benchmarkReview, errors };
}

function RatingSelect({ id, label, value, onChange }: { id: string; label: string; value?: number; onChange: (value?: number) => void }) {
  return <label className="aesthetic-rating" htmlFor={id}><span>评分</span><select id={id} aria-label={`${label} 评分`} value={value ?? ""} onChange={event => onChange(event.target.value === "" ? undefined : Number(event.target.value))}>
    <option value="">尚未评分</option>{[1, 2, 3, 3.5, 4, 4.5, 5].map(rating => <option key={rating} value={rating}>{rating} / 5</option>)}
  </select></label>;
}

export function AestheticReviewPanel(props: AestheticReviewPanelProps) {
  // Output changes must neither rebind evidence nor discard unsaved typing.
  // The editor keeps its original draft owner until the reviewer explicitly starts a new draft.
  return <AestheticReviewEditor key={props.system.sourceSha256} {...props} />;
}

function AestheticReviewEditor({ system, playhead, timelineFps, timelineDurationFrames, currentArtifact, onSeek, onReviewChange }: AestheticReviewPanelProps) {
  const prefix = useId();
  const [draft, setDraft] = useState(() => createAestheticReviewDraft(system, currentArtifact, timelineFps));
  const [dirty, setDirty] = useState(false);
  const [attested, setAttested] = useState(false);
  const [notice, setNotice] = useState("");
  const reviewSignature = JSON.stringify(system.review);
  useEffect(() => {
    setDraft(createAestheticReviewDraft(system, currentArtifact, timelineFps));
    setDirty(false); setAttested(false);
    // Only external review changes reset a draft; unrelated project commands must not erase typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewSignature]);
  const fps = draft.artifact?.fps ?? timelineFps;
  const durationFrames = draft.artifact?.durationFrames ?? timelineDurationFrames;
  const general = system.dimensions.filter(dimension => !BENCHMARK_AXES.includes(dimension.id as AestheticBenchmarkAxis));
  const generalComplete = general.filter(dimension => Number.isFinite(draft.ratings[dimension.id])).length;
  const prepared = prepareAestheticReviewDraft(draft, fps, durationFrames);
  const evaluation = evaluateAestheticBenchmarks(prepared.benchmarkReview, currentArtifact);
  const provisional = scoreAestheticReview(system, draft.ratings, { benchmarkReview: prepared.benchmarkReview, currentArtifact });
  const effectiveReview = scoreAestheticReview(system, system.review.ratings, { benchmarkReview: system.review.benchmarkReview, currentArtifact, complete: Boolean(system.review.completedAt), completedAt: system.review.completedAt });
  const bound = sameAestheticArtifact(draft.artifact, currentArtifact);
  const ownerChanged = validAestheticArtifact(currentArtifact) && !sameAestheticArtifact(draft.artifact, currentArtifact);
  const outdated = !!system.review.benchmarkReview?.artifact && !sameAestheticArtifact(system.review.benchmarkReview.artifact, currentArtifact);
  const canComplete = bound && evaluation.complete && generalComplete === general.length && prepared.errors.length === 0 && attested;
  const safeFrame = Math.min(Math.max(0, durationFrames - 1), Math.max(0, Math.round((Number.isFinite(playhead) ? playhead : 0) * fps)));
  const initialEvidence = (): EvidenceDraft => ({ fromTime: formatReviewTime(safeFrame, fps), toTime: formatReviewTime(Math.min(durationFrames, safeFrame + Math.max(1, Math.round(fps))), fps), observation: "" });
  const changeDraft = (change: (value: AestheticReviewDraft) => AestheticReviewDraft) => { setDraft(change); setDirty(true); setAttested(false); setNotice(""); };
  const updateItem = (axis: AestheticBenchmarkAxis, id: string, change: (item: ItemDraft) => ItemDraft) => changeDraft(value => ({ ...value, axes: { ...value.axes, [axis]: { ...value.axes[axis], [id]: change(value.axes[axis]?.[id] ?? { evidence: [] }) } } }));
  const persist = (complete: boolean) => {
    if (prepared.errors.length || (complete && !canComplete)) return;
    const review = scoreAestheticReview(system, draft.ratings, { benchmarkReview: prepared.benchmarkReview, currentArtifact, complete });
    const message = complete ? "已记录逐项人工评分；最终状态仍由当前输出验证流程判定。" : "已保存美感评分草稿，尚未完成人工审片。";
    onReviewChange(review, message);
    setDirty(false); setNotice(message);
  };
  return <section className="aesthetic-review-panel" data-testid="aesthetic-review-panel" aria-label="美感审查">
    <header className="aesthetic-panel-heading"><div><h3>美感审查</h3><p>{system.primaryLabel} · 一次专心看一组，不必一次填完。</p></div><span className="aesthetic-review-state">{dirty ? "REVIEW" : effectiveReview.status}{dirty ? " · 未保存" : " · 评分纪录"}</span></header>
    <p className="aesthetic-binding-note" data-testid="aesthetic-binding-note">{bound ? "已绑定当前输出。请对照这份输出逐项评分；时间码会按输出影格对齐。" : "尚未绑定可验证的当前输出，当前只能保存草稿（REVIEW）。时间码仅作草稿参考，不代表已审过当前成片。"}{outdated && " 先前输出的逐项证据不会自动应用；原纪录在保存新草稿前仍保留。"}</p>
    {ownerChanged && <div className="aesthetic-binding-note"><p>当前输出已变更。原草稿与输入仍保留，请先保存，再为新输出重新评分。</p><button type="button" disabled={dirty} onClick={() => { if (validAestheticArtifact(currentArtifact)) changeDraft(value => ({ ratings: { ...value.ratings }, artifact: structuredClone(currentArtifact), axes: {} })); }}>开始当前输出的新评分</button></div>}
    {outdated && <details className="aesthetic-group aesthetic-previous-review" data-testid="aesthetic-previous-review"><summary><span><b>先前输出的证据（唯读）</b><small>不是当前成片的认证；需要重新验证输出</small></span></summary><div className="aesthetic-items">{BENCHMARK_AXES.map(axis => <details className="aesthetic-criterion" key={axis}><summary><span>{AXIS_LABELS[axis]}</span></summary><div className="aesthetic-criterion-body">{AESTHETIC_BENCHMARKS[axis].map(criterion => {
      const old = system.review.benchmarkReview?.axes[axis]?.[criterion.id];
      return old ? <article key={criterion.id}><h4>{criterion.label} · {old.rating ?? "未评"} / 5</h4>{old.evidence.map((row, index) => <p key={index}>{formatReviewTime(row.fromFrame, system.review.benchmarkReview!.artifact!.fps)}–{formatReviewTime(row.toFrame, system.review.benchmarkReview!.artifact!.fps)}：{row.observation}</p>)}</article> : null;
    })}</div></details>)}</div></details>}
    <details className="aesthetic-group" data-testid="aesthetic-general-group">
      <summary><span><b>一般质量</b><small>构图、字体、色彩与整体完成度</small></span><strong>{generalComplete} / {general.length}</strong></summary>
      <div className="aesthetic-items">{general.map(dimension => <details className="aesthetic-criterion" key={dimension.id}>
        <summary><span>{dimension.labelZh}</span><small>{draft.ratings[dimension.id] === undefined ? "未评" : `${draft.ratings[dimension.id]} / 5`}</small></summary>
        <div className="aesthetic-criterion-body"><p>{dimension.question}</p><RatingSelect id={`${prefix}-${dimension.id}`} label={dimension.labelZh} value={draft.ratings[dimension.id]} onChange={rating => changeDraft(value => { const ratings = { ...value.ratings }; if (rating === undefined) delete ratings[dimension.id]; else ratings[dimension.id] = rating; return { ...value, ratings }; })} /></div>
      </details>)}</div>
    </details>
    {BENCHMARK_AXES.map(axis => {
      const criteria = AESTHETIC_BENCHMARKS[axis];
      const rated = criteria.filter(criterion => draft.axes[axis]?.[criterion.id]?.rating !== undefined).length;
      return <details key={axis} className="aesthetic-group" data-testid={`aesthetic-axis-${axis}`}>
        <summary><span><b>{AXIS_LABELS[axis]}</b><small>{AXIS_DESCRIPTIONS[axis]}</small></span><strong>{rated} / {criteria.length}</strong></summary>
        <div className="aesthetic-items">{criteria.map(criterion => {
          const item = draft.axes[axis]?.[criterion.id] ?? { evidence: [] };
          return <details key={criterion.id} className="aesthetic-criterion" data-testid={`aesthetic-criterion-${criterion.id}`}>
            <summary><span>{criterion.label}</span><small>{item.rating === undefined ? "未评" : `${item.rating} / 5`} · 证据 {item.evidence.length}</small></summary>
            <div className="aesthetic-criterion-body"><RatingSelect id={`${prefix}-${axis}-${criterion.id}`} label={criterion.label} value={item.rating} onChange={rating => updateItem(axis, criterion.id, previous => ({ ...previous, rating }))} />
              <p className="aesthetic-evidence-help">记下看得见或听得到的理由。时间码可输入秒数或 01:23.400；结束不包含该影格。</p>
              {item.evidence.map((evidence, index) => {
                const baseId = `${prefix}-${axis}-${criterion.id}-${index}`;
                const start = parseReviewTime(evidence.fromTime, fps);
                const end = parseReviewTime(evidence.toTime, fps);
                const invalid = start === undefined || end === undefined || end <= start || end > durationFrames;
                const editEvidence = (patch: Partial<EvidenceDraft>) => updateItem(axis, criterion.id, previous => ({ ...previous, evidence: previous.evidence.map((row, at) => at === index ? { ...row, ...patch } : row) }));
                return <fieldset className="aesthetic-evidence" key={index}><legend>证据 {index + 1}</legend>
                  <div className="aesthetic-time-fields"><label htmlFor={`${baseId}-from`}>开始<input id={`${baseId}-from`} aria-label={`${criterion.label} 证据 ${index + 1} 开始`} inputMode="decimal" value={evidence.fromTime} aria-invalid={invalid} onChange={event => editEvidence({ fromTime: event.target.value })} /></label><label htmlFor={`${baseId}-to`}>结束<input id={`${baseId}-to`} aria-label={`${criterion.label} 证据 ${index + 1} 结束`} inputMode="decimal" value={evidence.toTime} aria-invalid={invalid} onChange={event => editEvidence({ toTime: event.target.value })} /></label></div>
                  <div className="aesthetic-evidence-actions"><button type="button" onClick={() => { const timing = initialEvidence(); editEvidence({ fromTime: timing.fromTime, toTime: timing.toTime }); }}>用当前播放头</button><button type="button" disabled={start === undefined || start >= durationFrames} onClick={() => { if (start !== undefined) onSeek(start / fps); }}>跳到这里</button><button type="button" aria-label={`移除${criterion.label}证据 ${index + 1}`} onClick={() => updateItem(axis, criterion.id, previous => ({ ...previous, evidence: previous.evidence.filter((_, at) => at !== index) }))}>移除</button></div>
                  <label htmlFor={`${baseId}-observation`}>观察与理由<textarea id={`${baseId}-observation`} value={evidence.observation} placeholder="例如：03 秒先露出目标，05 秒才揭晓差距，能看懂这段要解决什么。" onChange={event => editEvidence({ observation: event.target.value })} /></label>
                  {invalid && <p className="aesthetic-field-error">请填入片长内有效范围，结束需晚于开始。</p>}
                </fieldset>;
              })}
              <button type="button" className="aesthetic-add-evidence" disabled={!Number.isFinite(fps) || fps <= 0 || durationFrames < 1} onClick={() => updateItem(axis, criterion.id, previous => ({ ...previous, evidence: [...previous.evidence, initialEvidence()] }))}>＋ 在当前播放头加入证据</button>
            </div>
          </details>;
        })}</div>
      </details>;
    })}
    <footer className="aesthetic-panel-footer"><p>总分试算 {provisional.score.toFixed(1)} / 100。双基准各需 ≥ 7 / 10；一般维度每项 ≥ {system.scoreContract.minimumDimensionRating}。有分数不等于完成人工审片。</p>
      {system.review.machineBlockers.length > 0 && <p className="aesthetic-field-error">仍有机器阻挡：{system.review.machineBlockers.join("、")}</p>}
      <label className="aesthetic-attestation"><input type="checkbox" checked={attested} disabled={!bound} onChange={event => setAttested(event.target.checked)} /><span>我已观看当前输出，并亲自完成逐项评分与时间码证据。</span></label>
      <div className="aesthetic-save-actions"><button type="button" disabled={prepared.errors.length > 0} onClick={() => persist(false)} data-testid="aesthetic-save-draft">保存评分草稿</button><button type="button" disabled={!canComplete} onClick={() => persist(true)} data-testid="aesthetic-record-review">记录人工审查</button></div>
      {prepared.errors.length > 0 && <p className="aesthetic-field-error" role="status">{prepared.errors[0]} 修正后才能保存，未输入的理由可先留草稿。</p>}
      {!canComplete && <p className="aesthetic-next-step">先保存草稿也可以。记录审查需要当前输出绑定、全部评分、16 项各至少一笔有效证据，以及亲自确认。</p>}
      <p className="aesthetic-notice" role="status" aria-live="polite">{notice}</p>
    </footer>
  </section>;
}
