import { useEffect, useRef, useState } from "react";
import type { NativeEditingPolicy } from "../application/nativeAutopilotPolicy";
import "./autoEditDialog.css";

interface AutoEditDialogProps {
  onClose: () => void;
  onStart: (policy: NativeEditingPolicy) => void;
}

export function AutoEditDialog({ onClose, onStart }: AutoEditDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitted = useRef(false);
  const [format, setFormat] = useState<"longform" | "shorts">();
  const [preserveStyle, setPreserveStyle] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);
  return <dialog ref={dialog} className="auto-edit-dialog" aria-labelledby="auto-edit-title" onCancel={onClose}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!format || submitted.current) return;
      submitted.current = true;
      onStart({ format, ownership: preserveStyle ? "manual" : "automatic" });
    }}>
      <header><h2 id="auto-edit-title">先做一版本地粗剪</h2><button type="button" aria-label="关闭粗剪设置" onClick={onClose}>×</button></header>
      <p>剪停顿、排节奏、加可编辑字幕与配乐。完成后仍可逐段调整。</p>
      <fieldset className="auto-edit-formats"><legend>这次要剪什么？</legend>
        <label><input type="radio" name="edit-format" value="longform" checked={format === "longform"} onChange={() => setFormat("longform")} /><span><strong>长片</strong><small>白字、黑底，字幕颜色一致</small></span></label>
        <label><input type="radio" name="edit-format" value="shorts" checked={format === "shorts"} onChange={() => setFormat("shorts")} /><span><strong>Shorts／Reels</strong><small>沿用所选题材的字幕样式</small></span></label>
      </fieldset>
      <label className="auto-edit-preserve"><input type="checkbox" checked={preserveStyle} onChange={(event) => setPreserveStyle(event.target.checked)} /><span>保留字幕样式与原边界转场<small>字幕文本仍会重新识别取代，可一次复原。不把原转场复制到新切口。</small></span></label>
      <p className="auto-edit-note">这是本地规则式粗剪，不包含 Codex／Claude 的画面分析。片型不会改变画幅；新切口不自动加转场。设置只用于这一次。</p>
      <footer><button type="button" onClick={onClose}>取消</button><button type="submit" disabled={!format}>开始粗剪</button></footer>
    </form>
  </dialog>;
}
