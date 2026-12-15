import type { WorkspaceLayoutState, WorkspacePreset } from "./workspaceLayout";
import "./workspaceLayout.css";

interface WorkspaceControlsProps {
  layout: WorkspaceLayoutState;
  onPreset: (preset: Exclude<WorkspacePreset, "custom">) => void;
  onPatch: (patch: Partial<WorkspaceLayoutState>) => void;
  onReset: () => void;
}

const PRESETS: Array<{ id: Exclude<WorkspacePreset, "custom">; label: string; detail: string }> = [
  { id: "simple", label: "简易", detail: "素材＋时间轴" },
  { id: "edit", label: "剪辑", detail: "素材＋属性" },
  { id: "color", label: "调色", detail: "大预览＋Scopes" },
  { id: "focus", label: "专注", detail: "只留画面" },
];

export function WorkspaceControls({ layout, onPreset, onPatch, onReset }: WorkspaceControlsProps) {
  const currentLabel = layout.preset === "custom" ? "自订" : PRESETS.find((item) => item.id === layout.preset)?.label;
  return <details className="workspace-controls" data-testid="workspace-controls">
    <summary><span>▦</span><b>{currentLabel}工作区</b></summary>
    <div className="workspace-controls-popover">
      <div className="workspace-controls-heading"><div><strong>工作区配置</strong><small>只显示现在需要的工具</small></div><button type="button" onClick={onReset}>恢复简易</button></div>
      <div className="workspace-preset-grid">{PRESETS.map((item) => <button type="button" key={item.id} className={layout.preset === item.id ? "active" : ""} onClick={() => onPreset(item.id)}><b>{item.label}</b><small>{item.detail}</small></button>)}</div>
      <fieldset><legend>显示面板</legend>
        <label><input type="checkbox" checked={layout.mediaVisible} onChange={(event) => onPatch({ mediaVisible: event.target.checked })} />素材库</label>
        <label><input type="checkbox" checked={layout.inspectorVisible} onChange={(event) => onPatch({ inspectorVisible: event.target.checked })} />属性面板</label>
        <label><input type="checkbox" checked={layout.automationVisible} onChange={(event) => onPatch({ automationVisible: event.target.checked })} />自动剪辑</label>
        <label><input type="checkbox" checked={layout.timelineVisible} onChange={(event) => onPatch({ timelineVisible: event.target.checked })} />时间轴</label>
      </fieldset>
      <label className="workspace-text-size">界面字级<select value={layout.textSize} onChange={(event) => onPatch({ textSize: event.target.value as WorkspaceLayoutState["textSize"] })}><option value="large">大字（推荐）</option><option value="comfortable">标准</option></select></label>
      <p>拖拽面板边界即可改宽度与时间轴高度，配置会自动保存。</p>
    </div>
  </details>;
}
