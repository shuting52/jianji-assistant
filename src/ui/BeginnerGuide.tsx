import { useState } from "react";
import "./beginnerGuide.css";
import "./beginnerShortcuts.css";

interface BeginnerGuideProps {
  onClose: () => void;
  onChooseMedia: () => void;
}

const STEPS = [
  {
    number: "1",
    title: "先放进你拍的原始视频",
    body: "按中央的「加入视频开始剪」，可以一次选视频、照片和声音。直式或横式会自动判断，不用先设置尺寸。",
    visual: "＋",
  },
  {
    number: "2",
    title: "告诉它这支视频是哪一型",
    body: "选游戏、美食、旅游、Podcast 或让 剪辑助手工具 自己判断。片型会决定节奏、字幕、音乐与效果的取舍。",
    visual: "游戏 · 美食 · 旅游 · Podcast",
  },
  {
    number: "3",
    title: "按「一键自动完成」",
    body: "它会分析画面与语音，剪停顿、切场景、做字幕，并在适合时应用配乐、调色、转场、特效与跟踪。",
    visual: "✦ 一键自动完成",
  },
  {
    number: "4",
    title: "不满意就直接拖、改、删",
    body: "成品仍是完整可编辑 Timeline。拖片段、改字幕或删除都能复原；完成后按右上角「输出视频」。",
    visual: "拖拽微调 → 输出视频",
  },
] as const;

export function BeginnerGuide({ onClose, onChooseMedia }: BeginnerGuideProps) {
  const [step, setStep] = useState(0);
  const current = STEPS[step];
  const finish = (chooseMedia: boolean) => {
    onClose();
    if (chooseMedia) window.setTimeout(onChooseMedia, 0);
  };
  return <div className="beginner-guide-backdrop" role="presentation">
    <section className="beginner-guide" role="dialog" aria-modal="true" aria-labelledby="beginner-guide-title" data-testid="beginner-guide">
      <button type="button" className="guide-close" onClick={() => finish(false)} aria-label="关闭新手教学">×</button>
      <header>
        <span>第一次用剪辑软件也没问题</span>
        <h2 id="beginner-guide-title">四步完成第一支视频</h2>
        <p>不用先学 Timeline，也不用串 API。</p>
      </header>
      <div className="guide-progress" aria-label={`第 ${step + 1} 步，共 ${STEPS.length} 步`}>
        {STEPS.map((item, index) => <button type="button" key={item.number} className={index === step ? "active" : index < step ? "done" : ""} onClick={() => setStep(index)} aria-label={`前往第 ${item.number} 步`}>{index < step ? "✓" : item.number}</button>)}
      </div>
      <div className="guide-card">
        <div className={`guide-visual guide-visual-${step + 1}`} aria-hidden="true"><b>{current.visual}</b></div>
        <div><span>步骤 {current.number}</span><h3>{current.title}</h3><p>{current.body}</p></div>
      </div>
      {step === 3 && <div className="guide-shortcuts" aria-label="常用快捷键">
        <span><kbd>Space</kbd> 播放</span><span><kbd>B</kbd> 切开</span><span><kbd>Delete</kbd> 删除补空隙</span><span><kbd>Ctrl Z</kbd> 复原</span>
      </div>}
      <footer>
        <button type="button" className="guide-skip" onClick={() => finish(false)} data-testid="guide-skip">先自己试试看</button>
        <div>
          {step > 0 && <button type="button" className="guide-back" onClick={() => setStep((value) => value - 1)}>上一步</button>}
          {step < STEPS.length - 1
            ? <button type="button" className="guide-next" onClick={() => setStep((value) => value + 1)}>下一步</button>
            : <button type="button" className="guide-next" onClick={() => finish(true)} data-testid="guide-choose-media">开始选视频</button>}
        </div>
      </footer>
    </section>
  </div>;
}
