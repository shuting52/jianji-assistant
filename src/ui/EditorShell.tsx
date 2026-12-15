import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import type { ActivePreviewLayer } from "../application/previewMedia";
import { selectAutomaticMusicAsset } from "../creative/musicSelection";
import { buildCaptionTrimCommand, buildClipTrimCommand } from "../application/timelineTrim";
import { resolveAestheticSystem } from "../application/editkinAesthetic";
import type { useAutomaticEditing } from "../desktop/useAutomaticEditing";
import type { useBatchAutoEdit } from "../desktop/useBatchAutoEdit";
import type { useCreativeLibrary } from "../desktop/useCreativeLibrary";
import type { useDesktopActions } from "../desktop/useDesktopActions";
import type { useMobileRemote } from "../desktop/useMobileRemote";
import type { useProjectRecovery } from "../desktop/useProjectRecovery";
import { useResidentGpuPreview, type NativePreviewBounds } from "../desktop/useResidentGpuPreview";
import type { NativeAudioTransportState } from "../desktop/useNativeAudioPreviewPlayback";
import { useNativeEffectPreview } from "../desktop/useNativeEffectPreview";
import { useRemoteAgentLaunch } from "../desktop/useRemoteAgentLaunch";
import type { EditorCommand } from "../domain/commands";
import { animatedClipState } from "../domain/editGraph";
import { createClipMask, resolveMaskPath } from "../domain/masks";
import type { EditorHistory } from "../domain/history";
import { DEFAULT_COLOR_MANAGEMENT } from "../domain/types";
import { motionClipPresetCommands } from "../motion/motionClipPresets";
import { floatingFrameSceneCommands } from "../motion/floatingFrameScenes";
import type { CaptionCue, ClipLayout, EditProject, MotionGraphicKind, MotionGraphicPresetSeed, MotionTrack, NormalizedRect, TimelineClip } from "../domain/types";
import { makeId } from "../lib/format";
import type { EditorTheme } from "./theme";
import { Toolbar } from "./Toolbar";
import { WorkspaceControls } from "./WorkspaceControls";
import { OperationStatus } from "./OperationStatus";
import { MediaImportStatus } from "./MediaImportStatus";
import { WorkspaceResizeHandle } from "./WorkspaceResizeHandle";
import { useWorkspaceLayout } from "./workspaceLayout";
import { autoRotoRuntimeStatusFromReceipt, initialAutoRotoRuntimeStatus } from "./autoRotoRuntimeStatus";
import { runAutoRotoAction } from "../application/runAutoRotoAction";
import { acceptProjectTask } from "../application/projectTask";
import { PROJECT_FORMATS, projectFormatLabel } from "../application/projectFormats";
import type { ProjectTask } from "../application/projectSession";
import "./layoutHardening.css";
import "./projectFormatControl.css";

import { AgentConnectModal, AutoEditDialog, AgentPanel, BatchAutoEditPanel, BeginnerGuide, ColorWorkspace, DirectorConsole, EditingProfilePicker, FirstProjectStart, Inspector, MediaBin, MobileConnectModal, Preview, Timeline, WorkspaceDropImport, BEGINNER_GUIDE_KEY } from "./editorShellLazy";
import type { EditorShellProps, TrackingMode } from "./editorShellTypes";
export type { TrackingMode } from "./editorShellTypes";

export function EditorShell(props: EditorShellProps) {
  const [colorWorkspaceOpened, setColorWorkspaceOpened] = useState(false);
  const [directorConsoleOpened, setDirectorConsoleOpened] = useState(false);
  const [demoWorkspaceOpened, setDemoWorkspaceOpened] = useState(false);
  const [agentConnectOpened, setAgentConnectOpened] = useState(false);
  const [returnToRemoteAfterAgent, setReturnToRemoteAfterAgent] = useState(false);
  const [autoEditOpened, setAutoEditOpened] = useState(false);
  const [draggingAssetId, setDraggingAssetId] = useState<string>();
  const autoEditTarget = useRef<{ task: ProjectTask; clipId: string } | undefined>(undefined);
  const [autoRotoBusy, setAutoRotoBusy] = useState(false);
  const autoRotoBusyRef = useRef(false);
  const [autoRotoRuntimeStatus, setAutoRotoRuntimeStatus] = useState(() => initialAutoRotoRuntimeStatus(window.haoDesktop?.analyzeAutoRoto));
  const [beginnerGuideOpened, setBeginnerGuideOpened] = useState(() => window.localStorage.getItem(BEGINNER_GUIDE_KEY) !== "done");
  const workspace = useWorkspaceLayout();
  const {
    history, project, duration, theme, setTheme, isDesktop, playhead, setPlayhead, seekRevision, onPlaybackClock, playing, setPlaying,
    selectedClipId, setSelectedClipId, selectedCaptionId, setSelectedCaptionId, selectedClip,
    selectedClipAtPlayhead, selectedCaption, transitionNeighbors, selectedMotionTracks, activeLayers,
    activeAudioLayers, runtimeUrls, status, setStatus, trackingMode, setTrackingMode, trackingSelection,
    setTrackingSelection, trackingBusy, recovery, desktopActions, automatic, creativeLibrary, batchAutoEdit, mobile,
    newProject, openProject, saveProject, undoEdit, redoEdit, renderVideo, renderOpenExrSequence, renderAlphaMaster, importFiles,
    acceptTrackingSelection, startPodcastDirector, submitAgentInstruction, runCommand, updateAnimatedClipProperty,
    addMotionGraphic, addCaption, addTrack, addAssetToTimeline, makeSelectedPictureInPicture, precomposeSelected, applyShortFormTemplate, applyLongFormTemplate, addLowerThird, clearTemplateApplication, splitSelected, deleteSelected,
  } = props;
  // The browser build has no local Whisper/FFmpeg/Rust engines; say so up front instead of failing after a click.
  const engineUnavailableReason = isDesktop ? undefined : "网页版没有本地 Whisper／FFmpeg 引擎，这项功能需要桌面版。";
  const selectedAsset = selectedClip ? project.assets.find((asset) => asset.id === selectedClip.assetId) : undefined;
  const hasUserMedia = project.assets.some((asset) => asset.id !== "asset-demo");
  const showWelcome = !hasUserMedia && !demoWorkspaceOpened;
  const [nativePreviewBounds, setNativePreviewBounds] = useState<NativePreviewBounds>();
  const [audioTransport, setAudioTransport] = useState<NativeAudioTransportState>();
  const latestSeekRevision = useRef(seekRevision);
  latestSeekRevision.current = seekRevision;
  const publishPlaybackClock = useCallback((time: number) => {
    onPlaybackClock(Math.max(0, Math.min(duration, time)), seekRevision);
  }, [onPlaybackClock, duration, seekRevision]);
  const finishPlayback = useCallback(() => {
    if (latestSeekRevision.current === seekRevision) setPlaying(false);
  }, [seekRevision, setPlaying]);
  const updateAudioTransport = useCallback((next: NativeAudioTransportState) => {
    setAudioTransport(current => current?.mode === next.mode && current.generation === next.generation
      && current.ownerId===next.ownerId
      && current.seekRevision === next.seekRevision
      && current.projectId === next.projectId && current.projectRevision === next.projectRevision
      && current.projectUpdatedAt === next.projectUpdatedAt ? current : next);
  }, []);
  const updateNativePreviewBounds = useCallback((bounds: Omit<NativePreviewBounds, "revision">) => {
    setNativePreviewBounds((current) => ({ ...bounds, revision: (current?.revision ?? 0) + 1 }));
  }, []);
  const gpuPreview = useResidentGpuPreview(
    project,
    playhead,
    isDesktop && !showWelcome && !trackingMode,
    nativePreviewBounds,
    { playing, duration, seekRevision, audio: audioTransport, onClock: publishPlaybackClock, onEnded: finishPlayback },
  );
  const nativeEffectPreview = useNativeEffectPreview(
    window.haoDesktop,
    project,
    activeLayers,
    isDesktop && !showWelcome && !trackingMode,
  );
  const remoteAgentLaunch = useRemoteAgentLaunch(window.haoDesktop);
  const workspaceColumns = useMemo(() => [
    workspace.layout.mediaVisible && !directorConsoleOpened ? `${workspace.layout.mediaWidth}px 8px` : "",
    "minmax(0,1fr)",
    directorConsoleOpened ? "8px minmax(340px,440px)" : workspace.layout.inspectorVisible ? `8px ${workspace.layout.inspectorWidth}px` : "",
  ].filter(Boolean).join(" "), [directorConsoleOpened, workspace.layout.inspectorVisible, workspace.layout.inspectorWidth, workspace.layout.mediaVisible, workspace.layout.mediaWidth]);
  const shellStyle = {
    "--timeline-height": workspace.layout.timelineVisible ? `${workspace.layout.timelineHeight}px` : "0px",
  } as CSSProperties;
  const importState=creativeLibrary.importState;
  const importActive=Boolean(importState&&importState.phase!=="idle"&&importState.sessionId===props.projectSession.getSnapshot().sessionId);
  const closeBeginnerGuide = () => {
    window.localStorage.setItem(BEGINNER_GUIDE_KEY, "done");
    setBeginnerGuideOpened(false);
  };
  const shortcutsBlocked = beginnerGuideOpened || colorWorkspaceOpened || (directorConsoleOpened && showWelcome) || batchAutoEdit.show || mobile.showConnect || agentConnectOpened || autoEditOpened;
  const closeAgentConnect = () => {
    setAgentConnectOpened(false);
    if (!returnToRemoteAfterAgent) return;
    setReturnToRemoteAfterAgent(false);
    void mobile.open();
  };
  const openAutoEdit = () => {
    if (automatic.semantic.busy) return;
    if (!selectedClip) return setStatus("请先选一段要粗剪的视频或声音。");
    autoEditTarget.current = { task: props.projectSession.beginTask(project), clipId: selectedClip.id };
    setAutoEditOpened(true);
  };

  // Only shell-local help navigation belongs here. App/useEditorShortcuts is
  // the single owner of save, history, editing and playback shortcuts.
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      const target = event.target instanceof Element ? event.target : undefined;
      if (beginnerGuideOpened) {
        if (event.key === "Escape") { event.preventDefault(); closeBeginnerGuide(); }
        return;
      }
      if (shortcutsBlocked || target?.closest("input,textarea,select,button,[contenteditable]:not([contenteditable='false'])")) return;
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setBeginnerGuideOpened(true);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [beginnerGuideOpened, shortcutsBlocked]);

  const runAutoRoto = (maskId: string, sourceProject = project) => runAutoRotoAction({
    projectSession: props.projectSession, project: sourceProject, clipId: selectedClipId, maskId, playhead,
    analyze: window.haoDesktop?.analyzeAutoRoto, busy: autoRotoBusyRef,
    onBusy: setAutoRotoBusy, onPlaying: setPlaying, onStatus: setStatus,
    validateResult: autoRotoRuntimeStatusFromReceipt, onRuntimeStatus: setAutoRotoRuntimeStatus, onCommand: runCommand,
  });

  const runQuickAutoRoto = () => {
    if (autoRotoBusyRef.current || !acceptProjectTask(props.projectSession.beginTask(project), setStatus, "动态抠像")) return;
    if (!selectedClip || !selectedAsset || selectedAsset.kind !== "video") return setStatus("动态抠像需要先选一段视频。");
    const existing = selectedClip.masks?.find((mask) => mask.kind === "subject");
    if (existing) {
      if (!existing.enabled) runCommand({ type: "update_clip_mask", clipId: selectedClip.id, maskId: existing.id, patch: { enabled: true } });
      void runAutoRoto(existing.id, props.projectSession.getSnapshot().history.present);
      return;
    }
    const mask = createClipMask(makeId("mask"), "subject");
    runCommand({ type: "add_clip_mask", clipId: selectedClip.id, mask }, "已创建中央主体范围，开始逐格动态抠像。");
    void runAutoRoto(mask.id, props.projectSession.getSnapshot().history.present);
  };

  return (
    <main className="app-shell" data-import-active={importActive} data-shortcuts-blocked={shortcutsBlocked} data-workspace-mode={showWelcome ? "welcome" : "editor"} data-text-size={workspace.layout.textSize} style={shellStyle}>
      <Suspense fallback={null}><WorkspaceDropImport
        onBrowserFiles={(files) => void importFiles(files)}
        onDesktopPaths={isDesktop ? (paths) => void creativeLibrary.importDesktopPaths(paths) : undefined}
        onStatus={setStatus}
      /></Suspense>
      <Toolbar
        projectName={project.name}
        hasUserMedia={hasUserMedia}
        workspaceMode={showWelcome ? "welcome" : "editor"}
        theme={theme}
        onThemeChange={setTheme}
        dirty={recovery.dirty}
        recoveryState={recovery.recoveryState}
        playhead={playhead}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        isDesktop={isDesktop}
        onNew={() => { setDemoWorkspaceOpened(false); newProject(); }}
        onOpen={openProject}
        onSave={() => void saveProject()}
        onUndo={undoEdit}
        onRedo={redoEdit}
        onExport={renderVideo}
        onExportOpenExrSequence={() => void renderOpenExrSequence()}
        onExportAlphaMaster={() => void renderAlphaMaster()}
        onOpenAgentConnect={() => { setReturnToRemoteAfterAgent(false); setAgentConnectOpened(true); }}
        onAutoEdit={openAutoEdit}
        autoEditBusy={automatic.semantic.busy}
        autoEditUnavailableReason={engineUnavailableReason}
        onMobileRemote={window.haoDesktop?.startMobileRemote ? () => void mobile.open() : undefined}
        mobileRemoteActive={mobile.remote?.active}
        mobileRemoteCount={mobile.remoteStatus?.connectedCount}
        onCheckUpdates={desktopActions.checkForUpdates}
        onDirectorConsole={() => setDirectorConsoleOpened(true)}
        onHelp={() => setBeginnerGuideOpened(true)}
        workspaceControls={<WorkspaceControls layout={workspace.layout} onPreset={workspace.choosePreset} onPatch={workspace.patch} onReset={workspace.reset} />}
      />
      {importActive&&importState?<MediaImportStatus state={importState} onRetry={()=>void creativeLibrary.retryFailedImports()}/>:null}
      {showWelcome ? <Suspense fallback={<section className="first-project-loading" aria-label="正在准备开始画面" />}><FirstProjectStart
        isDesktop={isDesktop}
        onImport={importFiles}
        onDesktopImport={isDesktop ? () => void creativeLibrary.importDesktopMedia() : undefined}
        onOpenProject={isDesktop ? () => void openProject() : undefined}
        onExploreDemo={() => setDemoWorkspaceOpened(true)}
        onHelp={() => setBeginnerGuideOpened(true)}
        onConnectAgent={isDesktop ? () => setAgentConnectOpened(true) : undefined}
      /></Suspense> : <>
      <section className="workspace-grid" style={{ gridTemplateColumns: workspaceColumns }} data-testid="modular-workspace">
        {!hasUserMedia && <div className="demo-workspace-banner" data-testid="demo-workspace-banner"><b>示范模式</b><span>{isDesktop ? "先熟悉界面；加入自己的视频后才会启用自动剪辑与输出" : "先熟悉界面；加入自己的视频后可手动剪辑并下载项目档。自动剪辑与视频输出需要桌面版"}</span></div>}
        {workspace.layout.mediaVisible && !directorConsoleOpened && <><Suspense fallback={<aside className="panel media-bin" aria-label="正在加载素材面板" />}><MediaBin
          assets={project.assets}
          runtimeUrls={runtimeUrls}
          onImport={importFiles}
          onDesktopImport={isDesktop ? () => void creativeLibrary.importDesktopMedia() : undefined}
          creativeLibrary={creativeLibrary.library}
          creativeLoading={creativeLibrary.loading}
          onCreativeImport={isDesktop ? (assetId) => void creativeLibrary.importCreativeAsset(assetId) : undefined}
          creativeImportingId={creativeLibrary.importingId}
          creativePreviewingId={creativeLibrary.previewingId}
          onCreativePreview={isDesktop ? (assetId) => void creativeLibrary.previewCreativeAsset(assetId) : undefined}
          onCreativeResolve={isDesktop ? creativeLibrary.resolveCreativeAssetPreview : undefined}
          onAutoMusic={isDesktop ? () => {
            const selected = selectAutomaticMusicAsset(creativeLibrary.library?.assets ?? [], { projectName: project.name, duration });
            if (!selected) return setStatus("音乐库尚未就绪，或找不到符合的曲目。");
            setStatus(`已选出「${selected.name}」${selected.bpm ? ` · ${Math.round(selected.bpm)} BPM` : ""}，正在加入配乐…`);
            void creativeLibrary.importCreativeAsset(selected.id);
          } : undefined}
          onBatchAutoEdit={isDesktop ? () => void batchAutoEdit.start(project.editorialProfile) : undefined}
          batchSummary={batchAutoEdit.summary}
          onOpenBatch={() => batchAutoEdit.setShow(true)}
          onAddAssetToTimeline={(assetId) => addAssetToTimeline(assetId, "timeline")}
          onAddAssetAsPictureInPicture={(assetId) => addAssetToTimeline(assetId, "pip")}
          onAssetDragStart={setDraggingAssetId}
          onAssetDragEnd={() => setDraggingAssetId(undefined)}
          onApplyShortTemplate={(templateId) => void applyShortFormTemplate(templateId)}
          onApplyLongTemplate={(templateId) => void applyLongFormTemplate(templateId)}
          onAddLowerThird={addLowerThird}
          motionGraphics={project.motionGraphics}
          captions={project.captions}
          directorMarkers={project.director.markers}
          templateApplication={project.templateApplication}
          onDeleteMotionGraphic={(graphicId) => runCommand({ type: "delete_motion_graphic", graphicId }, "已删除这个动态字卡，可复原。")} 
          onDeleteCaption={(captionId) => runCommand({ type: "delete_caption", captionId }, "已删除模板示范字幕，可复原。")} 
          onDeleteDirectorMarker={(markerId) => runCommand({ type: "delete_director_marker", markerId }, "已删除模板节奏备注，可复原。")} 
          onClearTemplateApplication={clearTemplateApplication}
          pluginRegistry={creativeLibrary.plugins}
          pluginLoading={creativeLibrary.pluginLoading}
          pluginBusyId={creativeLibrary.pluginBusy}
          hasSelectedClip={Boolean(selectedClip)}
          onApplyPlugin={isDesktop ? (pluginId, capabilityId, parameters) => {
            const capability = creativeLibrary.plugins?.plugins.find((plugin) => plugin.id === pluginId)?.capabilities.find((item) => item.id === capabilityId);
            const projectOnly = capability?.runtimeType === "editgraph_commands"
              && capability.commandScopes.length > 0
              && capability.commandScopes.every((scope) => scope === "project");
            if (!selectedClip && !projectOnly) return setStatus("先在时间轴选一个片段，再应用这个插件工具。");
            void creativeLibrary.invokePluginTool(pluginId, capabilityId, selectedClip?.id ?? project.id, parameters);
          } : undefined}
          onOpenPluginFolder={isDesktop ? () => void creativeLibrary.openPluginFolder() : undefined}
          onRefreshPlugins={isDesktop ? () => void creativeLibrary.refreshPlugins() : undefined}
          workflowProfile={creativeLibrary.workflowProfile}
          onWorkflowProfileChange={isDesktop ? creativeLibrary.updateWorkflowProfile : undefined}
        /></Suspense><WorkspaceResizeHandle axis="horizontal" label="调整素材面板宽度" onDelta={(delta) => workspace.resize("media", delta)} /></>}
        <div className="center-workspace">
          <Suspense fallback={<section className="preview-panel" aria-label="正在加载播放器" />}><Preview
            onRebuildPreview={isDesktop ? creativeLibrary.repairPreview : undefined}
            previewRepair={creativeLibrary.previewRepair}
            layers={nativeEffectPreview.layers}
            audioLayers={activeAudioLayers}
            projectWidth={project.width}
            projectHeight={project.height}
            playhead={playhead}
            projectDuration={duration}
            projectFps={project.fps}
            captions={project.captions}
            captionStyle={project.captionStyle}
            project={project}
            gpuPreviewUrl={gpuPreview.frameUrl}
            nativeGpuPreview={gpuPreview.nativeSurfaceActive}
            gpuPreviewAdmission={gpuPreview.admission}
            gpuPreviewFallbackReason={gpuPreview.fallbackReason}
            gpuPreviewAdmissionDiagnostic={gpuPreview.admissionDiagnostic}
            autonomousGpuPlayback={gpuPreview.autonomousPlayback}
            nativeGpuPlaybackPreparing={gpuPreview.nativePlaybackPreparing}
            seekRevision={seekRevision}
            onPlaybackClock={publishPlaybackClock}
            onAudioTransportChange={updateAudioTransport}
            nativeEffectPreviewReadyClipIds={nativeEffectPreview.readyClipIds}
            nativeEffectPreviewPendingClipIds={nativeEffectPreview.pendingClipIds}
            nativeEffectPreviewErrors={nativeEffectPreview.errorByClipId}
            onNativeSurfaceBoundsChange={updateNativePreviewBounds}
            trackingSelectionEnabled={Boolean(trackingMode)}
            trackingSelection={trackingSelection}
            onTrackingSelectionChange={(rect) => void acceptTrackingSelection(rect)}
            playing={playing}
            onPlayingChange={setPlaying}
            onPlayheadChange={(time) => setPlayhead(Math.max(0, Math.min(duration, time)))}
          /></Suspense>
          <Suspense fallback={null}><EditingProfilePicker
            profile={project.editorialProfile}
            hasVideo={Boolean(selectedClip && selectedAsset?.kind === "video")}
            trackingBusy={trackingBusy}
            onChange={(profile) => runCommand({ type: "batch", commands: [
              { type: "set_editorial_profile", profile },
              { type: "set_aesthetic_system", aestheticSystem: resolveAestheticSystem(profile, project.width > project.height ? "longform" : "shorts") },
            ] }, "已应用剪辑类型与匿名美感标准；自动剪辑、批量与 AI 都会沿用。")}
            onStartSpeakerDirector={startPodcastDirector}
            unavailableReason={engineUnavailableReason}
          /></Suspense>
          {workspace.layout.automationVisible && <Suspense fallback={null}><AgentPanel
            status={status}
            hasMedia={hasUserMedia}
            onSubmit={submitAgentInstruction}
            onSmartCut={() => void automatic.smartCut.run()}
            smartCutBusy={automatic.smartCut.busy}
            onAutomaticCaptions={(mode) => void automatic.captions.run(mode)}
            automaticCaptionsBusy={automatic.captions.busy}
            onSceneSplit={() => void automatic.scenes.run()}
            sceneSplitBusy={automatic.scenes.busy}
            onSemanticAutoEdit={openAutoEdit}
            unavailableReason={engineUnavailableReason}
            semanticAutoEditBusy={automatic.semantic.busy}
            semanticAutoEditStage={automatic.semantic.stage}
            onOpenAgentConnect={isDesktop ? () => setAgentConnectOpened(true) : undefined}
          /></Suspense>}
        </div>
        {workspace.layout.inspectorVisible && !directorConsoleOpened && <><WorkspaceResizeHandle axis="horizontal" label="调整属性面板宽度" onDelta={(delta) => workspace.resize("inspector", delta)} /><Suspense fallback={<aside className="inspector inspector-empty"><small>正在加载调整面板…</small></aside>}><Inspector
          projectFps={project.fps}
          playhead={playhead}
          pluginRegistry={creativeLibrary.plugins}
          clip={selectedClipAtPlayhead}
          caption={selectedCaption}
          captionStyle={project.captionStyle}
          tracks={project.tracks}
          canTransitionIn={transitionNeighbors.before}
          canTransitionOut={transitionNeighbors.after}
          asset={selectedAsset}
          previewSource={selectedAsset ? runtimeUrls[`${selectedAsset.id}:thumbnail`] ?? (selectedAsset.kind === "image" ? runtimeUrls[selectedAsset.id] : undefined) : undefined}
          onMove={(timelineStart) => {
            if (selectedClip && Number.isFinite(timelineStart)) runCommand({ type: "move_clip", clipId: selectedClip.id, timelineStart }, "已更新片段位置。");
          }}
          onTrackChange={(trackId) => {
            if (selectedClip) runCommand({ type: "move_clip_to_track", clipId: selectedClip.id, trackId, timelineStart: selectedClip.timelineStart }, "已把片段移到新轨道。");
          }}
          onVolumeChange={(volume) => {
            if (selectedClip && Number.isFinite(volume)) runCommand({ type: "set_clip_volume", clipId: selectedClip.id, volume }, "已更新片段音量。");
          }}
          onTrimStart={() => {
            if (selectedClip) runCommand({ type: "trim_clip_start", clipId: selectedClip.id, seconds: playhead - selectedClip.timelineStart }, "已把播放头设为片段入点。");
          }}
          onTrimEnd={() => {
            if (selectedClip) runCommand({ type: "trim_clip_end", clipId: selectedClip.id, seconds: selectedClip.timelineStart + selectedClip.duration - playhead }, "已把播放头设为片段出点。");
          }}
          onTransformChange={(patch) => updateAnimatedClipProperty("transform", patch)}
          scene25d={project.scene25d}
          onScene25dToggle={(enabled) => runCommand({ type: "configure_scene_25d", enabled }, enabled ? "已启用原生 2.5D 场景；相机、灯光与平面深度会进入同一条 GPU graph。" : "已退出 2.5D 场景并回到一般 2D 图层。")}
          onScene25dChange={(settings) => runCommand({ type: "set_scene_25d_settings", settings }, "已更新 2.5D 相机／灯光设置。")}
          onTransform3dChange={(patch) => {
            if (selectedClip) runCommand({ type: "update_clip_transform_3d", clipId: selectedClip.id, patch }, "已更新 2.5D 平面位置。 ");
          }}
          onSetFloatingFrame={(frame) => {
            if (selectedClip) runCommand({ type: "set_clip_floating_frame", clipId: selectedClip.id, frame }, frame ? "已应用可编辑浮空视频框。" : "已移除浮空视频框。");
          }}
          portraitCanvas={project.height > project.width}
          onApplyFloatingScene={(preset) => {
            if (!selectedClip) return;
            try {
              runCommand({ type: "batch", commands: floatingFrameSceneCommands(project, selectedClip.id, preset) }, "已创建三层可编辑直式浮空框舞台，可复原。");
            } catch (error) { setStatus(error instanceof Error ? error.message : "浮空框舞台应用失败"); }
          }}
          onApplyClipMotionPreset={(preset) => {
            if (!selectedClip) return;
            try {
              runCommand({ type: "batch", commands: motionClipPresetCommands(selectedClip, project.fps, preset) }, "已应用逐格 Motion 动画，可复原。");
            } catch (error) { setStatus(error instanceof Error ? error.message : "Motion 动画应用失败"); }
          }}
          particleSimulation={project.particleSimulation}
          onParticleSimulationToggle={(enabled) => runCommand({ type: "configure_particle_simulation", enabled }, enabled ? "已启用原生 GPU 粒子 VFX；预览与输出会使用同一个 fixed-seed 仿真。" : "已移除粒子 VFX。")}
          onParticleSimulationChange={(settings) => runCommand({ type: "set_particle_simulation_settings", settings }, "已更新粒子 VFX。")}
          onLayerChange={(patch) => {
            if (selectedClip) runCommand({ type: "set_clip_layer", clipId: selectedClip.id, patch }, "已更新图层合成设置。");
          }}
          onExpressionChange={(property, expression) => {
            if (selectedClip) runCommand({ type: "set_clip_expression", clipId: selectedClip.id, property, expression }, expression ? "已应用安全表达式。" : "已清除表达式。");
          }}
          onMediaFrameApply={(layout, name) => {
            if (selectedClip) runCommand({ type: "set_clip_layout", clipId: selectedClip.id, layout }, `已应用「${name}」媒体框；仍使用原始真实素材。`);
          }}
          onColorChange={(patch) => updateAnimatedClipProperty("color", patch)}
          onCreativeChange={(patch) => {
            if (selectedClip) runCommand({ type: "set_clip_creative", clipId: selectedClip.id, patch }, "已应用 Hao Creator Pack，预览与输出会使用同一设置。");
          }}
          onNativeEffectAdd={(instance) => {
            if (selectedClip) runCommand({ type: "add_native_effect", clipId: selectedClip.id, instance }, "已加入原生 GPU 动态模糊；预览与输出共用 shutter sampling。 ");
          }}
          onNativeEffectUpdate={(instanceId, patch) => {
            if (selectedClip) runCommand({ type: "update_native_effect", clipId: selectedClip.id, instanceId, patch }, "已更新原生效果；正式输出会使用这组参数。");
          }}
          onNativeEffectReorder={(instanceId, toIndex) => {
            if (selectedClip) runCommand({ type: "reorder_native_effect", clipId: selectedClip.id, instanceId, toIndex }, "已调整效果顺序；预览与正式输出会依这个顺序运行。");
          }}
          onNativeEffectRemove={(instanceId) => {
            if (selectedClip) runCommand({ type: "remove_native_effect", clipId: selectedClip.id, instanceId }, "已移除原生效果；可直接复原。");
          }}
          onAddKeyframe={() => {
            if (!selectedClip) return;
            const time = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.timelineStart));
            const animated = animatedClipState(selectedClip, time);
            runCommand({
              type: "add_keyframe",
              clipId: selectedClip.id,
              keyframe: { id: makeId("keyframe"), time, transform: animated.transform, color: animated.color, easing: "linear" },
            }, `已在片段 ${time.toFixed(2)} 秒加入关键帧。`);
          }}
          onKeyframeEasingChange={(keyframeId, easing) => {
            if (selectedClip) runCommand({ type: "update_keyframe", clipId: selectedClip.id, keyframeId, patch: { easing } }, `已切换为 ${easing} 插值。`);
          }}
          onDeleteKeyframe={(keyframeId) => {
            if (selectedClip) runCommand({ type: "delete_keyframe", clipId: selectedClip.id, keyframeId }, "已删除关键帧。");
          }}
          motionTracks={selectedMotionTracks}
          trackingBusy={trackingBusy}
          trackingSelectionActive={Boolean(trackingMode)}
          trackingSelection={trackingSelection}
          onBeginMotionTrack={() => {
            if (!isDesktop) return setStatus("动态跟踪需要桌面版的本地分析引擎；网页版无法使用。");
            if (!selectedClip || project.assets.find((asset) => asset.id === selectedClip.assetId)?.kind !== "video") return setStatus("请先选一段视频。");
            setPlaying(false);
            setTrackingSelection(undefined);
            setTrackingMode({ kind: "new" });
            setStatus("请直接在预览画面拖拽框住要跟踪的人或对象，放开后会自动分析。");
          }}
          onCorrectMotionTrack={(trackId) => {
            setPlaying(false);
            setTrackingSelection(undefined);
            setTrackingMode({ kind: "correct", trackId });
            setStatus("在预览画面重新框住主体，这一帧会成为手动修正点。");
          }}
          onDeleteMotionTrack={(trackId) => runCommand({ type: "delete_motion_track", trackId }, "已移除跟踪数据；已绑定的图卡会保留为静态图卡。")}
          onAddMotionGraphic={addMotionGraphic}
          motionGraphics={project.motionGraphics}
          onUpdateMotionGraphic={(graphicId, patch) => runCommand({ type: "update_motion_graphic", graphicId, patch }, "已更新动态图卡，预览与输出会同步。")}
          onDeleteMotionGraphic={(graphicId) => runCommand({ type: "delete_motion_graphic", graphicId }, "已删除动态图卡，可随时复原。")}
          onCaptionChange={(patch) => {
            if (selectedCaption) runCommand({ type: "update_caption", captionId: selectedCaption.id, patch }, "已更新字幕。");
          }}
          onCaptionStyleChange={(presetId) => {
            const task = props.projectSession.beginTask(project);
            void import("../creative/corePack")
              .then(({ captionStyleFromPreset }) => {
                if (acceptProjectTask(task, setStatus, "文本风格加载")) runCommand({ type: "set_caption_style", patch: captionStyleFromPreset(presetId) }, "已应用文本风格。");
              })
              .catch((error) => {
                if (acceptProjectTask(task, setStatus, "文本风格加载")) setStatus(error instanceof Error ? error.message : "无法加载文本风格");
              });
          }}
          onCaptionStylePatch={(patch) => runCommand({ type: "set_caption_style", patch }, "已更新字幕字体，预览与输出会使用内置字体。")}
          onOpenColorWorkspace={() => {
            if (!selectedClip || !selectedAsset || selectedAsset.kind === "audio") return setStatus("请先选一段视频或照片。");
            setPlaying(false);
            setColorWorkspaceOpened(true);
          }}
          onAddCaption={addCaption}
          onMakePictureInPicture={makeSelectedPictureInPicture}
          onAddMask={(kind) => {
            if (!selectedClip || !selectedAsset || selectedAsset.kind === "audio") return setStatus("请先选一段视频或照片。");
            const mask = createClipMask(makeId("mask"), kind);
            runCommand({ type: "add_clip_mask", clipId: selectedClip.id, mask }, `已添加「${mask.name}」；可调整羽化、扩张、反转与跟踪。`);
          }}
          onUpdateMask={(maskId, patch) => {
            if (selectedClip) runCommand({ type: "update_clip_mask", clipId: selectedClip.id, maskId, patch }, "已更新遮罩，预览与输出会使用同一设置。");
          }}
          onDeleteMask={(maskId) => {
            if (selectedClip) runCommand({ type: "delete_clip_mask", clipId: selectedClip.id, maskId }, "已删除遮罩，可随时复原。");
          }}
          onBindMaskTrack={(maskId, trackId) => {
            if (selectedClip) runCommand({ type: "set_clip_mask_track", clipId: selectedClip.id, maskId, trackId }, trackId ? "遮罩已绑定动态跟踪；失追影格会安全隐藏。" : "遮罩已改回手动路径。");
          }}
          onSetMaskKeyframe={(maskId) => {
            if (!selectedClip) return;
            const mask = selectedClip.masks?.find((item) => item.id === maskId);
            if (!mask) return;
            const time = Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.timelineStart));
            const resolved = resolveMaskPath(project, selectedClip, mask, time);
            runCommand({ type: "set_clip_mask_keyframe", clipId: selectedClip.id, maskId, keyframe: { frame: Math.round(time * project.fps), time, points: resolved.points, confidence: 1, status: "manual" } }, `已在第 ${Math.round(time * project.fps)} 格加入手动遮罩修正。`);
          }}
          onFreezeMask={(maskId) => {
            if (!selectedClip) return;
            const mask = selectedClip.masks?.find((item) => item.id === maskId);
            if (mask?.matteSequence) runCommand({ type: "freeze_clip_mask_range", clipId: selectedClip.id, maskId, fromFrame: 0, toFrame: Math.ceil(selectedClip.duration * project.fps) }, "已冻结逐像素 matte sequence。");
            else setStatus("矢量遮罩没有逐帧分析可以冻结；请先运行 Auto Roto 或只保留手动路径。");
          }}
          onAutoRotoMask={(maskId) => void runAutoRoto(maskId)}
          onQuickAutoRoto={runQuickAutoRoto}
          onChromaKeyChange={(settings) => {
            if (selectedClip) runCommand({ type: "set_clip_chroma_key", clipId: selectedClip.id, settings }, settings?.enabled ? "已打开 剪辑助手工具 绿／蓝幕 Keyer；兼容预览与正式输出使用同一公式。" : "已关闭绿／蓝幕 Keyer。");
          }}
          autoRotoBusy={autoRotoBusy}
          autoRotoRuntimeStatus={autoRotoRuntimeStatus}
        /></Suspense></>}
        {directorConsoleOpened && <><div className="director-divider" aria-hidden="true" /><Suspense fallback={<aside aria-label="正在加载导演台" />}><DirectorConsole docked project={project} runtimeUrls={runtimeUrls} playhead={playhead} currentArtifact={props.currentAestheticArtifact} onSeek={(time) => setPlayhead(Math.max(0, Math.min(Math.max(duration, 12), time)))} onCommand={runCommand} onClose={() => setDirectorConsoleOpened(false)} /></Suspense></>}
      </section>
      {workspace.layout.timelineVisible && <div className="timeline-region"><WorkspaceResizeHandle axis="vertical" label="调整时间轴高度" onDelta={(delta) => workspace.resize("timeline", delta)} /><Suspense fallback={<section className="timeline-shell" aria-label="正在加载时间轴" />}><Timeline
        project={project}
        duration={duration}
        playhead={playhead}
        selectedClipId={selectedClipId}
        selectedCaptionId={selectedCaptionId}
        runtimeUrls={runtimeUrls}
        draggingAssetId={draggingAssetId}
        onInsertAsset={(assetId, trackId, timelineStart) => addAssetToTimeline(assetId, "timeline", { trackId, timelineStart })}
        onSeek={(time) => setPlayhead(Math.max(0, Math.min(Math.max(duration, 12), time)))}
        onSelect={(clipId) => { setSelectedCaptionId(undefined); setSelectedClipId(clipId); }}
        onSelectCaption={(captionId) => { setSelectedClipId(undefined); setSelectedCaptionId(captionId); }}
        onMoveClip={(clipId, timelineStart, trackId) => {
          const clip = project.tracks.flatMap((track) => track.clips).find((item) => item.id === clipId);
          if (!clip) return;
          if (clip.trackId === trackId) runCommand({ type: "move_clip", clipId, timelineStart }, "已移动片段，可复原。");
          else runCommand({ type: "move_clip_to_track", clipId, trackId, timelineStart }, "已把片段移到新轨道，可复原。");
        }}
        onMoveCaption={(captionId, start) => runCommand({ type: "update_caption", captionId, patch: { start } }, "已移动字幕，可复原。")} 
        onTrimClip={(clipId, edge, seconds) => {
          const clip = project.tracks.flatMap((track) => track.clips).find((item) => item.id === clipId);
          if (!clip) return;
          runCommand(buildClipTrimCommand(clip, edge, seconds), `已拖拽修剪${edge === "start" ? "开头" : "结尾"} ${seconds.toFixed(2)} 秒；一次复原即可恢复。`);
        }}
        onTrimCaption={(captionId, edge, seconds) => {
          const caption = project.captions.find((item) => item.id === captionId);
          if (!caption) return;
          runCommand(buildCaptionTrimCommand(caption, edge, seconds, project.fps), `已拖拽修剪字幕${edge === "start" ? "开头" : "结尾"}。`);
        }}
        onAddCaption={addCaption}
        onAddTrack={addTrack}
        onRenameTrack={(trackId, name) => runCommand({ type: "rename_track", trackId, name }, `轨道已重命名为「${name}」。`)}
        onToggleTrackLock={(trackId) => runCommand({ type: "toggle_track_lock", trackId }, "已切换轨道锁定状态。")}
        onDeleteTrack={(trackId) => runCommand({ type: "delete_track", trackId }, "已删除空轨道，可复原。")}
        onMakePictureInPicture={() => makeSelectedPictureInPicture()}
        onPrecompose={precomposeSelected}
        onToggleMute={(trackId) => runCommand({ type: "toggle_track_mute", trackId }, "已切换轨道静音。")}
        onSplit={splitSelected}
        onDelete={deleteSelected}
      /></Suspense></div>}
      </>}
      <footer className="status-bar">
        <span data-testid="save-state"><i className={recovery.recoveryState === "error" ? "red" : "green"} /> {recovery.dirty ? recovery.recoveryState === "saved" ? "未保存 · Autosave 安全" : recovery.recoveryState === "error" ? "未保存 · Autosave 失败" : "未保存 · Autosave…" : "所有变更已保存"}</span>
        <details className="project-format-control" data-testid="project-format-control" data-project-width={project.width} data-project-height={project.height}><summary aria-label="设置项目比例"><span data-testid="project-resolution">{projectFormatLabel(project.width, project.height)}</span><small>{project.width}×{project.height} · {project.fps} fps</small></summary><div><header><strong>项目比例</strong><span>只改画布，不破坏原素材；可再到检查器调整裁切与位置。</span></header>{PROJECT_FORMATS.map((format) => <button type="button" key={format.id} aria-label={`切换为 ${format.ratio} ${format.label}`} title={`${format.ratio} ${format.label} · ${format.width}×${format.height}`} className={project.width === format.width && project.height === format.height ? "active" : ""} onClick={(event) => { runCommand({ type: "set_project_resolution", width: format.width, height: format.height }, `项目已切换为 ${format.ratio} ${format.label}；素材位置与裁切仍可逐片调整。`); event.currentTarget.closest("details")?.removeAttribute("open"); }}><b>{format.ratio}</b><span><strong>{format.label}</strong><small>{format.use}</small></span></button>)}</div></details>
        <OperationStatus status={status} runtimeInfo={isDesktop ? `桌面版 · 即时预览 · 自动保存${mobile.remote?.active ? ` · 手机已连接${mobile.remoteStatus?.connectedCount ? ` ${mobile.remoteStatus.connectedCount}` : ""}` : ""}` : "本地编辑 · 自动保存"} />
      </footer>
      {beginnerGuideOpened && <Suspense fallback={null}><BeginnerGuide onClose={closeBeginnerGuide} onChooseMedia={() => document.querySelector<HTMLElement>('[data-testid="import-media-button"]')?.click()} /></Suspense>}
      {mobile.showConnect && (
        <Suspense fallback={null}><MobileConnectModal remote={mobile.remote} status={mobile.remoteStatus} networkSummary={mobile.networkSummary} agentLaunch={remoteAgentLaunch.state} onStartAgent={remoteAgentLaunch.start} onCancelAgent={remoteAgentLaunch.cancel} onClose={() => mobile.setShowConnect(false)} onStart={(confirmed) => void mobile.start(confirmed)} onStop={() => void mobile.stop()} onRevoke={(deviceId) => void mobile.revoke(deviceId)} onOpenAgentConnect={() => { mobile.setShowConnect(false); setReturnToRemoteAfterAgent(true); setAgentConnectOpened(true); }} /></Suspense>
      )}
      {batchAutoEdit.show && batchAutoEdit.session && (
        <Suspense fallback={null}>
          <BatchAutoEditPanel
            session={batchAutoEdit.session}
            onClose={() => batchAutoEdit.setShow(false)}
            onRetry={(jobId) => void batchAutoEdit.retry(jobId)}
            onOpenProject={(jobId) => void batchAutoEdit.openProject(jobId)}
          />
        </Suspense>
      )}
      {colorWorkspaceOpened && selectedClip && selectedAsset && (
        <Suspense fallback={null}><ColorWorkspace asset={selectedAsset} clip={selectedClip} source={runtimeUrls[selectedAsset.id]} playhead={playhead} colorManagement={project.colorManagement ?? DEFAULT_COLOR_MANAGEMENT} onColorManagementChange={(patch) => runCommand({ type: "set_project_color_management", patch }, patch.mode === "aces2" ? "已切换 ACES 2.0 专业色彩管理。" : "已切换快速 Rec.709。") } onColorChange={(patch) => runCommand({ type: "set_clip_color", clipId: selectedClip.id, patch }, "已更新 Primary Grade。") } onInputColorSpaceChange={(interpretation) => runCommand({ type: "set_asset_color_interpretation", assetId: selectedAsset.id, interpretation }, interpretation === "log_unresolved" ? "已标记为未解读 Log；输出会安全阻挡。" : "已更新 Input Transform。") } onAlphaModeChange={(alphaMode) => runCommand({ type: "set_asset_alpha_mode", assetId: selectedAsset.id, alphaMode }, alphaMode === "premultiplied" ? "已启用 Premultiplied Alpha 解码，避免透明边缘黑边。" : "已更新素材 Alpha 模式。") } onClose={() => setColorWorkspaceOpened(false)} /></Suspense>
      )}
      {directorConsoleOpened && showWelcome && (
        <Suspense fallback={null}><DirectorConsole project={project} playhead={playhead} currentArtifact={props.currentAestheticArtifact} onSeek={(time) => setPlayhead(Math.max(0, Math.min(Math.max(duration, 12), time)))} onCommand={runCommand} onClose={() => setDirectorConsoleOpened(false)} /></Suspense>
      )}
      {agentConnectOpened && <Suspense fallback={null}><AgentConnectModal onClose={closeAgentConnect} onConnect={desktopActions.connectAgent} /></Suspense>}
      {autoEditOpened && <Suspense fallback={null}><AutoEditDialog onClose={() => setAutoEditOpened(false)} onStart={(policy) => {
        setAutoEditOpened(false);
        const target = autoEditTarget.current;
        if (!target || !acceptProjectTask(target.task, setStatus, "粗剪设置")) return;
        if (target.clipId !== selectedClipId) return setStatus("选择的片段已改变，请重新打开粗剪设置。");
        void automatic.semantic.run(policy);
      }} /></Suspense>}
    </main>
  );
}
