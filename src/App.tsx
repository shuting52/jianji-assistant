import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import "./generated/fontFaces.css";
import { activeMediaLayers } from "./application/previewMedia";
import { downloadEditGraph } from "./application/exportGraph";
import { buildMobileSnapshot } from "./desktop/mobileSnapshot";
import { useAutomaticUpdates } from "./desktop/useAutomaticUpdates";
import { useEditorShortcuts } from "./desktop/useEditorShortcuts";
import { useCreativeLibrary } from "./desktop/useCreativeLibrary";
import { useMobileRemote } from "./desktop/useMobileRemote";
import { useProjectRecovery } from "./desktop/useProjectRecovery";
import { useAutomaticEditing } from "./desktop/useAutomaticEditing";
import { useBatchAutoEdit } from "./desktop/useBatchAutoEdit";
import { useDesktopActions } from "./desktop/useDesktopActions";
import type { OpenProjectResult } from "./desktop/types";
import { compileAgentInstruction, isAutomaticCaptionInstruction, isSceneSplitInstruction, isSemanticAutoEditInstruction, isSmartCutInstruction } from "./domain/agent";
import type { EditorCommand } from "./domain/commands";
import { activeVideoClip, alignTime, animatedClipState, createEmptyProject, findCaption, findClip, projectDuration } from "./domain/editGraph";
import { createUiDemoProject } from "./domain/demo";
import { dispatchCommandSafely, redo, undo } from "./domain/history";
import { DEFAULT_CLIP_LAYER, DEFAULT_COLOR, DEFAULT_TRANSFORM, type ClipLayout, type MotionGraphicKind, type MotionGraphicPresetSeed, type NormalizedRect } from "./domain/types";
import { importBrowserMedia, type ImportedBrowserMedia } from "./lib/browserMedia";
import { canvasResolutionForAsset, isStarterDemo } from "./application/sourceOrientation";
import { resolveAestheticSystem } from "./application/editkinAesthetic";
import { buildLoopingMusicPlan } from "./application/loopingMusic";
import { makeId } from "./lib/format";
import { useEditorTheme } from "./ui/useEditorTheme";
import { KamiBadge, KamiLogin } from "./ui/KamiLogin";
import { storeSession, verifyStoredKami, type KamiSession } from "./kami/kamiAuth";
import { usePlayheadTransport } from "./ui/playheadTransport";
import { timelineAssetDuration } from "./ui/timelineAssetDrop";
import { createMotionGraphic } from "./motion/composition";
import type { TrackingMode } from "./ui/EditorShell";
import type { MotionTrack } from "./domain/types";
const EditorShell = lazy(() => import("./ui/EditorShell").then((module) => ({ default: module.EditorShell })));

import { DEFAULT_PIP_LAYOUT } from "./application/appDefaults";
import { createAppProjectFileActions } from "./application/appProjectFileActions";
import { createProjectSession } from "./application/projectSession";
import { acceptProjectTask } from "./application/projectTask";
import { submitAppAgentInstruction } from "./application/appAgentInstruction";
import { createAppRenderActions } from "./application/appRenderActions";
import { createAestheticOutputOwner } from "./application/aestheticOutputOwner";
import { buildLowerThirdCommand, type LowerThirdPresetId } from "./application/lowerThirds";
import { templateApplicationCleanupCommands, templateOwnedElementCount } from "./application/templateLifecycle";

function EditorApp({ kamiSession, onKamiLogout }: { kamiSession: KamiSession; onKamiLogout: () => void }) {
  const [projectSession] = useState(() => {
    const demo = createUiDemoProject();
    demo.aestheticSystem = resolveAestheticSystem("auto", "longform");
    return createProjectSession(demo);
  });
  const { history, projectPath, cleanUpdatedAt, dirty, recoveryOwner, sessionId } = useSyncExternalStore(projectSession.subscribe, projectSession.getSnapshot, projectSession.getSnapshot);
  const aestheticOutputOwner = useMemo(() => createAestheticOutputOwner(), [sessionId]);
  const [aestheticOutputVersion, setAestheticOutputVersion] = useState(0);
  const setHistory = projectSession.setHistory;
  const { playhead, setPlayhead, seekRevision, onPlaybackClock } = usePlayheadTransport();
  const [playing, setPlaying] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | undefined>("clip-demo");
  const [selectedCaptionId, setSelectedCaptionId] = useState<string | undefined>();
  const [runtimeUrls, setRuntimeUrls] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("选择片段后，直接告诉我你想怎么改。");
  const [trackingMode, setTrackingMode] = useState<TrackingMode>();
  const [trackingSelection, setTrackingSelection] = useState<NormalizedRect>();
  const [trackingBusy, setTrackingBusy] = useState(false);
  const trackingPending = useRef(false);
  const { theme, setTheme } = useEditorTheme();
  const isDesktop = window.haoDesktop?.isDesktop === true;
  const project = history.present;
  const currentAestheticArtifact = useMemo(() => aestheticOutputOwner.get(project), [aestheticOutputOwner, aestheticOutputVersion, project]);
  const duration = projectDuration(project);
  const activeClip = activeVideoClip(project, playhead);
  const selectedClip = useMemo(() => {
    if (!selectedClipId) return undefined;
    try { return findClip(project, selectedClipId); } catch { return undefined; }
  }, [project, selectedClipId]);
  const selectedCaption = useMemo(() => {
    if (!selectedCaptionId) return undefined;
    try { return findCaption(project, selectedCaptionId); } catch { return undefined; }
  }, [project, selectedCaptionId]);
  const transitionNeighbors = useMemo(() => {
    if (!selectedClip) return { before: false, after: false };
    const track = project.tracks.find((item) => item.id === selectedClip.trackId);
    if (!track) return { before: false, after: false };
    const tolerance = 0.5 / project.fps;
    return {
      before: track.clips.some((clip) => clip.id !== selectedClip.id && Math.abs(clip.timelineStart + clip.duration - selectedClip.timelineStart) <= tolerance),
      after: track.clips.some((clip) => clip.id !== selectedClip.id && Math.abs(selectedClip.timelineStart + selectedClip.duration - clip.timelineStart) <= tolerance),
    };
  }, [project.fps, project.tracks, selectedClip]);
  const selectedClipAtPlayhead = useMemo(() => {
    if (!selectedClip || playhead < selectedClip.timelineStart || playhead > selectedClip.timelineStart + selectedClip.duration) return selectedClip;
    const animated = animatedClipState(selectedClip, playhead - selectedClip.timelineStart);
    return { ...selectedClip, transform: animated.transform, color: animated.color };
  }, [selectedClip, playhead]);
  const selectedMotionTracks = useMemo(() => selectedClip ? project.motionTracks.filter((track) => track.clipId === selectedClip.id) : [], [project.motionTracks, selectedClip]);
  const previewAsset = activeClip
    ? project.assets.find((asset) => asset.id === activeClip.assetId)
    : undefined;
  const activeLayers = activeMediaLayers(project, playhead, runtimeUrls, "video");
  const activeAudioLayers = activeMediaLayers(project, playhead, runtimeUrls, "audio");
  const mobileSnapshot = useMemo(
    () => buildMobileSnapshot(project, playhead, status, previewAsset),
    [project, playhead, status, previewAsset],
  );
  const recovery = useProjectRecovery({
    api: window.haoDesktop,
    project,
    projectPath,
    cleanUpdatedAt,
    dirty,
    recoveryOwner,
    isRecoveryOwnerCurrent: projectSession.isRecoveryOwnerCurrent,
    onRestore: (restored, restoredPath, restoredCleanUpdatedAt, restoredUrls) => {
      projectSession.replaceProject(restored, restoredPath, { dirty: true, cleanUpdatedAt: restoredCleanUpdatedAt });
      setRuntimeUrls(restoredUrls);
      setSelectedClipId(restored.tracks.flatMap((track) => track.clips)[0]?.id);
      setSelectedCaptionId(undefined);
      setPlayhead(0);
      setPlaying(false);
    },
    onStatus: setStatus,
  });
  const loadOpenedProject = (opened: OpenProjectResult) => {
    if (!opened.project) return;
    projectSession.replaceProject(opened.project, opened.path);
    setRuntimeUrls(opened.runtimeUrls ?? {});
    const firstClip = opened.project.tracks.flatMap((track) => track.clips)[0];
    setSelectedClipId(firstClip?.id);
    setSelectedCaptionId(undefined);
    setPlayhead(0);
    setPlaying(false);
    setTrackingMode(undefined);
    setTrackingSelection(undefined);
  };
  const batchAutoEdit = useBatchAutoEdit({ api: window.haoDesktop, projectSession, onOpenProject: loadOpenedProject, onStatus: setStatus });
  useAutomaticUpdates(window.haoDesktop?.checkForUpdates, setStatus);
  const desktopActions = useDesktopActions(window.haoDesktop, setStatus);
  const runCommand = (command: EditorCommand, successMessage?: string) => {
    const recordId = makeId("cmd");
    const result = dispatchCommandSafely(projectSession.getSnapshot().history, command, recordId, {
      currentAestheticArtifact: (candidate) => projectSession.isCurrentSession(sessionId) ? aestheticOutputOwner.get(candidate) : undefined,
    });
    setHistory(result.state);
    setStatus(result.error ?? successMessage ?? "操作完成。");
    return !result.error;
  };
  const automatic = useAutomaticEditing({
    api: window.haoDesktop,
    projectSession,
    project,
    selectedClip,
    onCommand: runCommand,
    onStatus: setStatus,
    onRuntimeUrls: (urls) => setRuntimeUrls((current) => ({ ...current, ...urls })),
  });
  const updateAnimatedClipProperty = (property: "transform" | "color", patch: Record<string, number>) => {
    if (!selectedClip) return;
    const inside = playhead >= selectedClip.timelineStart && playhead <= selectedClip.timelineStart + selectedClip.duration;
    if (!inside || selectedClip.keyframes.length === 0) {
      if (property === "transform") runCommand({ type: "update_clip_transform", clipId: selectedClip.id, patch }, "已更新 Transform。");
      else runCommand({ type: "set_clip_color", clipId: selectedClip.id, patch }, "已更新调色。");
      return;
    }
    const time = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.timelineStart));
    const tolerance = 0.5 / project.fps;
    const existing = selectedClip.keyframes.find((keyframe) => Math.abs(keyframe.time - time) <= tolerance);
    const animated = animatedClipState(selectedClip, time);
    const transform = property === "transform" ? { ...animated.transform, ...patch } : animated.transform;
    const color = property === "color" ? { ...animated.color, ...patch } : animated.color;
    if (existing) {
      runCommand({ type: "update_keyframe", clipId: selectedClip.id, keyframeId: existing.id, patch: { transform, color } }, "已更新当前时间的动画关键帧。");
    } else {
      runCommand({ type: "add_keyframe", clipId: selectedClip.id, keyframe: { id: makeId("keyframe"), time, transform, color, easing: "linear" } }, "已自动在当前时间创建关键帧。");
    }
  };
  const splitSelected = () => {
    if (!selectedClip) return setStatus("请先选择要分割的片段");
    runCommand({
      type: "split_clip",
      clipId: selectedClip.id,
      at: playhead,
      newClipId: makeId("clip"),
    }, `已在 ${playhead.toFixed(2)} 秒分割。`);
  };
  const deleteSelected = () => {
    if (selectedCaption) {
      runCommand({ type: "delete_caption", captionId: selectedCaption.id }, "已删除选择字幕，可随时复原。");
      setSelectedCaptionId(undefined);
      return;
    }
    if (!selectedClip) return;
    runCommand({ type: "ripple_delete_clip", clipId: selectedClip.id }, "已删除片段并自动补上空隙；复原一次即可完整恢复。");
    setSelectedClipId(undefined);
  };
  const addCaption = () => {
    const captionId = makeId("caption");
    runCommand({
      type: "add_caption",
      caption: { id: captionId, text: "输入字幕内容", start: playhead, duration: 3 },
    }, `已在 ${playhead.toFixed(2)} 秒加入字幕。`);
    setSelectedClipId(undefined);
    setSelectedCaptionId(captionId);
  };
  const addTrack = (kind: "video" | "audio") => {
    const existing = project.tracks.filter((track) => track.kind === kind).length;
    const label = kind === "video" ? "画面" : "声音";
    runCommand({
      type: "add_track",
      track: { id: makeId(`${kind}-track`), name: `${label}轨 ${existing + 1}`, kind, locked: false, muted: false, clips: [] },
    }, `已添加一条${label}轨，可重命名、锁定或删除。`);
  };
  const addAssetToTimeline = (assetId: string, mode: "timeline" | "pip" = "timeline", placement?: { trackId: string; timelineStart: number }) => {
    const asset = project.assets.find((item) => item.id === assetId);
    if (!asset) return setStatus("找不到要加入的素材。");
    if (mode === "pip" && asset.kind === "audio") return setStatus("画中画需要视频或图片素材。");
    const commands: EditorCommand[] = [];
    let trackId: string;
    let timelineStart: number;
    if (mode === "pip") {
      const existing = project.tracks.find((track) => track.kind === "video" && track.name.startsWith("画中画"));
      trackId = existing?.id ?? makeId("pip-track");
      if (!existing) commands.push({ type: "add_track", track: { id: trackId, name: `画中画 ${project.tracks.filter((track) => track.name.startsWith("画中画")).length + 1}`, kind: "video", locked: false, muted: false, clips: [] } });
      timelineStart = alignTime(playhead, project.fps);
    } else {
      const kind = asset.kind === "audio" ? "audio" : "video";
      const target = placement
        ? project.tracks.find((track) => track.id === placement.trackId && track.kind === kind && !track.locked)
        : project.tracks.find((track) => track.kind === kind && !track.locked);
      if (!target) return setStatus("找不到兼容的时间轴轨道。");
      trackId = target.id;
      timelineStart = alignTime(placement ? placement.timelineStart : target.clips.reduce((end, clip) => Math.max(end, clip.timelineStart + clip.duration), 0), project.fps);
    }
    const clipId = makeId(mode === "pip" ? "pip-clip" : "clip");
    const available = duration > timelineStart ? duration - timelineStart : Math.max(asset.duration || 3, 1);
    const clipDuration = placement ? timelineAssetDuration(asset, project.fps)
      : Math.max(1 / project.fps, alignTime(asset.kind === "image" ? Math.min(3, available) : Math.min(asset.duration || 3, available), project.fps));
    if (placement) {
      const target = project.tracks.find((track) => track.id === trackId);
      if (target?.clips.some((clip) => timelineStart + clipDuration > clip.timelineStart + 1e-6
        && timelineStart < clip.timelineStart + clip.duration - 1e-6)) {
        return setStatus("目标轨道已有片段；请拖到空白处或另一条兼容轨道。");
      }
    }
    commands.push({ type: "add_clip", clip: {
      id: clipId, assetId: asset.id, trackId, timelineStart, sourceStart: 0, duration: clipDuration, volume: 1,
      transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, keyframes: [],
      layout: mode === "pip" ? structuredClone(DEFAULT_PIP_LAYOUT) : undefined,
      layer: { ...DEFAULT_CLIP_LAYER },
    } });
    runCommand({ type: "batch", commands }, mode === "pip" ? "已加入真正的画中画轨道；可拖拽片段并切换角落版型。" : placement ? "已将素材放到指定影格，可复原。" : "已把素材加入时间轴尾端。");
    setSelectedCaptionId(undefined);
    setSelectedClipId(clipId);
    setPlayhead(timelineStart);
  };
  const precomposeSelected = () => {
    if (!selectedClip) return setStatus("请先选择要做成预合成的片段。");
    const sourceTrack = project.tracks.find((track) => track.id === selectedClip.trackId);
    const targetTrack = sourceTrack?.kind === "video" ? sourceTrack : project.tracks.find((track) => track.kind === "video" && !track.locked);
    if (!targetTrack) return setStatus("找不到可放置预合成的画面轨。");
    const sourceAsset = project.assets.find((asset) => asset.id === selectedClip.assetId);
    const name = window.prompt("预合成名称", `${sourceAsset?.name ?? "片段"} 预合成`)?.trim();
    if (!name) return;
    const replacementClipId = makeId("precomp-clip");
    runCommand({
      type: "precompose_clips",
      compositionId: makeId("composition"),
      assetId: makeId("precomp-asset"),
      replacementClipId,
      targetTrackId: targetTrack.id,
      name,
      clipIds: [selectedClip.id],
    }, `已创建「${name}」预合成；内部时间轴会随项目存盘，预览与输出使用同一份内容。`);
    setSelectedClipId(replacementClipId);
    setSelectedCaptionId(undefined);
  };
  const makeSelectedPictureInPicture = (layout: ClipLayout = DEFAULT_PIP_LAYOUT, name = "右上角") => {
    if (!selectedClip) return setStatus("请先选择一段视频或图片。");
    const asset = project.assets.find((item) => item.id === selectedClip.assetId);
    if (!asset || asset.kind === "audio") return setStatus("画中画只能使用视频或图片。");
    const commands: EditorCommand[] = [];
    const currentTrack = project.tracks.find((track) => track.id === selectedClip.trackId);
    let target = currentTrack?.name.startsWith("画中画") ? currentTrack : project.tracks.find((track) => track.kind === "video" && track.name.startsWith("画中画"));
    if (!target) {
      const trackId = makeId("pip-track");
      target = { id: trackId, name: `画中画 ${project.tracks.filter((track) => track.name.startsWith("画中画")).length + 1}`, kind: "video", locked: false, muted: false, clips: [] };
      commands.push({ type: "add_track", track: target });
    }
    if (selectedClip.trackId !== target.id) commands.push({ type: "move_clip_to_track", clipId: selectedClip.id, trackId: target.id, timelineStart: selectedClip.timelineStart });
    commands.push(
      { type: "set_clip_layout", clipId: selectedClip.id, layout },
      { type: "set_clip_layer", clipId: selectedClip.id, patch: { enabled: true, blendMode: "normal" } },
    );
    const hasBackground = project.tracks.some((track) => track.kind === "video" && track.id !== selectedClip.trackId && track.clips.some((clip) => clip.timelineStart < selectedClip.timelineStart + selectedClip.duration && clip.timelineStart + clip.duration > selectedClip.timelineStart));
    runCommand({ type: "batch", commands }, `已应用${name}画中画${hasBackground ? "" : "；再把底图或主视频放到主画面轨即可看到双层"}。`);
  };
  const applyShortFormTemplate = async (templateId: string) => {
    const task = projectSession.beginTask(project);
    try {
      const { buildShortFormTemplateCommand, SHORT_FORM_TEMPLATES } = await import("./application/shortFormTemplates");
      if (!acceptProjectTask(task, setStatus, "应用短影音模板")) return;
      const template = SHORT_FORM_TEMPLATES.find((item) => item.id === templateId);
      if (!template) throw new Error("找不到短影音模板");
      const command = buildShortFormTemplateCommand(project, templateId, (prefix) => makeId(prefix));
      runCommand(command, `已应用「${template.name}」；每个片段、字卡与效果仍可单独修改。`);
    } catch (error) {
      if (acceptProjectTask(task, setStatus, "应用短影音模板")) setStatus(error instanceof Error ? error.message : "无法应用短影音模板");
    }
  };
  const applyLongFormTemplate = async (templateId: string) => {
    const task = projectSession.beginTask(project);
    try {
      const { buildLongFormTemplateCommand, LONG_FORM_TEMPLATES } = await import("./application/longFormTemplates");
      if (!acceptProjectTask(task, setStatus, "应用长片模板")) return;
      const template = LONG_FORM_TEMPLATES.find((item) => item.id === templateId);
      if (!template) throw new Error("找不到长片模板");
      const command = buildLongFormTemplateCommand(project, templateId, (prefix) => makeId(prefix));
      runCommand(command, `已应用「${template.name}」；字幕维持纯白，字卡、VFX、标签与节奏标记都能单独修改。`);
    } catch (error) {
      if (acceptProjectTask(task, setStatus, "应用长片模板")) setStatus(error instanceof Error ? error.message : "无法应用长片模板");
    }
  };
  const addLowerThird = (presetId: LowerThirdPresetId, personName: string, organization: string) => {
    try {
      const current = projectSession.getSnapshot().history.present;
      const command = buildLowerThirdCommand(current, { presetId, personName, organization, timelineStart: playhead }, (prefix) => makeId(prefix));
      runCommand(command, `已在 ${playhead.toFixed(2)} 秒加入可编辑的人名 BAR／单位 BAR；同时段旧 BAR 已自动替换。`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "无法加入人物字幕条");
    }
  };
  const clearTemplateApplication = () => {
    const current = projectSession.getSnapshot().history.present;
    const count = templateOwnedElementCount(current);
    const commands = templateApplicationCleanupCommands(current);
    if (!commands.length) return setStatus("当前没有已应用的成片模板。");
    runCommand({ type: "batch", commands }, `已恢复成应用模板前的设置并移除 ${count} 个模板元素；应用后手动修改的字段已保留。`);
  };
  const addImportedMedia = (importedFiles: ImportedBrowserMedia[], options: { backgroundMusic?: boolean } = {}) => {
    if (!importedFiles.length) return;
    // Import is additive: use the live graph, not the render that opened the picker.
    const project = projectSession.getSnapshot().history.present;
    if (options.backgroundMusic) {
      const imported = importedFiles[0];
      const music = buildLoopingMusicPlan(project, imported.asset, () => makeId("music-clip"));
      if (!runCommand({ type: "batch", commands: music.commands }, `已自动铺满 ${music.targetDuration.toFixed(1)} 秒配乐，重复处使用 ${music.crossfade.toFixed(1)} 秒 crossfade，旁白会自动 ducking。`)) return;
      setRuntimeUrls((current) => ({ ...current, [imported.asset.id]: imported.runtimeUrl }));
      setSelectedCaptionId(undefined);
      setSelectedClipId(music.lastClipId);
      return;
    }
    const firstVisual = importedFiles.find(({ asset }) => asset.kind !== "audio")?.asset;
    const replaceStarter = Boolean(firstVisual && isStarterDemo(project));
    const canvas = firstVisual ? canvasResolutionForAsset(firstVisual) : undefined;
    let timelineCursor = replaceStarter ? 0 : projectDuration(project);
    const commands: EditorCommand[] = [];
    let lastClipId: string | undefined;
    if (replaceStarter) {
      commands.push(
        { type: "delete_clip", clipId: "clip-demo" },
        { type: "delete_asset", assetId: "asset-demo" },
      );
    }
    if (canvas && (replaceStarter || !project.assets.some((asset) => asset.kind !== "audio"))) {
      commands.push({ type: "set_project_resolution", width: canvas.width, height: canvas.height });
    }
    for (const imported of importedFiles) {
      const targetTrack = project.tracks.find((track) => (
        imported.asset.kind === "audio" ? track.kind === "audio" : track.kind === "video"
      ));
      if (!targetTrack) throw new Error("找不到适合这份素材的轨道");
      const clipId = makeId("clip");
      commands.push(
        { type: "import_asset", asset: imported.asset },
        { type: "add_clip", clip: {
          id: clipId,
          assetId: imported.asset.id,
          trackId: targetTrack.id,
          timelineStart: timelineCursor,
          sourceStart: 0,
          duration: imported.asset.duration,
          volume: 1,
          transform: { ...DEFAULT_TRANSFORM },
          color: { ...DEFAULT_COLOR },
          keyframes: [],
        } },
      );
      timelineCursor += imported.asset.duration;
      lastClipId = clipId;
    }
    const orientationMessage = canvas && (replaceStarter || !project.assets.some((asset) => asset.kind !== "audio"))
      ? `，已依第一支素材自动设成 ${canvas.label}（${canvas.width}×${canvas.height}）`
      : "";
    if (!runCommand({ type: "batch", commands }, `已导入 ${importedFiles.length} 份素材${orientationMessage}，并从 0 秒依序排好。`)) return;
    setRuntimeUrls((current) => Object.fromEntries([
      ...Object.entries(current),
      ...importedFiles.map(({ asset, runtimeUrl }) => [asset.id, runtimeUrl]),
    ]));
    setSelectedCaptionId(undefined);
    setSelectedClipId(lastClipId);
  };
  const importFiles = async (files: File[]) => {
    const task = projectSession.beginTask();
    const importedFiles: ImportedBrowserMedia[] = [];
    try {
      for (const file of files) {
        importedFiles.push(await importBrowserMedia(file));
        if (!task.isSessionCurrent()) {
          for (const item of importedFiles) URL.revokeObjectURL(item.runtimeUrl);
          return;
        }
      }

      addImportedMedia(importedFiles);
    } catch (error) {
      for (const item of importedFiles) URL.revokeObjectURL(item.runtimeUrl);
      if (task.isSessionCurrent()) setStatus(error instanceof Error ? error.message : "无法导入素材");
    }
  };
  const creativeLibrary = useCreativeLibrary({
    api: window.haoDesktop,
    projectSession,
    onPicked: (items, options) => addImportedMedia(items.map((item) => ({ asset: item.asset, runtimeUrl: item.previewUrl })), options),
    onPrepared: (items, isCurrent = () => true) => {
      if (!isCurrent()) return;
      const liveUris = new Map(projectSession.getSnapshot().history.present.assets.map(asset => [asset.id, asset.uri]));
      const currentItems = items.filter(item => liveUris.has(item.assetId));
      projectSession.applyMediaDerivatives(currentItems.map(item => ({ assetId: item.assetId, sourceUri: liveUris.get(item.assetId)!, derivatives: item.derivatives })));
      setRuntimeUrls((current) => isCurrent() ? Object.assign({}, current, ...currentItems.map((item) => item.runtimeUrls)) : current);
    },
    onStatus: setStatus,
    onCommands: (commands, message) => runCommand({ type: "batch", commands }, message),
  });
  const addMotionGraphic = (kind: MotionGraphicKind, trackId?: string, seed?: MotionGraphicPresetSeed) => {
    const defaults: Record<MotionGraphicKind, string> = { title: "输入主标题", card: "输入重点内容", tag: "跟踪重点", counter: "01" };
    const text = window.prompt(kind === "tag" ? "跟踪标签要显示什么？" : "图卡要显示什么？", seed?.name ?? defaults[kind])?.trim();
    if (!text) return;
    const graphic = createMotionGraphic(makeId("motion"), kind, text, playhead, Math.max(0.5, Math.min(4, duration - playhead || 3)), trackId, seed);
    runCommand({ type: "add_motion_graphic", graphic }, trackId ? "已把标签绑到跟踪主体，预览与输出会同步移动。" : `已加入 ${graphic.schema} 动态图卡。`);
  };
  const acceptTrackingSelection = async (rect: NormalizedRect) => {
    if (trackingPending.current) return;
    setTrackingSelection(rect);
    if (!trackingMode || !selectedClip) return;
    if (trackingMode.kind === "correct" && trackingMode.trackId) {
      const track = project.motionTracks.find((item) => item.id === trackingMode.trackId);
      if (!track) return setStatus("找不到要修正的跟踪数据。");
      const time = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.timelineStart));
      runCommand({ type: "set_motion_track_point", trackId: track.id, point: { frame: Math.round(time * track.analysisFps), time, rect, confidence: 1, status: "manual" } }, "已把当前框选写成手动修正帧，前后跟踪会接续使用。");
      setTrackingMode(undefined);
      return;
    }
    const asset = project.assets.find((item) => item.id === selectedClip.assetId);
    if (!asset || asset.kind !== "video" || !window.haoDesktop) return setStatus("动态跟踪需要桌面版视频素材。");
    const task = projectSession.beginTask(project);
    if (!acceptProjectTask(task, setStatus, "动态跟踪")) return;
    trackingPending.current = true;
    setTrackingBusy(true);
    setStatus("正在以 FFmpeg 采样并用 Rust 跟踪主体；视频越长需要越久…");
    try {
      const result = await window.haoDesktop.analyzeMotionTrack({
        sourcePath: asset.uri, sourceStart: selectedClip.sourceStart, duration: selectedClip.duration, fps: project.fps,
        sourceWidth: asset.width ?? project.width, sourceHeight: asset.height ?? project.height,
        initialTime: Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.timelineStart)), initialRect: rect,
        sourceSha256: asset.derivatives?.sourceSha256,
      });
      if (!acceptProjectTask(task, setStatus, "动态跟踪")) return;
      const trackId = makeId("motion-track");
      const role = trackingMode.kind === "podcast" ? trackingMode.role : "subject";
      const track: MotionTrack = { id: trackId, clipId: selectedClip.id, name: role === "host" ? "主持人" : role === "guest" ? "来宾" : "跟踪主体", role, engine: result.engine, analysisFps: result.analysisFps, initialRect: rect, points: result.points, lostRatio: result.lostRatio, createdAt: new Date().toISOString() };
      if (trackingMode.kind === "podcast" && trackingMode.role === "host") {
        runCommand({ type: "add_motion_track", track }, `主持人跟踪完成：${Math.round((1 - result.lostRatio) * 100)}% 有效帧。`);
        setTrackingSelection(undefined);
        setTrackingMode({ kind: "podcast", role: "guest", hostTrack: track });
        setStatus("第一位完成。现在请框住来宾的脸；证据不足的区间会保留双人画面，不会乱切。");
        return;
      }
      if (trackingMode.kind === "podcast" && trackingMode.role === "guest") {
        const hostTrack = trackingMode.hostTrack;
        if (!hostTrack) throw new Error("主持人跟踪数据遗失，请重新开始双人物导播");
        setStatus("两位人物跟踪完成，正在本地识别语音并创建可编辑导播时间轴…");
        const transcript = await window.haoDesktop.automaticCaptionMedia({
          sourcePath: asset.uri, sourceStart: selectedClip.sourceStart, duration: selectedClip.duration,
          sourceSha256: asset.derivatives?.sourceSha256, language: "auto",
        });
        if (!acceptProjectTask(task, setStatus, "双人物导播")) return;
        const { buildPodcastDirectorCommand } = await import("./application/podcastDirector");
        if (!acceptProjectTask(task, setStatus, "双人物导播")) return;
        const built = buildPodcastDirectorCommand({ project, clip: selectedClip, host: hostTrack, guest: track, cues: transcript.cues, idFactory: (kind, index) => `${makeId(kind)}-${index}` });
        if (built.command.type !== "batch") throw new Error("双人物导播命令格式错误");
        runCommand({ type: "batch", commands: [
          { type: "add_motion_track", track },
          { type: "set_caption_style", patch: { presetId: "clean_caption", backgroundColor: "#00000099", color: "#FFFFFF" } },
          ...built.command.commands,
        ] }, `Podcast 导播完成：${built.shots.length} 个可编辑镜位，${built.uncertainShots} 个不确定区间保留双人画面。`);
        setTrackingMode(undefined);
        setTrackingSelection(undefined);
        return;
      }
      const graphic = createMotionGraphic(makeId("motion"), "tag", "跟踪重点", playhead, Math.max(0.5, Math.min(selectedClip.timelineStart + selectedClip.duration - playhead, 4)), trackId);
      runCommand({ type: "batch", commands: [
        { type: "add_motion_track", track },
        { type: "add_motion_graphic", graphic },
      ] }, `跟踪完成：${Math.round((1 - result.lostRatio) * 100)}% 有效帧，已自动绑定标签${result.cacheHit ? "（缓存命中）" : ""}。`);
      setTrackingMode(undefined);
    } catch (error) {
      if (acceptProjectTask(task, setStatus, "动态跟踪")) setStatus(error instanceof Error ? `动态跟踪失败：${error.message}` : `动态跟踪失败：${String(error)}`);
    } finally { trackingPending.current = false; setTrackingBusy(false); }
  };
  const startPodcastDirector = () => {
    if (!selectedClip || project.assets.find((asset) => asset.id === selectedClip.assetId)?.kind !== "video") return setStatus("请先在 Timeline 选一段包含两位人物的视频。");
    setPlaying(false);
    setTrackingSelection(undefined);
    setTrackingMode({ kind: "podcast", role: "host" });
    runCommand({ type: "batch", commands: [
      { type: "set_editorial_profile", profile: "podcast_on_camera" },
      { type: "set_aesthetic_system", aestheticSystem: resolveAestheticSystem("podcast_on_camera", project.width > project.height ? "longform" : "shorts") },
    ] }, "已进入 Podcast 双人物导播并应用访谈美感标准。");
    setStatus("请先在预览画面框住主持人的脸；放开后会用 Rust 分析位置与局部说话动态。");
  };
  const { newProject, openProject, saveProject } = createAppProjectFileActions({
    api: window.haoDesktop, session: projectSession, loadOpenedProject,
    setRuntimeUrls, setSelectedClipId, setSelectedCaptionId, setPlayhead, setPlaying,
    setTrackingMode, setTrackingSelection, setStatus,
  });
  const submitAgentInstruction = (instruction: string) => submitAppAgentInstruction(instruction, {
    automatic, project, selectedClipId, selectedCaptionId, playhead, runCommand, setHistory, setStatus,
  });
  const mobile = useMobileRemote({ api: window.haoDesktop, snapshot: mobileSnapshot, onInstruction: submitAgentInstruction, onStatus: setStatus });

  const { renderVideo, renderOpenExrSequence, renderAlphaMaster } = createAppRenderActions({
    api: window.haoDesktop, project, setStatus, session: projectSession,
    onArtifactReady: async (snapshot, artifact) => {
      if (!projectSession.isCurrentSession(sessionId)) return false;
      const bound = await aestheticOutputOwner.bind(snapshot, artifact);
      if (!projectSession.isCurrentSession(sessionId)) return false;
      setAestheticOutputVersion(version => version + 1);
      return bound;
    },
  });

  const undoEdit = () => { setHistory((current) => undo(current)); setStatus("已复原上一步。"); };
  const redoEdit = () => { setHistory((current) => redo(current)); setStatus("已重做上一步。"); };
  const shortcutHandlers = useMemo(() => ({
    save: () => void saveProject(),
    "save-as": () => void saveProject(true),
    undo: undoEdit,
    redo: redoEdit,
    delete: deleteSelected,
    split: splitSelected,
    play: () => { if (duration > 0) { if (!playing && playhead >= duration) setPlayhead(0); setPlaying((current) => !current); } },
    "frame-back": () => setPlayhead((current) => Math.max(0, current - 1 / project.fps)),
    "frame-forward": () => setPlayhead((current) => Math.min(duration, current + 1 / project.fps)),
    "second-back": () => setPlayhead((current) => Math.max(0, current - 1)),
    "second-forward": () => setPlayhead((current) => Math.min(duration, current + 1)),
  }), [duration, playhead, playing, project.fps, projectPath, project, selectedCaption, selectedClip]);
  useEditorShortcuts(recovery.ready ? shortcutHandlers : {});

  if (!recovery.ready) return <main className="app-loading" aria-busy="true" data-shortcuts-blocked="true">正在检查未保存的工作…</main>;

  return <><Suspense fallback={<main className="app-loading" aria-label="正在加载剪辑助手工具">正在加载剪辑助手工具工作区…</main>}><EditorShell currentAestheticArtifact={currentAestheticArtifact} {...{
    history, project, projectSession, duration, theme, setTheme, isDesktop, playhead, setPlayhead, seekRevision, onPlaybackClock, playing, setPlaying,
    selectedClipId, setSelectedClipId, selectedCaptionId, setSelectedCaptionId, selectedClip,
    selectedClipAtPlayhead, selectedCaption, transitionNeighbors, selectedMotionTracks, activeLayers,
    activeAudioLayers, runtimeUrls, status, setStatus, trackingMode, setTrackingMode, trackingSelection,
    setTrackingSelection, trackingBusy, recovery, desktopActions, automatic, creativeLibrary, batchAutoEdit, mobile,
    newProject, openProject, saveProject, undoEdit, redoEdit, renderVideo, renderOpenExrSequence, renderAlphaMaster, importFiles,
    acceptTrackingSelection, startPodcastDirector, submitAgentInstruction, runCommand, updateAnimatedClipProperty,
    addMotionGraphic, addCaption, addTrack, addAssetToTimeline, makeSelectedPictureInPicture, precomposeSelected, applyShortFormTemplate, applyLongFormTemplate, addLowerThird, clearTemplateApplication, splitSelected, deleteSelected,
  }} /></Suspense><KamiBadge session={kamiSession} onLogout={onKamiLogout} /></>;
}

/** 卡密登录门：验证通过后才进入剪辑界面 */
function App() {
  const [session, setSession] = useState<KamiSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void verifyStoredKami().then((result) => {
      if (cancelled) return;
      if (result?.ok) setSession(result.session);
      else if (result && !result.ok && !result.network) setLoginError(result.error);
      setChecking(false);
    });
    return () => { cancelled = true; };
  }, []);

  if (checking) {
    return <main className="app-loading" aria-busy="true">剪辑助手工具 · 正在验证卡密…</main>;
  }
  if (!session) {
    return <KamiLogin initialError={loginError} onSuccess={setSession} />;
  }
  return (
    <EditorApp
      kamiSession={session}
      onKamiLogout={() => {
        storeSession(null);
        setSession(null);
        setLoginError("");
      }}
    />
  );
}

export default App;
