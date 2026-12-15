import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CHROMA_KEY_PRESETS, DEFAULT_CHROMA_KEY } from "../domain/chromaKey";
import { floorFrameRateSampleIndex, localProjectFrameAtTime, rationalRate } from "../domain/clipAlphaPlan";
import type { ChromaKeySettings, ClipMask, MaskShapeKind, MotionTrack, RotoCorrectionStroke, TimelineClip } from "../domain/types";
import { productAutoRotoRouteReceiptShapeSchema } from "../domain/autoRotoProductReceipt";
import type { AutoRotoRuntimeStatus } from "./autoRotoRuntimeStatus";
import { normalizedContainedMediaPoint } from "./rotoBrushGeometry";
import "./maskStudio.css";

interface MaskStudioProps {
  projectFps: number;
  playhead: number;
  clip: TimelineClip;
  motionTracks: MotionTrack[];
  trackingBusy: boolean;
  trackingSelectionActive: boolean;
  onAdd: (kind: MaskShapeKind) => void;
  onUpdate: (maskId: string, patch: Partial<Omit<ClipMask, "id">>) => void;
  onDelete: (maskId: string) => void;
  onBindTrack: (maskId: string, trackId?: string) => void;
  onKeyframe: (maskId: string) => void;
  onFreeze: (maskId: string) => void;
  onAutoRoto: (maskId: string) => void;
  onQuickAutoRoto: () => void;
  onChromaKeyChange: (settings?: ChromaKeySettings) => void;
  autoRotoBusy: boolean;
  autoRotoRuntimeStatus: AutoRotoRuntimeStatus;
  onBeginMotionTrack: () => void;
}

function ChromaKeyControl({ settings, onChange }: { settings?: ChromaKeySettings; onChange: (settings?: ChromaKeySettings) => void }) {
  const active = settings?.enabled === true;
  const value = settings ?? DEFAULT_CHROMA_KEY;
  const patch = (next: Partial<ChromaKeySettings>) => onChange({ ...value, ...next });
  return <details className="chroma-key-card" data-testid="chroma-key-control" open={active || undefined}>
    <summary><span><b>绿／蓝幕抠像</b><small>{active ? `${value.screen === "green" ? "绿幕" : "蓝幕"} · 分数式 Alpha` : "有摄影棚色幕才使用"}</small></span><i className={active ? "active" : ""}>{active ? "已打开" : "选用"}</i></summary>
    <div className="chroma-key-body">
      {!active ? <div className="chroma-key-presets"><button type="button" onClick={() => onChange({ ...CHROMA_KEY_PRESETS.green })}>使用绿幕</button><button type="button" onClick={() => onChange({ ...CHROMA_KEY_PRESETS.blue })}>使用蓝幕</button></div> : <>
        <div className="chroma-key-presets"><button type="button" className={value.screen === "green" ? "active" : ""} onClick={() => onChange({ ...CHROMA_KEY_PRESETS.green })}>绿幕</button><button type="button" className={value.screen === "blue" ? "active" : ""} onClick={() => onChange({ ...CHROMA_KEY_PRESETS.blue })}>蓝幕</button><button type="button" className="remove" onClick={() => onChange(undefined)}>关闭</button></div>
        <label className="chroma-key-color">幕布颜色<input type="color" value={value.screenColor} onChange={(event) => patch({ screenColor: event.target.value.toUpperCase() })} /><b>{value.screenColor}</b></label>
        <label className="mask-slider">抠像范围<input type="range" min="0" max="50" value={Math.round(value.similarity * 100)} onChange={(event) => patch({ similarity: Number(event.target.value) / 100 })} /><b>{Math.round(value.similarity * 100)}%</b></label>
        <label className="mask-slider">半透明边缘<input type="range" min="1" max="50" value={Math.round(value.softness * 100)} onChange={(event) => patch({ softness: Number(event.target.value) / 100 })} /><b>{Math.round(value.softness * 100)}%</b></label>
        <label className="mask-slider">去溢色<input type="range" min="0" max="100" value={Math.round(value.despill * 100)} onChange={(event) => patch({ despill: Number(event.target.value) / 100 })} /><b>{Math.round(value.despill * 100)}%</b></label>
        <small>这是 剪辑助手工具 自研 Keyer，不会下载第三方模型。兼容预览与正式输出使用同一条公式；Auto Roto 是另一种工具。</small>
      </>}
    </div>
  </details>;
}

const MASK_CHOICES: Array<{ kind: MaskShapeKind; icon: string; name: string }> = [
  { kind: "subject", icon: "人物", name: "跟踪遮罩" }, { kind: "ellipse", icon: "◯", name: "椭圆" },
  { kind: "rectangle", icon: "□", name: "矩形" }, { kind: "polygon", icon: "⌁", name: "钢笔" },
];

function rotoEngineLabel(mask: ClipMask): string {
  const sequence = mask.matteSequence;
  if (!sequence) return "";
  return productAutoRotoRouteReceiptShapeSchema.safeParse(sequence.routeReceipt).success
    ? "已保存 diagnostic receipt"
    : "历史 Matte · Runtime 未验证";
}

function AutoRotoEngineControl({ status }: { status: AutoRotoRuntimeStatus }) {
  return <div className={`auto-roto-model ${status.state}`} data-testid="auto-roto-model-status" data-runtime-state={status.state}>
    <div><b>剪辑助手工具 自研 Auto Roto · {status.title}</b><span>{status.detail}</span></div>
    <i>{status.badge}</i>
  </div>;
}

function normalizedPointer(event: ReactPointerEvent<SVGSVGElement>, mediaWidth: number, mediaHeight: number): { x: number; y: number } | undefined {
  const rect = event.currentTarget.getBoundingClientRect();
  return normalizedContainedMediaPoint(rect, mediaWidth, mediaHeight, event.clientX, event.clientY);
}

function RotoBrushEditor({ mask, clip, playhead, projectFps, onUpdate }: { mask: ClipMask; clip: TimelineClip; playhead: number; projectFps: number; onUpdate: MaskStudioProps["onUpdate"] }) {
  const sequence = mask.matteSequence;
  const [mode, setMode] = useState<RotoCorrectionStroke["mode"]>("foreground");
  const [radius, setRadius] = useState(.04);
  const [draft, setDraft] = useState<Array<{ x: number; y: number }>>([]);
  const [frameGeometry, setFrameGeometry] = useState<{ uri: string; width: number; height: number }>();
  const activeStroke = useRef<{
    clipId: string; maskId: string; assetId: string; sourceStart: number; duration: number;
    sequence: ClipMask["matteSequence"]; corrections: ClipMask["rotoCorrections"]; frame: number; pointerId: number;
    mode: RotoCorrectionStroke["mode"]; radius: number; points: Array<{ x: number; y: number }>;
  } | undefined>(undefined);
  if (sequence?.staleReason === "clip-time-range-changed" || !sequence?.framePreviewUris?.length) {
    activeStroke.current = undefined;
    if (sequence?.staleReason === "clip-time-range-changed") return <div className="roto-brush" data-testid={`roto-brush-time-stale-${mask.id}`}>
      <strong>片段已分割／裁切</strong><p>旧 Matte 的画格时间已不符合当前片段。请先重新分析 Auto Roto，再使用人工笔刷。</p>
    </div>;
    return null;
  }
  const localTime = Math.max(0, Math.min(clip.duration, playhead - clip.timelineStart));
  const projectRate = rationalRate(projectFps);
  const frame = floorFrameRateSampleIndex(localProjectFrameAtTime(projectRate, localTime), projectRate, rationalRate(sequence.analysisFps), sequence.frameCount);
  const frameUri = sequence.framePreviewUris[frame];
  const activeGeometry = frameGeometry?.uri === frameUri ? frameGeometry : undefined;
  const strokes = mask.rotoCorrections ?? [];
  const frameStrokes = strokes.filter((stroke) => stroke.frame === frame);
  const pending = activeStroke.current;
  if (pending && (pending.clipId !== clip.id || pending.maskId !== mask.id || pending.assetId !== clip.assetId
    || pending.sourceStart !== clip.sourceStart || pending.duration !== clip.duration || pending.frame !== frame
    || pending.sequence !== sequence || pending.corrections !== mask.rotoCorrections)) activeStroke.current = undefined;
  const start = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!activeGeometry || activeStroke.current) return;
    const point = normalizedPointer(event, activeGeometry.width, activeGeometry.height);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    activeStroke.current = { clipId: clip.id, maskId: mask.id, assetId: clip.assetId, sourceStart: clip.sourceStart, duration: clip.duration,
      sequence, corrections: mask.rotoCorrections, frame, pointerId: event.pointerId, mode, radius, points: [point] };
    setDraft(activeStroke.current.points);
  };
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const active = activeStroke.current;
    if (!activeGeometry || !event.currentTarget.hasPointerCapture(event.pointerId) || !active || active.pointerId !== event.pointerId) return;
    const point = normalizedPointer(event, activeGeometry.width, activeGeometry.height);
    if (!point) return;
    const previous = active.points.at(-1)!;
    if (Math.hypot(point.x - previous.x, point.y - previous.y) < .002) return;
    active.points = [...active.points, point];
    setDraft(active.points);
  };
  const finish = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const active = activeStroke.current;
    if (active && active.pointerId !== event.pointerId) return;
    activeStroke.current = undefined;
    setDraft([]);
    event.currentTarget.releasePointerCapture(event.pointerId);
    if (!active || active.points.length === 0) return;
    const stroke: RotoCorrectionStroke = { id: `roto-${frame}-${Date.now().toString(36)}`, frame: active.frame, mode: active.mode, radius: active.radius, points: active.points };
    onUpdate(mask.id, { rotoCorrections: [...strokes, stroke], matteSequence: { ...sequence, stale: true } });
  };
  const cancel = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (activeStroke.current && activeStroke.current.pointerId !== event.pointerId) return;
    activeStroke.current = undefined;
    setDraft([]);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const viewWidth = activeGeometry?.width ?? 1;
  const viewHeight = activeGeometry?.height ?? 1;
  const strokeScale = Math.min(viewWidth, viewHeight);
  const polyline = (points: Array<{ x: number; y: number }>) => points.map((point) => `${point.x * viewWidth},${point.y * viewHeight}`).join(" ");
  return <div className="roto-brush" data-testid={`roto-brush-${mask.id}`}>
    <div className="roto-brush-heading"><strong>人工笔刷修正 · 第 {frame + 1} 格</strong><span>{sequence.stale ? "待重新分析" : "已同步正式 Matte"}</span></div>
    <div className="roto-brush-canvas">
      <img src={frameUri} alt={`第 ${frame + 1} 格 Auto Roto matte`} draggable={false} onLoad={(event) => setFrameGeometry({ uri: frameUri, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} onError={() => setFrameGeometry((current) => current?.uri === frameUri ? undefined : current)} />
      <svg viewBox={`0 0 ${viewWidth} ${viewHeight}`} preserveAspectRatio="xMidYMid meet" data-interaction-state={activeGeometry ? "ready" : "loading"} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel} aria-disabled={!activeGeometry} aria-label="在 Matte 上画保留或移除笔刷">
        {frameStrokes.map((stroke) => <polyline key={stroke.id} points={polyline(stroke.points)} fill="none" stroke={stroke.mode === "foreground" ? "#6ef0a8" : "#ff667f"} strokeWidth={Math.max(1, stroke.radius * strokeScale * 2)} strokeLinecap="round" strokeLinejoin="round" opacity=".8" />)}
        {activeStroke.current && draft.length > 0 && <polyline points={polyline(draft)} fill="none" stroke={activeStroke.current.mode === "foreground" ? "#6ef0a8" : "#ff667f"} strokeWidth={Math.max(1, activeStroke.current.radius * strokeScale * 2)} strokeLinecap="round" strokeLinejoin="round" opacity=".9" />}
      </svg>
    </div>
    <div className="roto-brush-tools"><button type="button" className={mode === "foreground" ? "keep active" : "keep"} onClick={() => setMode("foreground")}>＋ 保留</button><button type="button" className={mode === "background" ? "remove active" : "remove"} onClick={() => setMode("background")}>－ 移除</button><label>笔刷 <input type="range" min="1" max="18" value={Math.round(radius * 100)} onChange={(event) => setRadius(Number(event.target.value) / 100)} /></label></div>
    <div className="roto-brush-footer"><span>这格 {frameStrokes.length} 笔 · 全段 {strokes.length} 笔</span><button type="button" disabled={strokes.length === 0} onClick={() => onUpdate(mask.id, { rotoCorrections: strokes.slice(0, -1), matteSequence: { ...sequence, stale: true } })}>复原上一笔</button></div>
    {sequence.stale && <small>修正尚未进正式输出；按下方「重新分析 Auto Roto」后才会传播并冻结，避免错用旧 Matte。</small>}
  </div>;
}

function MaskCard({ mask, clip, playhead, projectFps, tracks, onUpdate, onDelete, onBindTrack, onKeyframe, onFreeze, onAutoRoto, autoRotoBusy, autoRotoRuntimeStatus }: { mask: ClipMask; clip: TimelineClip; playhead: number; projectFps: number; tracks: MotionTrack[] } & Pick<MaskStudioProps, "onUpdate" | "onDelete" | "onBindTrack" | "onKeyframe" | "onFreeze" | "onAutoRoto" | "autoRotoBusy" | "autoRotoRuntimeStatus">) {
  const track = tracks.find((item) => item.id === mask.trackId);
  const coverage = track ? Math.round((1 - track.lostRatio) * 100) : undefined;
  return <article className="mask-card" data-testid={`mask-card-${mask.id}`}>
    <header><label><input type="checkbox" checked={mask.enabled} onChange={(event) => onUpdate(mask.id, { enabled: event.target.checked })} /><strong>{mask.name}</strong></label><button type="button" aria-label={`删除${mask.name}`} onClick={() => onDelete(mask.id)}>×</button></header>
    <div className="mask-status"><span>{mask.matteSequence ? `逐像素 Matte · ${mask.matteSequence.frameCount} 格 · ${rotoEngineLabel(mask)}` : mask.kind === "subject" ? "主体跟踪路径" : `${mask.path.length} 个路径点`}</span><b className={track && track.lostRatio > .35 ? "warn" : ""}>{mask.matteSequence ? "质量待量测" : coverage === undefined ? "手动" : `有效 ${coverage}%`}</b></div>
    <label className="mask-wide">合成方式<select value={mask.mode} onChange={(event) => onUpdate(mask.id, { mode: event.target.value as ClipMask["mode"] })}><option value="add">加入</option><option value="subtract">减去</option><option value="intersect">交集</option></select></label>
    <div className="mask-toggle-row"><label><input type="checkbox" checked={mask.inverted} onChange={(event) => onUpdate(mask.id, { inverted: event.target.checked })} /> 反转遮罩</label><label><input type="checkbox" checked={mask.refine.chatterReduction >= .6} onChange={(event) => onUpdate(mask.id, { refine: { ...mask.refine, chatterReduction: event.target.checked ? .7 : .25 } })} /> 降低边缘跳动</label></div>
    <label className="mask-slider">羽化<input type="range" min="0" max="25" value={Math.round(mask.feather * 100)} onChange={(event) => onUpdate(mask.id, { feather: Number(event.target.value) / 100 })} /><b>{Math.round(mask.feather * 100)}%</b></label>
    <label className="mask-slider">扩张<input type="range" min="-25" max="25" value={Math.round(mask.expansion * 100)} onChange={(event) => onUpdate(mask.id, { expansion: Number(event.target.value) / 100 })} /><b>{Math.round(mask.expansion * 100)}%</b></label>
    <label className="mask-slider">边缘对比<input type="range" min="0" max="100" value={Math.round(mask.refine.contrast * 100)} onChange={(event) => onUpdate(mask.id, { refine: { ...mask.refine, contrast: Number(event.target.value) / 100 } })} /><b>{Math.round(mask.refine.contrast * 100)}%</b></label>
    <label className="mask-wide">跟随跟踪<select value={mask.trackId ?? ""} onChange={(event) => onBindTrack(mask.id, event.target.value || undefined)}><option value="">不绑定 · 手动路径</option>{tracks.map((item) => <option key={item.id} value={item.id}>{item.name} · {Math.round((1 - item.lostRatio) * 100)}%</option>)}</select></label>
    <div className="mask-actions"><button type="button" onClick={() => onKeyframe(mask.id)}>＋ 修正此格</button><button type="button" onClick={() => onFreeze(mask.id)} className={mask.frozenRange ? "active" : ""}>{mask.frozenRange ? "✓ 已冻结" : "冻结分析"}</button></div>
    {mask.kind === "subject" && mask.matteSequence && <RotoBrushEditor mask={mask} clip={clip} playhead={playhead} projectFps={projectFps} onUpdate={onUpdate} />}
    {mask.kind === "subject" && <button type="button" className="mask-track-action" disabled={autoRotoBusy || !autoRotoRuntimeStatus.canInvoke} onClick={() => onAutoRoto(mask.id)}>{autoRotoBusy ? "正在产生逐像素 Matte…" : !autoRotoRuntimeStatus.canInvoke ? "当前 Runtime 不可用" : mask.matteSequence ? "重新分析 Auto Roto" : "✦ 产生逐像素 Auto Roto"}</button>}
    {track?.lostRatio && track.lostRatio > .35 ? <p className="mask-warning">失追比例过高；失追影格会隐藏遮罩，不会猜测主体位置。请在错误影格按「修正此格」。</p> : null}
  </article>;
}

export default function MaskStudio({ playhead, projectFps, clip, motionTracks, trackingBusy, trackingSelectionActive, onAdd, onUpdate, onDelete, onBindTrack, onKeyframe, onFreeze, onAutoRoto, onQuickAutoRoto, onChromaKeyChange, autoRotoBusy, autoRotoRuntimeStatus, onBeginMotionTrack }: MaskStudioProps) {
  const runtimeActive = autoRotoRuntimeStatus.state === "activated_current";
  return <div className="mask-studio" data-testid="mask-studio">
    <div className="tool-surface-heading"><strong>动态抠像与遮罩</strong><span>先一键抠像，需要时再修边缘</span></div>
    <section className="dynamic-removal-hero" aria-label="一键动态抠像">
      <div><b>动态抠像</b><span>{runtimeActive ? "当前 Runtime 已回传运行 receipt；产生的 Alpha 仍是 diagnostic，需人工检查。" : autoRotoRuntimeStatus.canInvoke ? "将调用当前桌面 Runtime；成功取得 hash receipt 后才标示已运行。" : "当前 Runtime 未提供 Auto Roto，这个入口已安全禁用。"}</span></div>
      <button type="button" data-testid="quick-auto-roto" disabled={autoRotoBusy || !autoRotoRuntimeStatus.canInvoke} onClick={onQuickAutoRoto}>{autoRotoBusy ? "正在分析整段视频…" : !autoRotoRuntimeStatus.canInvoke ? "Runtime 不可用" : "✦ 一键开始"}</button>
      <small>{autoRotoRuntimeStatus.canInvoke ? "素材会留在本地；完成后可用「保留／移除」笔刷修正，质量仍需人工确认。" : "手动矢量遮罩与动态跟踪仍可使用，不会假装已完成逐像素抠像。"}</small>
    </section>
    <ChromaKeyControl settings={clip.chromaKey} onChange={onChromaKeyChange} />
    <div className="mask-shape-grid">{MASK_CHOICES.map((choice) => <button type="button" key={choice.kind} onClick={() => onAdd(choice.kind)} data-testid={`add-mask-${choice.kind}`}><b>{choice.icon}</b><span>{choice.name}</span></button>)}</div>
    <button type="button" className="mask-track-action" disabled={trackingBusy} onClick={onBeginMotionTrack}>{trackingBusy ? "正在分析跟踪…" : trackingSelectionActive ? "请在预览框住主体" : "◎ 添加一组动态跟踪"}</button>
    <AutoRotoEngineControl status={autoRotoRuntimeStatus} />
    <p className="mask-truth">{runtimeActive ? "「动态跟踪」是矢量框；本次 Auto Roto 已由当前 Runtime 回传逐像素 matte 与光学 Alpha receipt，再用保留／移除笔刷修正。" : "「动态跟踪」是矢量框；Auto Roto 只有在当前 Runtime 回传有效运行 receipt 后，才会标示为已运行。"} 头发、透明物、动态模糊与完整遮挡仍待量测；实验中的区域记忆候选不会冒充正式产品能力。</p>
    {(clip.masks ?? []).length === 0 ? <div className="mask-empty"><b>尚未创建遮罩</b><span>要让遮罩跟着人物移动先选「跟踪遮罩」；一般裁切可用矩形、椭圆或钢笔。</span></div> : <div className="mask-list">{clip.masks!.map((mask) => <MaskCard key={mask.id} mask={mask} clip={clip} playhead={playhead} projectFps={projectFps} tracks={motionTracks} {...{ onUpdate, onDelete, onBindTrack, onKeyframe, onFreeze, onAutoRoto, autoRotoBusy, autoRotoRuntimeStatus }} />)}</div>}
  </div>;
}
