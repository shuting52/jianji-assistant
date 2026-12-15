import { useRef } from "react";
import "./firstProjectStart.css";

interface FirstProjectStartProps {
  isDesktop: boolean;
  onImport: (files: File[]) => void;
  onDesktopImport?: () => void;
  onOpenProject?: () => void;
  onExploreDemo: () => void;
  onHelp: () => void;
  onConnectAgent?: () => void;
}

export function FirstProjectStart({ isDesktop, onImport, onDesktopImport, onOpenProject, onExploreDemo, onHelp, onConnectAgent }: FirstProjectStartProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const chooseMedia = () => onDesktopImport ? onDesktopImport() : inputRef.current?.click();

  return (
    <section className="first-project-start" data-testid="first-project-start" aria-labelledby="first-project-title">
      <div className="first-project-glow" aria-hidden="true" />
      <div className="first-project-card">
        <div className="first-project-kicker"><span>✦</span> 不用先学剪辑软件</div>
        <h1 id="first-project-title">把视频丢进来，<br /><em>剪辑助手工具 帮你剪好。</em></h1>
        <p>自动判断直式或横式、分析画面与语音、应用节奏、字幕、配乐与效果。完成后每一段都能自己改。</p>

        <button type="button" className="first-project-import" onClick={chooseMedia} data-testid="import-media-button" data-beginner-action="加入视频">
          <span aria-hidden="true">＋</span>
          <strong>加入视频开始剪</strong>
          <small>可一次选多个视频、照片或录音</small>
        </button>
        <input
          ref={inputRef}
          className="visually-hidden"
          type="file"
          accept="video/*,audio/*,image/*"
          multiple
          data-testid="media-input"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            if (files.length) onImport(files);
            event.currentTarget.value = "";
          }}
        />
        <div className="first-project-drop-hint"><span aria-hidden="true">⇣</span> 也可以直接把文档拖到这个窗口</div>
        {isDesktop && onConnectAgent && <button type="button" className="first-project-agent" onClick={onConnectAgent} data-testid="welcome-agent-connect"><span>✦</span><strong>想让 AI 看懂题材？连接 Codex／Claude Code</strong><small>沿用自己的订阅 · 不用 API key</small></button>}

        <ol className="first-project-steps" aria-label="自动剪辑流程">
          <li><b>1</b><span><strong>加入视频</strong><small>自动判断直横与素材</small></span></li>
          <li><b>2</b><span><strong>选择片型</strong><small>游戏、美食、旅游、Podcast…</small></span></li>
          <li><b>3</b><span><strong>一键完成</strong><small>剪完仍可拖拽微调</small></span></li>
        </ol>

        <div className="first-project-secondary" aria-label="其他开始方式">
          {isDesktop && onOpenProject && <button type="button" onClick={onOpenProject}>打开之前的项目</button>}
          <button type="button" onClick={onExploreDemo} data-testid="explore-editor-button">先看看剪辑界面</button>
          <button type="button" onClick={onHelp}>看 30 秒教学</button>
        </div>
        <div className="first-project-trust"><span>✓ 素材留在本地</span><span>✓ 原生自动剪辑不花 AI 额度</span><span>✓ 随时可复原</span></div>
      </div>
    </section>
  );
}
