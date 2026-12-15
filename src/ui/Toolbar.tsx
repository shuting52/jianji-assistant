import type { ReactNode } from "react";
import type { RecoveryState } from "../desktop/useProjectRecovery";
import { formatTime } from "../lib/format";
import { EDITOR_THEMES, THEME_LABELS, type EditorTheme } from "./theme";

interface ToolbarProps {
  projectName: string;
  hasUserMedia: boolean;
  workspaceMode: "welcome" | "editor";
  theme: EditorTheme;
  onThemeChange: (theme: EditorTheme) => void;
  dirty: boolean;
  recoveryState: RecoveryState;
  playhead: number;
  canUndo: boolean;
  canRedo: boolean;
  isDesktop: boolean;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExport: () => void;
  onExportOpenExrSequence?: () => void;
  onExportAlphaMaster?: () => void;
  onOpenAgentConnect: () => void;
  onAutoEdit?: () => void;
  autoEditBusy?: boolean;
  autoEditUnavailableReason?: string;
  onMobileRemote?: () => void;
  mobileRemoteActive?: boolean;
  mobileRemoteCount?: number;
  onCheckUpdates: () => void;
  onDirectorConsole: () => void;
  onHelp: () => void;
  workspaceControls?: ReactNode;
}

export function Toolbar({
  projectName,
  hasUserMedia,
  workspaceMode,
  theme,
  onThemeChange,
  dirty,
  recoveryState,
  playhead,
  canUndo,
  canRedo,
  isDesktop,
  onNew,
  onOpen,
  onSave,
  onUndo,
  onRedo,
  onExport,
  onExportOpenExrSequence,
  onExportAlphaMaster,
  onOpenAgentConnect,
  onAutoEdit,
  autoEditBusy = false,
  autoEditUnavailableReason,
  onMobileRemote,
  mobileRemoteActive,
  mobileRemoteCount,
  onCheckUpdates,
  onDirectorConsole,
  onHelp,
  workspaceControls,
}: ToolbarProps) {
  const saveLabel = dirty
    ? recoveryState === "saving" ? "正在保护变更" : "保存项目"
    : "已安全保存";

  return (
    <header className="toolbar" data-testid="editor-toolbar">
      <div className="brand-lockup">
        <div className="brand-mark" aria-hidden="true"><span>✦</span></div>
        <div className="brand-copy">
          <strong>剪辑助手工具</strong>
          <span>2027新年版 · 自动剪辑工作台</span>
        </div>
      </div>

      <div className="project-flow">
        <div className="project-heading">
          <span className={`status-dot ${dirty ? "dirty" : ""}`} aria-hidden="true" />
          <strong>{projectName}</strong>
          <small>{dirty ? "尚未保存" : "已保存"} · {formatTime(playhead)}</small>
        </div>
        <ol className="quick-flow" aria-label="四步完成视频">
          <li className={hasUserMedia ? "done" : "current"} data-flow-step="1"><b>1</b><span>加入素材</span></li>
          <li className={hasUserMedia ? "current" : ""} data-flow-step="2"><b>2</b><span>自动剪辑</span></li>
          <li><b>3</b><span>拖拽微调</span></li>
          <li><b>4</b><span>输出视频</span></li>
        </ol>
      </div>

      <nav className="toolbar-actions" aria-label="主要操作">
        {workspaceMode === "editor" && <div className="history-actions" aria-label="复原与重做">
          <button type="button" className="round-action" onClick={onUndo} disabled={!canUndo} data-testid="undo-button" title="复原（Ctrl/Cmd+Z）" aria-label="复原">↶</button>
          <button type="button" className="round-action" onClick={onRedo} disabled={!canRedo} data-testid="redo-button" title="重做（Ctrl/Cmd+Shift+Z）" aria-label="重做">↷</button>
        </div>}

        <button type="button" className="secondary-action help-action" onClick={onHelp} data-testid="beginner-guide-button"><span>?</span> 怎么用</button>
        {workspaceMode === "editor" && onAutoEdit && <button
          type="button"
          className="secondary-action auto-edit-action"
          onClick={onAutoEdit}
          disabled={autoEditBusy || !hasUserMedia || Boolean(autoEditUnavailableReason)}
          title={autoEditUnavailableReason ?? (hasUserMedia ? "分析画面与语音，自动完成第一版剪辑" : "请先加入自己的视频")}
          data-testid="semantic-edit-button"
          data-beginner-action="一键自动完成"
        ><span>✦</span> {autoEditBusy ? "自动剪辑中…" : "自动剪辑"}</button>}
        {workspaceMode === "editor" && <details className="project-menu">
          <summary>更多</summary>
          <div className="project-menu-popover">
            {isDesktop && <button type="button" onClick={onOpenAgentConnect} data-testid="open-agent-connect-button"><span>✦</span><div>连接自动剪辑<small>让 Video Autopilot 安全操作当前项目</small></div></button>}
            {onMobileRemote && <button type="button" onClick={onMobileRemote} data-testid="mobile-remote-button"><span>▣</span><div>{mobileRemoteCount ? `${mobileRemoteCount} 台已连接` : mobileRemoteActive ? "等待手机" : "手机连接"}<small>扫一次 QR，之后自动连接</small></div></button>}
            <details className="project-menu-group">
              <summary>项目、工作区与高级</summary>
              <div className="project-menu-group-body">
                {workspaceControls}
                <strong>外观与工作区</strong>
                <div className="theme-control">
                  <span className={`theme-dot ${theme}`} aria-hidden="true" />
                  <label htmlFor="editor-theme">界面配色</label>
                  <select
                    id="editor-theme"
                    value={theme}
                    onChange={(event) => onThemeChange(event.target.value as EditorTheme)}
                    data-testid="theme-select"
                  >
                    {EDITOR_THEMES.map((item) => <option key={item} value={item}>{THEME_LABELS[item]}</option>)}
                  </select>
                </div>
                <button type="button" onClick={(event) => { const menu = event.currentTarget.closest<HTMLDetailsElement>("details.project-menu"); if (menu) menu.open = false; onDirectorConsole(); }} data-testid="director-console-button"><span>◉</span><div>导演台<small>标记重点并集中审片</small></div></button>
                {isDesktop && <>
                  <strong>项目与连接</strong>
                  <button type="button" onClick={onNew} data-testid="new-project-button"><span>＋</span><div>添加空白项目<small>从零开始剪一支视频</small></div></button>
                  <button type="button" onClick={onOpen} data-testid="open-project-button"><span>⌂</span><div>打开项目<small>继续之前的工作</small></div></button>
                  <button type="button" onClick={onSave} data-testid="save-project-button" title="保存（Ctrl/Cmd+S；另存新档 Ctrl/Cmd+Shift+S）"><span>✓</span><div>{saveLabel}<small>保留当前所有修改</small></div></button>
                  <button type="button" onClick={onCheckUpdates}><span>↥</span><div>检查更新<small>下载后由你决定是否安装</small></div></button>
                </>}
                {isDesktop && onExportOpenExrSequence && <>
                  <strong>专业输出</strong>
                  <button type="button" onClick={onExportOpenExrSequence} disabled={!hasUserMedia} data-testid="render-openexr-sequence-button"><span>▧</span><div>OpenEXR 影格串行<small>场景线性 RGBA32F · 无音频</small></div></button>
                  {onExportAlphaMaster && <button type="button" onClick={onExportAlphaMaster} disabled={!hasUserMedia} data-testid="render-alpha-master-button"><span>◈</span><div>透明背景 Alpha 主档<small>ProRes 4444 · 高比特 Alpha · 24-bit PCM</small></div></button>}
                </>}
              </div>
            </details>
          </div>
        </details>}

        {workspaceMode === "editor" && <button type="button" className="primary-button export-action" onClick={onExport} disabled={!hasUserMedia} title={hasUserMedia ? (isDesktop ? "输出完成视频" : "下载项目档（.editkin.json）；网页版无法输出视频，请用桌面版") : "请先加入自己的视频"} data-testid="render-button" data-beginner-action="输出视频">
          <span className="button-step">4</span>{isDesktop ? "输出视频" : "导出项目"}
        </button>}
      </nav>
    </header>
  );
}
