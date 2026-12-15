import { useEffect, useState } from "react";
import type { ClipExpressionProperty, ClipLayerState, HaoExpressionSource, LayerBlendMode, TimelineClip, TrackMatteMode } from "../domain/types";

const EXPRESSION_PROPERTIES: Array<{ property: ClipExpressionProperty; label: string; example: string }> = [
  { property: "x", label: "左右位置", example: "value + sin(time * 4) * 18" },
  { property: "y", label: "上下位置", example: "value + sin(time * 3) * 12" },
  { property: "scale", label: "画面大小", example: "value * (0.96 + entrance * 0.04)" },
  { property: "rotation", label: "旋转角度", example: "value + sin(time * 2) * 2" },
  { property: "opacity", label: "透明度", example: "value * entrance * exit" },
];

interface LayerExpressionPanelProps {
  clip: TimelineClip;
  clips: TimelineClip[];
  onLayerChange: (patch: Partial<ClipLayerState>) => void;
  onExpressionChange: (property: ClipExpressionProperty, expression: HaoExpressionSource | null) => void;
}

function normalizeExpression(value: string): HaoExpressionSource | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return (trimmed.startsWith("hao.expression/v1:") ? trimmed : `hao.expression/v1:${trimmed}`) as HaoExpressionSource;
}

export function LayerExpressionPanel({ clip, clips, onLayerChange, onExpressionChange }: LayerExpressionPanelProps) {
  const [drafts, setDrafts] = useState<Record<ClipExpressionProperty, string>>({
    x: "", y: "", scale: "", rotation: "", opacity: "",
  });

  useEffect(() => {
    setDrafts({
      x: clip.expressions?.x ?? "",
      y: clip.expressions?.y ?? "",
      scale: clip.expressions?.scale ?? "",
      rotation: clip.expressions?.rotation ?? "",
      opacity: clip.expressions?.opacity ?? "",
    });
  }, [clip.id, clip.expressions]);

  return (
    <details className="inspector-section layer-expression-panel" data-testid="layer-expression-section">
      <summary>图层与表达式 <small>高级 · 安全运算</small></summary>
      <div className="layer-controls">
        <label className="layer-enabled"><input type="checkbox" checked={clip.layer?.enabled ?? true} onChange={(event) => onLayerChange({ enabled: event.target.checked })} /> 显示这个图层</label>
        {(clip.layer?.role ?? "content") !== "controller" && <label>混合模式
          <select value={clip.layer?.blendMode ?? "normal"} onChange={(event) => onLayerChange({ blendMode: event.target.value as LayerBlendMode })} data-testid="layer-blend-mode">
            <option value="normal">Normal · 一般</option>
            <option value="add">Add · 发光叠加</option>
            <option value="screen">Screen · 滤色</option>
            <option value="multiply">Multiply · 色彩增值</option>
            <option value="overlay">Overlay · 覆盖</option>
            <option value="soft_light">Soft Light · 柔光</option>
            <option value="hard_light">Hard Light · 实光</option>
            <option value="difference">Difference · 差值</option>
            <option value="darken">Darken · 变暗</option>
            <option value="lighten">Lighten · 变亮</option>
            <option value="color_dodge">Color Dodge · 颜色加亮</option>
            <option value="color_burn">Color Burn · 颜色加深</option>
          </select>
        </label>}
        <label>图层角色
          <select value={clip.layer?.role ?? "content"} onChange={(event) => onLayerChange({ role: event.target.value as ClipLayerState["role"] })} data-testid="layer-role">
            <option value="content">内容图层</option>
            <option value="adjustment">调整图层（影响下方）</option>
            <option value="controller">Null 控制器（不渲染）</option>
          </select>
        </label>
        {clip.layer?.role === "controller" && <p className="expression-help" data-testid="layer-controller-help">控制器只输出位置、缩放、旋转与透明度；不播放原素材，也不占用视频解码器。把其他图层的父层设为它即可整组控制。</p>}
        <label>跟随父图层
          <select value={clip.layer?.parentClipId ?? ""} onChange={(event) => onLayerChange({ parentClipId: event.target.value || undefined })} data-testid="layer-parent">
            <option value="">不跟随</option>
            {clips.filter((candidate) => candidate.id !== clip.id && candidate.layer?.role !== "adjustment").map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.id}{candidate.layer?.role === "controller" ? " · Null" : ""}</option>)}
          </select>
        </label>
        {(clip.layer?.role ?? "content") === "content" && <label>Track Matte 来源
          <select value={clip.layer?.trackMatte?.sourceClipId ?? ""} onChange={(event) => onLayerChange({ trackMatte: event.target.value ? { sourceClipId: event.target.value, mode: clip.layer?.trackMatte?.mode ?? "alpha" } : undefined })} data-testid="layer-track-matte-source">
            <option value="">无</option>
            {clips.filter((candidate) => candidate.id !== clip.id && (candidate.layer?.role ?? "content") === "content").map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.id}</option>)}
          </select>
        </label>}
        {(clip.layer?.role ?? "content") === "content" && clip.layer?.trackMatte && <label>Track Matte 模式
          <select value={clip.layer.trackMatte.mode} onChange={(event) => onLayerChange({ trackMatte: { ...clip.layer!.trackMatte!, mode: event.target.value as TrackMatteMode } })} data-testid="layer-track-matte-mode">
            <option value="alpha">Alpha</option><option value="alpha_inverted">Alpha 反相</option>
            <option value="luma">Luma</option><option value="luma_inverted">Luma 反相</option>
          </select>
        </label>}
      </div>
      <p className="expression-help">表达式只接受 剪辑助手工具 安全 DSL，不会运行 JavaScript。可用 time、frame、value、entrance、exit 与 sin、lerp、clamp 等函数。</p>
      <div className="expression-list">
        {EXPRESSION_PROPERTIES.map(({ property, label, example }) => (
          <form key={property} onSubmit={(event) => { event.preventDefault(); onExpressionChange(property, normalizeExpression(drafts[property])); }}>
            <label>{label}
              <input value={drafts[property]} placeholder={example} onChange={(event) => setDrafts((current) => ({ ...current, [property]: event.target.value }))} aria-label={`${label}表达式`} />
            </label>
            <button type="submit">应用</button>
            <button type="button" onClick={() => { setDrafts((current) => ({ ...current, [property]: "" })); onExpressionChange(property, null); }}>清除</button>
          </form>
        ))}
      </div>
    </details>
  );
}
