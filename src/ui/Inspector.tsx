import { lazy, Suspense, useRef, useState } from "react";
import { useNativeWheelScroll } from "./wheelScroll";
import { cssFontFamily, resolveBundledFontFace } from "../typography/fontFaces";
import { LOOK_PRESETS, TEXT_STYLE_PRESETS, TRANSITION_PRESETS } from "../creative/corePack";
import { initializeWave2Registry, mediaFrameLayout } from "../creative/wave2Registry";
import { initializeStudioCreativeAssets, STUDIO_MOTION_ASSETS } from "../creative/studioAssets";
import type { PluginRegistrySummary } from "../desktop/types";
import type { CaptionCue, CaptionStyle, ChromaKeySettings, ClipCreativeState, ClipExpressionProperty, ClipLayout, ClipMask, ClipLayerState, ColorAdjustments, FloatingVideoFrame, HaoExpressionSource, KeyframeEasing, MaskShapeKind, MediaAsset, MotionGraphic, MotionGraphicKind, MotionGraphicPresetSeed, MotionTrack, NativeEffectInstance, NormalizedRect, ParticleSimulationSettings, Scene25dSettings, TimelineClip, TimelineTrack, Transform2D, Transform3D } from "../domain/types";
import type { MotionClipPresetId } from "../motion/motionClipPresets";
import type { FloatingFrameScenePresetId } from "../motion/floatingFrameScenes";
import { formatTime } from "../lib/format";
import { createTransformMotionBlurInstance, isTransformMotionBlurInstance } from "../domain/transformMotionBlur";
import { LayerExpressionPanel } from "./LayerExpressionPanel";
import { CaptionPresetGallery, CreativePresetGallery } from "./PresetPreviewGallery";
import { Scene25dLightControls } from "./Scene25dLightControls";
import type { AutoRotoRuntimeStatus } from "./autoRotoRuntimeStatus";
import "./inspectorDiscovery.css";
import "./captionEditor.css";
import "./creatorToolSurface.css";
import "./displayType.css";

const MotionStudio = lazy(() => import("./MotionStudio"));
const MaskStudio = lazy(() => import("./MaskStudio"));

const PIP_PRESETS: Array<{ name: string; layout: ClipLayout }> = [
  { name: "右上角", layout: { crop: { x: 0, y: 0, width: 1, height: 1 }, viewport: { x: 0.66, y: 0.06, width: 0.29, height: 0.29 } } },
  { name: "左上角", layout: { crop: { x: 0, y: 0, width: 1, height: 1 }, viewport: { x: 0.05, y: 0.06, width: 0.29, height: 0.29 } } },
  { name: "右下角", layout: { crop: { x: 0, y: 0, width: 1, height: 1 }, viewport: { x: 0.66, y: 0.65, width: 0.29, height: 0.29 } } },
  { name: "左右分割", layout: { crop: { x: 0, y: 0, width: 1, height: 1 }, viewport: { x: 0.51, y: 0, width: 0.49, height: 1 } } },
];

type ClipTool = "adjust" | "text" | "look" | "effect" | "transition" | "mask" | "pip";

export const CLIP_TOOL_ITEMS = [
  ["adjust", "◐", "调整"], ["text", "T", "文本"], ["look", "◒", "滤镜"], ["effect", "✦", "特效"],
  ["transition", "⇄", "转场剪法"], ["mask", "◒", "遮罩"], ["pip", "▣", "画中画"],
] as const satisfies ReadonlyArray<readonly [ClipTool, string, string]>;
export const CLIP_TOOLS_DEFAULT_OPEN = false;

interface InspectorProps {
  projectFps: number;
  playhead: number;
  clip?: TimelineClip;
  asset?: MediaAsset;
  previewSource?: string;
  caption?: CaptionCue;
  captionStyle: CaptionStyle;
  tracks: TimelineTrack[];
  canTransitionIn: boolean;
  canTransitionOut: boolean;
  onMove: (time: number) => void;
  onTrackChange: (trackId: string) => void;
  onVolumeChange: (volume: number) => void;
  onTrimStart: () => void;
  onTrimEnd: () => void;
  onTransformChange: (patch: Partial<Transform2D>) => void;
  scene25d?: Scene25dSettings;
  onScene25dToggle: (enabled: boolean) => void;
  onScene25dChange: (settings: Scene25dSettings) => void;
  onTransform3dChange: (patch: Partial<Transform3D>) => void;
  onSetFloatingFrame?: (frame?: FloatingVideoFrame) => void;
  onApplyFloatingScene?: (preset: FloatingFrameScenePresetId) => void;
  portraitCanvas?: boolean;
  onApplyClipMotionPreset?: (preset: MotionClipPresetId) => void;
  particleSimulation?: ParticleSimulationSettings;
  onParticleSimulationToggle: (enabled: boolean) => void;
  onParticleSimulationChange: (settings: ParticleSimulationSettings) => void;
  onLayerChange: (patch: Partial<ClipLayerState>) => void;
  onExpressionChange: (property: ClipExpressionProperty, expression: HaoExpressionSource | null) => void;
  onMediaFrameApply: (layout: ClipLayout, name: string) => void;
  onColorChange: (patch: Partial<ColorAdjustments>) => void;
  onCreativeChange: (patch: { lookPresetId?: string | null; effectPresetIds?: string[]; transitionIn?: ClipCreativeState["transitionIn"] | null; transitionOut?: ClipCreativeState["transitionOut"] | null }) => void;
  onNativeEffectAdd: (instance: NativeEffectInstance) => void;
  onNativeEffectUpdate: (instanceId: string, patch: Partial<Pick<NativeEffectInstance, "enabled" | "parameters">>) => void;
  onNativeEffectReorder: (instanceId: string, toIndex: number) => void;
  onNativeEffectRemove: (instanceId: string) => void;
  onAddKeyframe: () => void;
  onKeyframeEasingChange: (keyframeId: string, easing: KeyframeEasing) => void;
  onDeleteKeyframe: (keyframeId: string) => void;
  motionTracks: MotionTrack[];
  trackingBusy: boolean;
  trackingSelectionActive: boolean;
  trackingSelection?: NormalizedRect;
  onBeginMotionTrack: () => void;
  onCorrectMotionTrack: (trackId: string) => void;
  onDeleteMotionTrack: (trackId: string) => void;
  onAddMotionGraphic: (kind: MotionGraphicKind, trackId?: string, seed?: MotionGraphicPresetSeed) => void;
  motionGraphics: MotionGraphic[];
  onUpdateMotionGraphic: (graphicId: string, patch: Partial<Omit<MotionGraphic, "schema" | "id">>) => void;
  onDeleteMotionGraphic: (graphicId: string) => void;
  onCaptionChange: (patch: Partial<Pick<CaptionCue, "text" | "start" | "duration">> & { translation?: CaptionCue["translation"] | null }) => void;
  onCaptionStyleChange: (presetId: string) => void;
  onCaptionStylePatch: (patch: Partial<CaptionStyle>) => void;
  onOpenColorWorkspace: () => void;
  onAddCaption: () => void;
  onMakePictureInPicture: (layout?: ClipLayout, name?: string) => void;
  onAddMask: (kind: MaskShapeKind) => void;
  onUpdateMask: (maskId: string, patch: Partial<Omit<ClipMask, "id">>) => void;
  onDeleteMask: (maskId: string) => void;
  onBindMaskTrack: (maskId: string, trackId?: string) => void;
  onSetMaskKeyframe: (maskId: string) => void;
  onFreezeMask: (maskId: string) => void;
  onAutoRotoMask: (maskId: string) => void;
  onQuickAutoRoto: () => void;
  onChromaKeyChange: (settings?: ChromaKeySettings) => void;
  autoRotoBusy: boolean;
  autoRotoRuntimeStatus: AutoRotoRuntimeStatus;
  pluginRegistry?: PluginRegistrySummary;
}

export function Inspector({ playhead, projectFps, clip, asset, previewSource, caption, captionStyle, tracks, canTransitionIn, canTransitionOut, onMove, onTrackChange, onVolumeChange, onTrimStart, onTrimEnd, onTransformChange, scene25d, onScene25dToggle, onScene25dChange, onTransform3dChange, onSetFloatingFrame, onApplyFloatingScene, portraitCanvas, onApplyClipMotionPreset, particleSimulation, onParticleSimulationToggle, onParticleSimulationChange, onLayerChange, onExpressionChange, onMediaFrameApply, onColorChange, onCreativeChange, onNativeEffectAdd, onNativeEffectUpdate, onNativeEffectReorder, onNativeEffectRemove, onAddKeyframe, onKeyframeEasingChange, onDeleteKeyframe, motionTracks, trackingBusy, trackingSelectionActive, trackingSelection, onBeginMotionTrack, onCorrectMotionTrack, onDeleteMotionTrack, onAddMotionGraphic, motionGraphics, onUpdateMotionGraphic, onDeleteMotionGraphic, onCaptionChange, onCaptionStyleChange, onCaptionStylePatch, onOpenColorWorkspace, onAddCaption, onMakePictureInPicture, onAddMask, onUpdateMask, onDeleteMask, onBindMaskTrack, onSetMaskKeyframe, onFreezeMask, onAutoRotoMask, onQuickAutoRoto, onChromaKeyChange, autoRotoBusy, autoRotoRuntimeStatus, pluginRegistry }: InspectorProps) {
  initializeStudioCreativeAssets();
  const wave2 = initializeWave2Registry();
  const [motionStudioOpened, setMotionStudioOpened] = useState(false);
  const [clipToolsOpened, setClipToolsOpened] = useState(false);
  const [quickToolsOpened, setQuickToolsOpened] = useState(CLIP_TOOLS_DEFAULT_OPEN);
  const [engineToolsOpened, setEngineToolsOpened] = useState(Boolean(scene25d?.enabled || particleSimulation?.enabled));
  const [clipTool, setClipTool] = useState<ClipTool>("adjust");
  const [captionToolsOpened, setCaptionToolsOpened] = useState(false);
  const creatorTabs = useRef<HTMLElement>(null);
  useNativeWheelScroll(creatorTabs, "horizontal", caption ? "caption" : clip?.id);
  return (
    <aside className="panel inspector" aria-label="检查器">
      <div className="panel-title inspector-title">
        <div>
          <span className="eyebrow">当前选择</span>
          <h2>{caption ? "调整字幕" : "调整片段"}</h2>
        </div>
        <span className="live-pill">即时预览</span>
      </div>
      {caption ? (
        <div className="inspector-body" data-testid="caption-inspector">
          <div className="selected-card">
            <div className="selected-icon">T</div>
            <div><strong>{caption.text}</strong><span>字幕 · {formatTime(caption.duration)}</span></div>
          </div>
          <label className="field-label">第一行 · 原文
            <textarea value={caption.text} onChange={(event) => onCaptionChange({ text: event.target.value })} data-testid="caption-text-input" />
          </label>
          {caption.translation ? <div className="caption-translation-editor" data-testid="caption-translation-editor">
            <label className="field-label">第二行 · {caption.translation.language === "en" ? "英文翻译" : caption.translation.language}
              <textarea value={caption.translation.text} onChange={(event) => onCaptionChange({ translation: { ...caption.translation!, text: event.target.value } })} data-testid="caption-translation-input" />
            </label>
            <button type="button" onClick={() => onCaptionChange({ translation: null })}>改回单语字幕</button>
          </div> : <p className="caption-bilingual-hint">需要双语？在「更多一键功能 → 字幕类型」选择「原文＋英文双语」。</p>}
          <button type="button" className="preview-center-entry caption" onClick={() => setCaptionToolsOpened(true)} data-testid="caption-preview-entry"><span aria-hidden="true"><i>字</i><i>Aa</i><i>黑底</i></span><b><strong>打开字幕样式预览</strong><small>字体、颜色、描边、半透明黑底都能直接看</small></b><em>查看 →</em></button>
          <details className="inspector-section" data-testid="caption-advanced" open={captionToolsOpened}>
            <summary onClick={(event) => { event.preventDefault(); setCaptionToolsOpened((opened) => !opened); }}>更多字幕设置 <small>风格、字体、时间</small></summary>
            <div className="inspector-advanced-body">
              <label className="field-label">文本风格
                <select className="visually-hidden" value={captionStyle.presetId} onChange={(event) => onCaptionStyleChange(event.target.value)} data-testid="text-style-select">
                  {TEXT_STYLE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                </select>
                <CaptionPresetGallery selected={captionStyle.presetId} onSelect={onCaptionStyleChange} />
              </label>
              <label className="field-label">内置开源字体
                <select value={captionStyle.fontFamily} onChange={(event) => onCaptionStylePatch({ fontFamily: event.target.value })} data-testid="font-family-select"><option value="Noto Sans SC">Noto Sans SC · 繁中主字体</option><option value="Noto Serif SC">Noto Serif SC · 杂志衬线</option><option value="LXGW WenKai Mono TC">霞鹜文楷 Mono TC</option><option value="Bebas Neue">Bebas Neue · 英文标题</option><option value="Fredoka">Fredoka · 活泼字卡</option></select>
              </label>
              <div className="caption-emphasis-row"><label><input type="checkbox" checked={captionStyle.bold} onChange={(event) => onCaptionStylePatch({ bold: event.target.checked })} /> 粗体</label><label><input type="checkbox" checked={captionStyle.italic} onChange={(event) => onCaptionStylePatch({ italic: event.target.checked })} /> 斜体</label></div>
              <div className="field-label">字幕颜色与底色
                <div className="caption-color-grid"><label>文本色 <input type="color" value={captionStyle.color.slice(0, 7)} onChange={(event) => onCaptionStylePatch({ color: event.target.value.toUpperCase() })} /></label><label>描边色 <input type="color" value={captionStyle.outlineColor.slice(0, 7)} onChange={(event) => onCaptionStylePatch({ outlineColor: event.target.value.toUpperCase() })} /></label><label>底色 <input type="color" value={captionStyle.backgroundColor.slice(0, 7)} onChange={(event) => onCaptionStylePatch({ backgroundColor: `${event.target.value.toUpperCase()}${captionStyle.backgroundColor.slice(7, 9) || "99"}` })} /></label><label>字级 <input type="number" min="18" max="160" value={captionStyle.fontSize} onChange={(event) => onCaptionStylePatch({ fontSize: Number(event.target.value) })} /></label></div>
                <div className="caption-background-presets" aria-label="字幕半透明背景"><button type="button" onClick={() => onCaptionStylePatch({ backgroundColor: "#00000000" })}>无底色</button><button type="button" onClick={() => onCaptionStylePatch({ backgroundColor: "#00000066" })}>黑底 40%</button><button type="button" onClick={() => onCaptionStylePatch({ backgroundColor: "#000000A6" })}>黑底 65%</button><button type="button" onClick={() => onCaptionStylePatch({ backgroundColor: "#000000CC" })}>黑底 80%</button></div>
                <label className="caption-opacity">底色透明度 <input type="range" min="0" max="100" value={Math.round((parseInt(captionStyle.backgroundColor.slice(7, 9) || "00", 16) / 255) * 100)} onChange={(event) => onCaptionStylePatch({ backgroundColor: `${captionStyle.backgroundColor.slice(0, 7)}${Math.round(Number(event.target.value) * 2.55).toString(16).padStart(2, "0").toUpperCase()}` })} /><span>{Math.round((parseInt(captionStyle.backgroundColor.slice(7, 9) || "00", 16) / 255) * 100)}%</span></label>
              </div>
              {caption.translation && <div className="caption-translation-style" data-testid="caption-translation-style">
                <strong>第二行翻译样式</strong>
                <label className="field-label">翻译字体
                  <select value={captionStyle.translationFontFamily} onChange={(event) => onCaptionStylePatch({ translationFontFamily: event.target.value })} data-testid="translation-font-family-select"><option value="Noto Sans SC">Noto Sans SC · 清楚易读</option><option value="Noto Serif SC">Noto Serif SC · 杂志衬线</option><option value="LXGW WenKai Mono TC">霞鹜文楷 Mono TC</option><option value="Bebas Neue">Bebas Neue · 英文标题</option><option value="Fredoka">Fredoka · 活泼圆体</option></select>
                </label>
                <div className="caption-color-grid"><label>翻译色 <input type="color" value={captionStyle.translationColor.slice(0, 7)} onChange={(event) => onCaptionStylePatch({ translationColor: event.target.value.toUpperCase() })} /></label><label>翻译字级 <input type="number" min="14" max="140" value={captionStyle.translationFontSize} onChange={(event) => onCaptionStylePatch({ translationFontSize: Number(event.target.value) })} /></label></div>
                <div className="caption-emphasis-row"><label><input type="checkbox" checked={captionStyle.translationBold} onChange={(event) => onCaptionStylePatch({ translationBold: event.target.checked })} /> 翻译粗体</label><label><input type="checkbox" checked={captionStyle.translationItalic} onChange={(event) => onCaptionStylePatch({ translationItalic: event.target.checked })} /> 翻译斜体</label></div>
              </div>}
              <label className="field-label">从第几秒出现
                <div className="number-field"><input type="number" min="0" step="0.1" value={caption.start} onChange={(event) => onCaptionChange({ start: Number(event.target.value) })} /><span>sec</span></div>
              </label>
              <label className="field-label">显示多久
                <div className="number-field"><input type="number" min="0.1" step="0.1" value={caption.duration} onChange={(event) => onCaptionChange({ duration: Number(event.target.value) })} /><span>sec</span></div>
              </label>
              <div className="metric-grid"><div><span>结束时间</span><strong>{formatTime(caption.start + caption.duration)}</strong></div><div><span>输出方式</span><strong>直接刻录</strong></div></div>
            </div>
          </details>
        </div>
      ) : clip && asset ? (
        <div className="inspector-body">
          <div className="selected-card">
            <div className="selected-icon">▶</div>
            <div><strong>{asset.name}</strong><span>视频片段 · {formatTime(clip.duration)}</span></div>
          </div>
          <details className="inspector-section professional-engine-tools" data-testid="professional-engine-tools" open={engineToolsOpened} onToggle={(event) => setEngineToolsOpened(event.currentTarget.open)}>
            <summary>高级特效 <small>2.5D 场景、景深与粒子仿真</small></summary>
            <div className="professional-engine-tools-body">
          <details className="inspector-section scene-25d-controls" data-testid="scene-25d-controls" open={Boolean(scene25d?.enabled)}>
            <summary>立体画面 <small>{scene25d?.enabled ? "即时预览已启用" : "让照片与视频产生前后景深度"}</small></summary>
            {!scene25d?.enabled ? <>
              <p className="scene-25d-note">把 1–8 个照片或视频放进同一个透视空间，可调深度、XYZ 旋转、父子图层、相机与方向光。视频会沿用原生 GPU 解码，不必先转成图片。</p>
              <button type="button" className="primary-tool-action" disabled={!['image', 'video'].includes(asset.kind)} onClick={() => onScene25dToggle(true)} data-testid="enable-scene-25d">启用 2.5D 场景</button>
              {!['image', 'video'].includes(asset.kind) && <small>2.5D 场景需要照片、透明 PNG 或视频素材。</small>}
            </> : <>
              <div className="tool-surface-heading"><strong>当前平面</strong><span>位置单位为场景 world unit</span></div>
              <div className="transform-grid">
                {(["X", "Y", "Z"] as const).map((axis, index) => <label key={`position-${axis}`}>位置 {axis}<input type="number" step="0.05" value={clip.transform3d?.position[index] ?? 0} onChange={(event) => onTransform3dChange({ position: (clip.transform3d?.position ?? [0, 0, 0]).map((value, item) => item === index ? Number(event.target.value) : value) as [number, number, number] })} /></label>)}
                {(["X", "Y", "Z"] as const).map((axis, index) => <label key={`rotation-${axis}`}>旋转 {axis}<input type="number" step="1" value={clip.transform3d?.rotationDegrees[index] ?? 0} onChange={(event) => onTransform3dChange({ rotationDegrees: (clip.transform3d?.rotationDegrees ?? [0, 0, 0]).map((value, item) => item === index ? Number(event.target.value) : value) as [number, number, number] })} /></label>)}
                {(["X", "Y", "Z"] as const).map((axis, index) => <label key={`scale-${axis}`}>缩放 {axis}<input type="number" min="0.01" step="0.05" value={clip.transform3d?.scale[index] ?? 1} onChange={(event) => onTransform3dChange({ scale: (clip.transform3d?.scale ?? [1, 1, 1]).map((value, item) => item === index ? Number(event.target.value) : value) as [number, number, number] })} /></label>)}
              </div>
              <div className="tool-surface-heading"><strong>场景</strong><span>所有平面共用同一台相机与灯光</span></div>
              <div className="transform-grid">
                <label>相机 Z<input type="number" step="0.1" value={scene25d.camera.position[2]} onChange={(event) => onScene25dChange({ ...scene25d, camera: { ...scene25d.camera, position: [scene25d.camera.position[0], scene25d.camera.position[1], Number(event.target.value)] } })} /></label>
                <label>视角<input type="number" min="2" max="178" step="1" value={scene25d.camera.verticalFovDegrees} onChange={(event) => onScene25dChange({ ...scene25d, camera: { ...scene25d.camera, verticalFovDegrees: Number(event.target.value) } })} /></label>
              </div>
              <Scene25dLightControls scene={scene25d} playhead={playhead} onChange={onScene25dChange} />
              <div className="lens-keyframe-controls" data-testid="scene-25d-camera-keyframes">
                <button type="button" className="mini-action" disabled={playhead <= 0 || scene25d.camera.keyframes.length >= 16}
                  onClick={() => {
                    const keyframe = { id: `camera-${Math.round(playhead * 1000)}`, time: playhead, position: [...scene25d.camera.position] as [number, number, number],
                      target: [...scene25d.camera.target] as [number, number, number], verticalFovDegrees: scene25d.camera.verticalFovDegrees, easing: "ease_in_out" as const };
                    const existing = scene25d.camera.keyframes.findIndex((candidate) => Math.abs(candidate.time - playhead) < .0005);
                    const keyframes = existing >= 0
                      ? scene25d.camera.keyframes.map((candidate, index) => index === existing ? { ...keyframe, id: candidate.id } : candidate)
                      : [...scene25d.camera.keyframes, keyframe].sort((left, right) => left.time - right.time);
                    onScene25dChange({ ...scene25d, camera: { ...scene25d.camera, keyframes } });
                  }}>◆ 在 {playhead.toFixed(2)}s 记录相机</button>
                {scene25d.camera.keyframes.map((keyframe) => <div className="lens-keyframe-row" key={keyframe.id}>
                  <span>{keyframe.time.toFixed(2)}s · Z {keyframe.position[2].toFixed(2)} · {keyframe.verticalFovDegrees.toFixed(0)}°</span>
                  <select aria-label={`${keyframe.time.toFixed(2)} 秒相机缓动`} value={keyframe.easing} onChange={(event) => onScene25dChange({ ...scene25d, camera: { ...scene25d.camera,
                    keyframes: scene25d.camera.keyframes.map((candidate) => candidate.id === keyframe.id ? { ...candidate, easing: event.target.value as KeyframeEasing } : candidate) } })}>
                    <option value="linear">线性</option><option value="hold">停格</option><option value="ease_in">慢进</option><option value="ease_out">慢出</option><option value="ease_in_out">平滑</option><option value="spring_soft">柔和弹性</option>
                  </select>
                  <button type="button" aria-label={`删除 ${keyframe.time.toFixed(2)} 秒相机关键帧`} onClick={() => onScene25dChange({ ...scene25d, camera: { ...scene25d.camera,
                    keyframes: scene25d.camera.keyframes.filter((candidate) => candidate.id !== keyframe.id) } })}>×</button>
                </div>)}
              </div>
              <div className="tool-surface-heading"><strong>镜头景深</strong><span>直接采样每个像素的真实深度</span></div>
              <div className="transform-grid">
                <label className="inspector-toggle-row"><span>启用景深</span><input type="checkbox" checked={scene25d.depthOfField.enabled} onChange={(event) => onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField, enabled: event.target.checked } })} data-testid="scene-25d-depth-of-field" /></label>
                <label>对焦距离<input type="number" min={scene25d.camera.near + .01} max={scene25d.camera.far - .01} step="0.05" value={scene25d.depthOfField.focusDistance} onChange={(event) => onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField, focusDistance: Number(event.target.value) } })} /></label>
                <label>散景强度<input type="number" min="0.1" max="16" step="0.1" value={scene25d.depthOfField.aperture} onChange={(event) => onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField, aperture: Number(event.target.value) } })} /></label>
                <label>最大半径<input type="number" min="1" max="32" step="1" value={scene25d.depthOfField.maxBlurRadius} onChange={(event) => onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField, maxBlurRadius: Number(event.target.value) } })} /></label>
              </div>
              <div className="lens-keyframe-controls" data-testid="scene-25d-lens-keyframes">
                <button type="button" className="mini-action" disabled={!scene25d.depthOfField.enabled || playhead <= 0 || scene25d.depthOfField.keyframes.length >= 16}
                  onClick={() => {
                    const keyframe = { id: `lens-${Math.round(playhead * 1000)}`, time: playhead, focusDistance: scene25d.depthOfField.focusDistance,
                      aperture: scene25d.depthOfField.aperture, maxBlurRadius: scene25d.depthOfField.maxBlurRadius, easing: "ease_in_out" as const };
                    const existing = scene25d.depthOfField.keyframes.findIndex((candidate) => Math.abs(candidate.time - playhead) < .0005);
                    const keyframes = existing >= 0
                      ? scene25d.depthOfField.keyframes.map((candidate, index) => index === existing ? { ...keyframe, id: candidate.id } : candidate)
                      : [...scene25d.depthOfField.keyframes, keyframe].sort((left, right) => left.time - right.time);
                    onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField, keyframes } });
                  }}>◆ 在 {playhead.toFixed(2)}s 记录镜头</button>
                {scene25d.depthOfField.keyframes.map((keyframe) => <div className="lens-keyframe-row" key={keyframe.id}>
                  <span>{keyframe.time.toFixed(2)}s · 焦点 {keyframe.focusDistance.toFixed(2)}</span>
                  <select aria-label={`${keyframe.time.toFixed(2)} 秒镜头缓动`} value={keyframe.easing} onChange={(event) => onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField,
                    keyframes: scene25d.depthOfField.keyframes.map((candidate) => candidate.id === keyframe.id ? { ...candidate, easing: event.target.value as KeyframeEasing } : candidate) } })}>
                    <option value="linear">线性</option><option value="hold">停格</option><option value="ease_in">慢进</option><option value="ease_out">慢出</option><option value="ease_in_out">平滑</option><option value="spring_soft">柔和弹性</option>
                  </select>
                  <button type="button" aria-label={`删除 ${keyframe.time.toFixed(2)} 秒镜头关键帧`} onClick={() => onScene25dChange({ ...scene25d, depthOfField: { ...scene25d.depthOfField,
                    keyframes: scene25d.depthOfField.keyframes.filter((candidate) => candidate.id !== keyframe.id) } })}>×</button>
                </div>)}
              </div>
              <p className="scene-25d-note">不透明视频平面会走 Depth32Float 遮挡与原生 GPU 景深；相机、灯光与镜头关键帧都依项目时间逐格采样。照片兼容路径仍限制非相交平面，Point／Spot Light 与混合模式会直接阻挡。</p>
              <button type="button" className="mini-action" onClick={() => onScene25dToggle(false)} data-testid="disable-scene-25d">退出 2.5D 场景</button>
            </>}
          </details>
          <details className="inspector-section scene-25d-controls" data-testid="particle-vfx-controls" open={Boolean(particleSimulation?.enabled)}>
            <summary>粒子特效 <small>{particleSimulation?.enabled ? "即时预览已启用" : "火花、漂浮粒子、能量点"}</small></summary>
            {!particleSimulation?.enabled ? <>
              <p className="scene-25d-note">加入可重播的即时粒子层；预览与输出共用同一个 fixed-seed GPU 仿真。</p>
              <button type="button" className="primary-tool-action" disabled={Boolean(scene25d?.enabled)} onClick={() => onParticleSimulationToggle(true)} data-testid="enable-particle-vfx">加入粒子特效</button>
              {scene25d?.enabled && <small>当前的屏幕空间粒子 v1 与 2.5D 场景分开运行，请先退出 2.5D。</small>}
            </> : <>
              <div className="tool-surface-heading"><strong>粒子外观与动作</strong><span>所有数值可即时预览</span></div>
              <div className="transform-grid">
                <label className="inspector-toggle-row"><span>限制作用区间</span><input type="checkbox" checked={Boolean(particleSimulation.timeline)} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, timeline: event.target.checked ? { start: Math.max(0, playhead), duration: Math.max(0.1, particleSimulation.lifetimeSeconds) } : undefined })} /></label>
                {particleSimulation.timeline ? <>
                  <label>开始秒数<input type="number" min="0" step="0.01" value={particleSimulation.timeline.start} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, timeline: { ...particleSimulation.timeline!, start: Number(event.target.value) } })} /></label>
                  <label>作用秒数<input type="number" min="0.034" step="0.01" value={particleSimulation.timeline.duration} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, timeline: { ...particleSimulation.timeline!, duration: Number(event.target.value) } })} /></label>
                </> : null}
                <label>每秒数量<input type="number" min="1" max="240" step="1" value={particleSimulation.ratePerSecond} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, ratePerSecond: Number(event.target.value) })} /></label>
                <label>存在秒数<input type="number" min="0.1" max="10" step="0.05" value={particleSimulation.lifetimeSeconds} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, lifetimeSeconds: Number(event.target.value) })} /></label>
                <label>粒子上限<input type="number" min="1" max="64" step="1" value={particleSimulation.maxParticles} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, maxParticles: Number(event.target.value) })} /></label>
                <label>粒子大小<input type="number" min="0.5" max="64" step="0.25" value={particleSimulation.radiusPixels} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, radiusPixels: Number(event.target.value) })} /></label>
                <label>起点 X<input type="number" min="0" max="1" step="0.01" value={particleSimulation.emitterPosition[0]} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, emitterPosition: [Number(event.target.value), particleSimulation.emitterPosition[1]] })} /></label>
                <label>起点 Y<input type="number" min="0" max="1" step="0.01" value={particleSimulation.emitterPosition[1]} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, emitterPosition: [particleSimulation.emitterPosition[0], Number(event.target.value)] })} /></label>
                <label>水平速度<input type="number" step="1" value={particleSimulation.initialVelocity[0]} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, initialVelocity: [Number(event.target.value), particleSimulation.initialVelocity[1]] })} /></label>
                <label>垂直速度<input type="number" step="1" value={particleSimulation.initialVelocity[1]} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, initialVelocity: [particleSimulation.initialVelocity[0], Number(event.target.value)] })} /></label>
                <label>重力<input type="number" step="1" value={particleSimulation.gravity[1]} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, gravity: [particleSimulation.gravity[0], Number(event.target.value)] })} /></label>
                <label>Seed<input type="number" min="0" max="4294967295" step="1" value={particleSimulation.seed} onChange={(event) => onParticleSimulationChange({ ...particleSimulation, seed: Number(event.target.value) })} /></label>
              </div>
              {(() => {
                const additional = particleSimulation.additionalEmitters ?? [];
                const totalParticles = particleSimulation.maxParticles + additional.reduce((sum, emitter) => sum + emitter.maxParticles, 0);
                const remainingParticles = 192 - totalParticles;
                const addEmitter = () => {
                  const ids = new Set(additional.map((emitter) => emitter.id));
                  let number = 2;
                  while (ids.has(`emitter-${number}`)) number += 1;
                  const palette = [
                    [0.1, 0.65, 1, 0.85], [0.76, 0.28, 1, 0.86], [1, 0.86, 0.35, 0.88],
                  ] as const;
                  onParticleSimulationChange({
                    ...particleSimulation,
                    additionalEmitters: [...additional, {
                      id: `emitter-${number}`,
                      timeline: { start: Math.max(0, playhead), duration: Math.max(0.1, Math.min(1.2, particleSimulation.lifetimeSeconds)) },
                      seed: (particleSimulation.seed + number * 7919) >>> 0,
                      ratePerSecond: Math.min(48, particleSimulation.ratePerSecond),
                      lifetimeSeconds: Math.min(1.25, particleSimulation.lifetimeSeconds),
                      maxParticles: Math.min(48, remainingParticles),
                      emitterPosition: [number % 2 ? 0.35 : 0.65, 0.68],
                      initialVelocity: [number % 2 ? -18 : 18, -64], gravity: [0, 78],
                      radiusPixels: Math.min(4, particleSimulation.radiusPixels),
                      color: [...palette[(number - 2) % palette.length]],
                    }],
                  });
                };
                return <div className="particle-emitter-stack" data-testid="particle-emitter-stack">
                  <div className="tool-surface-heading"><strong>发射器 {1 + additional.length} / 4</strong><span>总粒子预算 {totalParticles} / 192</span></div>
                  {additional.map((emitter, index) => {
                    const updateEmitter = (patch: Partial<typeof emitter>) => onParticleSimulationChange({
                      ...particleSimulation,
                      additionalEmitters: additional.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, ...patch } : candidate),
                    });
                    const colorValue = JSON.stringify(emitter.color);
                    return <details key={emitter.id} className="inspector-subsection" data-testid={`particle-emitter-${index + 2}`}>
                      <summary>发射器 {index + 2} <small>{emitter.timeline ? `${emitter.timeline.start.toFixed(2)}s · ${emitter.timeline.duration.toFixed(2)}s` : "全片"}</small></summary>
                      <div className="transform-grid">
                        <label>开始<input type="number" min="0" step="0.01" value={emitter.timeline?.start ?? 0} onChange={(event) => updateEmitter({ timeline: { start: Number(event.target.value), duration: emitter.timeline?.duration ?? 1.2 } })} /></label>
                        <label>作用秒数<input type="number" min="0.034" step="0.01" value={emitter.timeline?.duration ?? 1.2} onChange={(event) => updateEmitter({ timeline: { start: emitter.timeline?.start ?? 0, duration: Number(event.target.value) } })} /></label>
                        <label>每秒数量<input type="number" min="1" max="240" step="1" value={emitter.ratePerSecond} onChange={(event) => updateEmitter({ ratePerSecond: Number(event.target.value) })} /></label>
                        <label>粒子上限<input type="number" min="1" max={emitter.maxParticles + remainingParticles} step="1" value={emitter.maxParticles} onChange={(event) => updateEmitter({ maxParticles: Number(event.target.value) })} /></label>
                        <label>起点 X<input type="number" min="0" max="1" step="0.01" value={emitter.emitterPosition[0]} onChange={(event) => updateEmitter({ emitterPosition: [Number(event.target.value), emitter.emitterPosition[1]] })} /></label>
                        <label>起点 Y<input type="number" min="0" max="1" step="0.01" value={emitter.emitterPosition[1]} onChange={(event) => updateEmitter({ emitterPosition: [emitter.emitterPosition[0], Number(event.target.value)] })} /></label>
                        <label>水平速度<input type="number" step="1" value={emitter.initialVelocity[0]} onChange={(event) => updateEmitter({ initialVelocity: [Number(event.target.value), emitter.initialVelocity[1]] })} /></label>
                        <label>垂直速度<input type="number" step="1" value={emitter.initialVelocity[1]} onChange={(event) => updateEmitter({ initialVelocity: [emitter.initialVelocity[0], Number(event.target.value)] })} /></label>
                        <label>颜色<select value={colorValue} onChange={(event) => updateEmitter({ color: JSON.parse(event.target.value) as typeof emitter.color })}>
                          <option value="[0.1,0.65,1,0.85]">冰蓝</option><option value="[0.76,0.28,1,0.86]">霓虹紫</option><option value="[1,0.86,0.35,0.88]">金色</option><option value="[1,0.42,0.06,0.92]">暖橘</option>
                        </select></label>
                        <label>Seed<input type="number" min="0" max="4294967295" step="1" value={emitter.seed} onChange={(event) => updateEmitter({ seed: Number(event.target.value) })} /></label>
                      </div>
                      <button type="button" className="mini-action" onClick={() => onParticleSimulationChange({ ...particleSimulation, additionalEmitters: additional.filter((_, candidateIndex) => candidateIndex !== index) })}>移除此发射器</button>
                    </details>;
                  })}
                  <button type="button" className="mini-action" disabled={additional.length >= 3 || remainingParticles < 1} onClick={addEmitter} data-testid="add-particle-emitter">＋ 添加发射器</button>
                </div>;
              })()}
              <p className="scene-25d-note">最多 4 个、合计 192 颗的 2D 屏幕空间 executor；每个发射器有自己的时间、seed 与外观。3D 碰撞、流体与景深交互仍会明确阻挡。</p>
              <button type="button" className="mini-action" onClick={() => onParticleSimulationToggle(false)} data-testid="disable-particle-vfx">移除粒子特效</button>
            </>}
          </details>
            </div>
          </details>
          <details className="inspector-section clip-quick-tools" data-testid="clip-quick-tools" open={quickToolsOpened} onToggle={(event) => setQuickToolsOpened(event.currentTarget.open)}>
            <summary>片段工具 <small>先选一项，再直接看预览</small></summary>
            <div className="clip-quick-tools-body">
          <nav ref={creatorTabs} className="creator-tool-tabs" aria-label="片段工具" tabIndex={0}>
            {CLIP_TOOL_ITEMS.map(([id, icon, label]) => <button key={id} type="button" className={clipTool === id ? "active" : ""} aria-pressed={clipTool === id} data-testid={id === "look" ? "effect-preview-entry" : undefined} onClick={() => setClipTool(id)}><b>{icon}</b><span>{label}</span></button>)}
          </nav>
          <section className="creator-tool-surface" data-tool={clipTool}>
            {clipTool === "adjust" && <>
              <div className="tool-surface-heading"><strong>快速调整</strong><span>先处理最常用的操作</span></div>
              <span className="quick-adjust-label">播放到想保留的位置，再按下面其中一个</span>
              <div className="clip-trim-actions"><button type="button" onClick={onTrimStart} data-testid="trim-start-button">保留后面</button><button type="button" onClick={onTrimEnd} data-testid="trim-end-button">保留前面</button></div>
              <label className="large-slider">音量 <input type="range" min="0" max="200" step="5" value={Math.round(clip.volume * 100)} onChange={(event) => onVolumeChange(Number(event.target.value) / 100)} /><b>{Math.round(clip.volume * 100)}%</b></label>
              {asset.kind !== "audio" && <button type="button" className="primary-tool-action" onClick={onOpenColorWorkspace}>◒ 打开调色工作区</button>}
            </>}
            {clipTool === "text" && <>
              <div className="tool-surface-heading"><strong>文本与动态字卡</strong><span>添加后仍能逐项修改</span></div>
              <div className="text-tool-grid"><button type="button" onClick={onAddCaption}><b>字幕</b><span>一般逐句文本</span></button><button type="button" onClick={() => onAddMotionGraphic("title")}><b>主标题</b><span>首秒 Hook</span></button><button type="button" onClick={() => onAddMotionGraphic("card")}><b>重点卡</b><span>信息整理</span></button><button type="button" onClick={() => onAddMotionGraphic("tag")}><b>标签</b><span>人物／产品</span></button><button type="button" onClick={() => onAddMotionGraphic("counter")}><b>数字</b><span>排行／步骤</span></button></div>
              <div className="display-type-heading"><strong>花字试装</strong><span>8 款原创可编辑字卡 · 字体已内置</span></div>
              <div className="display-type-grid" data-testid="display-type-library">{STUDIO_MOTION_ASSETS.map((preset) => { const face = resolveBundledFontFace(preset.seed.fontFamily ?? "Noto Sans SC", preset.seed.fontWeight ?? 700); return <button type="button" key={preset.id} className={`display-type-card ${preset.previewClass}`} title={`${preset.license} · ${preset.provenance}${face?.weightSubstituted ? ` · 字重 ${face.requestedWeight} → ${face.fontWeight}` : ""}`} onClick={() => onAddMotionGraphic("title", undefined, preset.seed)}><i data-font-weight-substituted={face?.weightSubstituted} style={{ fontFamily: cssFontFamily(face?.fontFamily ?? preset.seed.fontFamily), fontWeight: face?.fontWeight ?? preset.seed.fontWeight, fontSynthesis: "style", color: preset.seed.textColor, background: preset.seed.backgroundColor, borderColor: preset.seed.accentColor }}>Aa</i><span>{preset.name}</span></button>; })}</div>
              <details className="inline-motion-library"><summary>更多动态素材 <small>{wave2.motionPresets.length} 款</small></summary><div className="display-type-grid">{wave2.motionPresets.map((preset) => <button type="button" key={preset.id} className="display-type-card library" onClick={() => onAddMotionGraphic(preset.seed.kind ?? "card", undefined, preset.seed)}><i style={{ color: preset.seed.textColor, background: preset.seed.backgroundColor, borderColor: preset.seed.accentColor }}>{preset.presetType === "widget" ? "01" : "Aa"}</i><span>{preset.name}</span></button>)}</div></details>
            </>}
            {clipTool === "look" && <CreativePresetGallery section="look" source={previewSource} creative={clip.creative} duration={clip.duration} canTransitionIn={canTransitionIn} canTransitionOut={canTransitionOut} onChange={onCreativeChange} />}
            {clipTool === "effect" && <>
              <div className="tool-surface-heading"><strong>原生动态模糊</strong><span>GPU shutter sampling · 2–8 samples</span></div>
              <button type="button" className="primary-tool-action" data-testid="add-transform-motion-blur"
                disabled={asset.kind !== "video" || !clip.keyframes.length || Boolean(clip.creative?.nativeEffectInstances?.some(isTransformMotionBlurInstance))}
                onClick={() => onNativeEffectAdd(createTransformMotionBlurInstance())}>
                {clip.creative?.nativeEffectInstances?.some(isTransformMotionBlurInstance) ? "已加入动态模糊" : asset.kind !== "video" ? "当前只支持视频片段" : clip.keyframes.length ? "加入原生动态模糊" : "先加入位置／缩放／旋转关键帧"}
              </button>
              <CreativePresetGallery section="effect" source={previewSource} creative={clip.creative} duration={clip.duration} canTransitionIn={canTransitionIn} canTransitionOut={canTransitionOut} onChange={onCreativeChange} />
              {(clip.creative?.nativeEffectInstances?.length ?? 0) > 0 && <div className="native-effect-stack" data-testid="native-effect-stack">
                <div className="tool-surface-heading"><strong>插件效果堆栈</strong><span>依序运行 · 可复原 · 正式输出已接通</span></div>
                <small className="native-effect-preview-note">GPU 图使用预览与输出共用的 shader executor；CPU 原生效果则缓存同一隔离 worker 产生的预览影格。</small>
                {clip.creative!.nativeEffectInstances!.map((instance, index, instances) => {
                  const transformMotionBlur = isTransformMotionBlurInstance(instance);
                  const capability = pluginRegistry?.plugins.find((plugin) => plugin.id === instance.pluginId)?.capabilities.find((candidate) => candidate.id === instance.capabilityId);
                  return <article className="native-effect-instance" key={instance.id}>
                    <header><label><input type="checkbox" checked={instance.enabled} onChange={(event) => onNativeEffectUpdate(instance.id, { enabled: event.target.checked })} /> 启用</label><b><span>{index + 1}. {transformMotionBlur ? "动态模糊" : capability?.name ?? instance.pluginId}</span><small>{transformMotionBlur ? "原生 GPU" : instance.runtimeType === "gpu_effect_graph" ? "GPU 特效" : "CPU 原生特效"} · {instance.capabilityId} · v{instance.pluginVersion}</small></b><div className="native-effect-actions"><button type="button" aria-label="效果往前" disabled={index === 0} onClick={() => onNativeEffectReorder(instance.id, index - 1)}>↑</button><button type="button" aria-label="效果往后" disabled={index === instances.length - 1} onClick={() => onNativeEffectReorder(instance.id, index + 1)}>↓</button><button type="button" onClick={() => onNativeEffectRemove(instance.id)}>移除</button></div></header>
                    <div className="native-effect-parameters">{Object.entries(instance.parameters).map(([key, value]) => {
                      const definition = transformMotionBlur
                        ? key === "shutter_angle" ? { name: "快门角度", type: "number", min: 1, max: 360, step: 1 }
                          : key === "samples" ? { name: "采样数", type: "number", min: 2, max: 8, step: 1 } : undefined
                        : capability?.parameters.find((parameter) => parameter.id === key);
                      return <label key={key}>{definition?.name ?? key}
                        {typeof value === "boolean"
                          ? <input type="checkbox" checked={value} onChange={(event) => onNativeEffectUpdate(instance.id, { parameters: { ...instance.parameters, [key]: event.target.checked } })} />
                          : typeof value === "number" && definition?.type === "number" && definition.min !== undefined && definition.max !== undefined
                            ? <span className="native-effect-range"><input type="range" min={definition.min} max={definition.max} step={definition.step ?? "any"} value={value} onChange={(event) => onNativeEffectUpdate(instance.id, { parameters: { ...instance.parameters, [key]: Number(event.target.value) } })} /><output>{value.toFixed(definition.step && definition.step < 1 ? 2 : 0)}</output></span>
                            : <input type={typeof value === "number" ? "number" : "text"} step={typeof value === "number" ? "0.01" : undefined} value={value} onChange={(event) => onNativeEffectUpdate(instance.id, { parameters: { ...instance.parameters, [key]: typeof value === "number" ? Number(event.target.value) : event.target.value } })} />}
                      </label>;
                    })}</div>
                  </article>;
                })}
              </div>}
            </>}
            {clipTool === "transition" && <CreativePresetGallery section="transition" source={previewSource} creative={clip.creative} duration={clip.duration} canTransitionIn={canTransitionIn} canTransitionOut={canTransitionOut} onChange={onCreativeChange} />}
            {clipTool === "mask" && <Suspense fallback={<small>正在加载遮罩工作区…</small>}><MaskStudio playhead={playhead} projectFps={projectFps} clip={clip} motionTracks={motionTracks} trackingBusy={trackingBusy} trackingSelectionActive={trackingSelectionActive} onAdd={onAddMask} onUpdate={onUpdateMask} onDelete={onDeleteMask} onBindTrack={onBindMaskTrack} onKeyframe={onSetMaskKeyframe} onFreeze={onFreezeMask} onAutoRoto={onAutoRotoMask} onQuickAutoRoto={onQuickAutoRoto} onChromaKeyChange={onChromaKeyChange} autoRotoBusy={autoRotoBusy} autoRotoRuntimeStatus={autoRotoRuntimeStatus} onBeginMotionTrack={onBeginMotionTrack} /></Suspense>}
            {clipTool === "pip" && <>
              <div className="tool-surface-heading"><strong>画中画</strong><span>创建真正的叠加轨，不是贴纸假效果</span></div>
              <div className="pip-preset-grid">{PIP_PRESETS.map((preset) => <button type="button" key={preset.name} onClick={() => onMakePictureInPicture(preset.layout, preset.name)}><i style={{ left: `${preset.layout.viewport.x * 100}%`, top: `${preset.layout.viewport.y * 100}%`, width: `${preset.layout.viewport.width * 100}%`, height: `${preset.layout.viewport.height * 100}%` }} /><span>{preset.name}</span></button>)}</div>
              <small className="pip-help">先选片段再套版型；时间轴会自动创建「画中画」轨，可拖拽、锁定与重命名。</small>
            </>}
          </section>
            </div>
          </details>
          <details className="inspector-section inspector-all" data-testid="inspector-advanced" open={clipToolsOpened}>
            <summary onClick={(event) => { event.preventDefault(); setClipToolsOpened((opened) => !opened); }}>更多专业设置 <small>图层、表达式、动画与跟踪</small></summary>
            <div className="inspector-advanced-body">
          <label className="field-label">片段从第几秒开始
            <div className="number-field"><input type="number" min="0" step="0.1" value={Number(clip.timelineStart.toFixed(3))} data-testid="clip-start-input" onChange={(event) => onMove(Number(event.target.value))} /><span>sec</span></div>
          </label>
          <label className="field-label">放在哪一层
            <select value={clip.trackId} onChange={(event) => onTrackChange(event.target.value)}>{tracks.filter((track) => track.kind === (asset.kind === "audio" ? "audio" : "video")).map((track) => <option key={track.id} value={track.id}>{track.name}</option>)}</select>
          </label>
          <label className="field-label">音量
            <div className="number-field"><input type="number" min="0" max="200" step="5" value={Math.round(clip.volume * 100)} onChange={(event) => onVolumeChange(Number(event.target.value) / 100)} data-testid="clip-volume-input" /><span>%</span></div>
          </label>
          <section className="creative-controls visually-hidden" aria-label="一键风格">
            <label className="visually-hidden">视频风格<select value={clip.creative?.lookPresetId ?? ""} onChange={(event) => onCreativeChange({ lookPresetId: event.target.value || null })} data-testid="look-preset-select"><option value="">原始自然</option>{LOOK_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></label>
            <div className="transition-grid">
              <label className="visually-hidden">入场转场
                <select disabled={!canTransitionIn} value={clip.creative?.transitionIn?.presetId ?? ""} onChange={(event) => {
                  const preset = TRANSITION_PRESETS.find((item) => item.id === event.target.value);
                  onCreativeChange({ transitionIn: preset ? { presetId: preset.id, duration: Math.min(preset.defaultDuration, clip.duration) } : null });
                }} data-testid="transition-in-select">
                  <option value="">{canTransitionIn ? "直接切入" : "前方没有相邻片段"}</option>
                  {TRANSITION_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                </select>
              </label>
              <label className="visually-hidden">离场转场
                <select disabled={!canTransitionOut} value={clip.creative?.transitionOut?.presetId ?? ""} onChange={(event) => {
                  const preset = TRANSITION_PRESETS.find((item) => item.id === event.target.value);
                  onCreativeChange({ transitionOut: preset ? { presetId: preset.id, duration: Math.min(preset.defaultDuration, clip.duration) } : null });
                }} data-testid="transition-out-select">
                  <option value="">{canTransitionOut ? "直接切换" : "后方没有相邻片段"}</option>
                  {TRANSITION_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                </select>
              </label>
            </div>
          </section>
          <details className="inspector-section" data-testid="wave2-media-frames">
            <summary>媒体框版型 <small>Wave 2 · {wave2.mediaFrames.length} 款</small></summary>
            <div className="wave2-preset-grid">
              <button type="button" onClick={() => onMediaFrameApply({ crop: { x: 0, y: 0, width: 1, height: 1 }, viewport: { x: 0, y: 0, width: 1, height: 1 } }, "原始满版")}>原始满版</button>
              {wave2.mediaFrames.map((preset) => <button type="button" key={preset.id} title={`${preset.family} · ${preset.provenance}`} onClick={() => onMediaFrameApply(mediaFrameLayout(preset.kind), preset.name)}>{preset.name}</button>)}
            </div>
          </details>
          <details className="inspector-section" data-testid="motion-section" onToggle={(event) => { if (event.currentTarget.open) setMotionStudioOpened(true); }}>
            <summary>剪辑助手动效 <small>{motionTracks.length ? `${motionTracks.length} 组跟踪` : "字卡、动画与跟踪"}</small></summary>
            {motionStudioOpened && <Suspense fallback={<small>正在加载 剪辑助手动效…</small>}><MotionStudio {...{ asset, clip, onSetFloatingFrame, onApplyFloatingScene, portraitCanvas, onApplyClipMotionPreset, motionTracks, trackingBusy, trackingSelectionActive, trackingSelection, onBeginMotionTrack, onCorrectMotionTrack, onDeleteMotionTrack, onAddMotionGraphic, motionGraphics, onUpdateMotionGraphic, onDeleteMotionGraphic }} wave2Presets={wave2.motionPresets} /></Suspense>}
          </details>
          <div className="metric-grid">
            <div><span>素材起点</span><strong>{formatTime(clip.sourceStart)}</strong></div>
            <div><span>片段长度</span><strong>{formatTime(clip.duration)}</strong></div>
            <div><span>结束时间</span><strong>{formatTime(clip.timelineStart + clip.duration)}</strong></div>
            <div><span>画面大小</span><strong>{Math.round(clip.transform.scale * 100)}%</strong></div>
          </div>
          <details className="inspector-section">
            <summary>位置、大小与透明度 <small>高级</small></summary>
            <div className="transform-grid">
              <label>左右位置 <input type="number" value={clip.transform.x} onChange={(event) => onTransformChange({ x: Number(event.target.value) })} /></label>
              <label>上下位置 <input type="number" value={clip.transform.y} onChange={(event) => onTransformChange({ y: Number(event.target.value) })} /></label>
              <label>画面大小 <input type="number" min="0.01" step="0.05" value={clip.transform.scale} onChange={(event) => onTransformChange({ scale: Number(event.target.value) })} /></label>
              <label>旋转角度 <input type="number" step="1" value={clip.transform.rotation} onChange={(event) => onTransformChange({ rotation: Number(event.target.value) })} /></label>
              <label>透明度 <input type="number" min="0" max="1" step="0.05" value={clip.transform.opacity} onChange={(event) => onTransformChange({ opacity: Number(event.target.value) })} /></label>
            </div>
          </details>
          <LayerExpressionPanel clip={clip} clips={tracks.flatMap((track) => track.clips)} onLayerChange={onLayerChange} onExpressionChange={onExpressionChange} />
          <details className="inspector-section" data-testid="color-section">
            <summary>色彩调整 <small>高级</small></summary>
            <button type="button" className="mini-action color-workspace-open" onClick={onOpenColorWorkspace} data-testid="color-workspace-button">◒ 打开专业调色与 Scopes</button>
            <div className="transform-grid">
              <label>亮度 <input type="number" min="-1" max="1" step="0.05" value={clip.color.brightness} onChange={(event) => onColorChange({ brightness: Number(event.target.value) })} /></label>
              <label>对比 <input type="number" min="0.1" max="3" step="0.1" value={clip.color.contrast} onChange={(event) => onColorChange({ contrast: Number(event.target.value) })} /></label>
              <label>鲜艳度 <input type="number" min="0" max="3" step="0.1" value={clip.color.saturation} onChange={(event) => onColorChange({ saturation: Number(event.target.value) })} /></label>
              <label>色相 <input type="number" min="-180" max="180" step="1" value={clip.color.hue} onChange={(event) => onColorChange({ hue: Number(event.target.value) })} /></label>
            </div>
          </details>
          <details className="inspector-section">
            <summary>动画关键帧 <small>{clip.keyframes.length} 个</small></summary>
            <button type="button" className="mini-action" onClick={onAddKeyframe}>＋ 在当前时间加入</button>
            <div className="keyframe-list">
              {clip.keyframes.length === 0 ? <small>尚未创建动画关键帧</small> : clip.keyframes.map((keyframe) => (
                <div key={keyframe.id}><span>◆ {formatTime(keyframe.time)}</span><select aria-label={`${formatTime(keyframe.time)} easing`} value={keyframe.easing} onChange={(event) => onKeyframeEasingChange(keyframe.id, event.target.value as KeyframeEasing)}><option value="linear">Linear</option><option value="ease_in">Ease in</option><option value="ease_out">Ease out</option><option value="ease_in_out">Ease in/out</option><option value="spring_soft">Soft spring</option><option value="hold">Hold</option></select><button type="button" onClick={() => onDeleteKeyframe(keyframe.id)}>×</button></div>
              ))}
              {clip.keyframes.length > 0 && <small>移动到想改的位置，再调整画面或色彩就会自动更新。</small>}
            </div>
          </details>
            </div>
          </details>
        </div>
      ) : (
        <div className="inspector-empty"><span>◇</span><strong>点一下片段或字幕</strong><small>这里会出现简单调整选项</small></div>
      )}
    </aside>
  );
}
