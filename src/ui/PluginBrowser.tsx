import { useEffect, useMemo, useState } from "react";
import type { PluginRegistrySummary } from "../desktop/types";
import type { EditkinWorkflowProfile } from "../plugins/skillPack";
import {
  browserWorkflowProfileStorage,
  loadWorkflowProfile,
  moveWorkflowSkillPriority,
  pluginAutomationAuthorizationStatus,
  pluginAutomationCapabilityIdentities,
  saveWorkflowProfile,
  setPluginAutomationEnabled,
  setWorkflowSkillEnabled,
  workflowSkillAuthorizationStatus,
  workflowSkillIdentities,
  type WorkflowProfileStorage,
} from "../plugins/workflowProfileStore";
import "./pluginBrowser.css";

interface PluginBrowserProps {
  registry?: PluginRegistrySummary;
  loading?: boolean;
  busyId?: string;
  hasSelectedClip: boolean;
  onApply?: (pluginId: string, capabilityId: string, parameters?: Record<string, unknown>) => void;
  onOpenFolder?: () => void;
  onRefresh?: () => void;
  workflowProfileStorage?: WorkflowProfileStorage;
  workflowProfile?: EditkinWorkflowProfile;
  onWorkflowProfileChange?: (profile: EditkinWorkflowProfile) => Promise<void> | void;
}

const KIND_LABEL: Record<string, string> = {
  effect: "特效",
  transition: "转场",
  generator: "生成",
  analysis: "分析",
  workflow_tool: "工具",
  importer: "导入",
  exporter: "输出",
  asset_pack: "素材包",
  knowledge_pack: "知识包",
  workflow_skill: "工作流 Skill",
};

export default function PluginBrowser({ registry, loading, busyId, hasSelectedClip, onApply, onOpenFolder, onRefresh, workflowProfileStorage, workflowProfile: hostWorkflowProfile, onWorkflowProfileChange }: PluginBrowserProps) {
  const [drafts, setDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const profileStorage = useMemo(() => workflowProfileStorage ?? browserWorkflowProfileStorage(), [workflowProfileStorage]);
  const initialProfile = useMemo(() => loadWorkflowProfile(profileStorage), [profileStorage]);
  const [localWorkflowProfile, setLocalWorkflowProfile] = useState(initialProfile.profile);
  const [profileNotice, setProfileNotice] = useState(initialProfile.recoveredFromInvalidState ? "旧设置不合法，已安全禁用所有 Workflow Skill。" : "");
  useEffect(() => { if (hostWorkflowProfile) setLocalWorkflowProfile(hostWorkflowProfile); }, [hostWorkflowProfile]);
  const workflowProfile = hostWorkflowProfile ?? localWorkflowProfile;
  const workflowSkills = workflowSkillIdentities(registry);
  const pluginAutomationIdentities = pluginAutomationCapabilityIdentities(registry);
  const commitWorkflowProfile = async (next: EditkinWorkflowProfile) => {
    if (onWorkflowProfileChange) {
      try {
        await onWorkflowProfileChange(next);
        setLocalWorkflowProfile(next);
        setProfileNotice(`已由 剪辑助手工具 原子保存 Workflow Profile r${next.revision}。`);
      } catch {
        setProfileNotice("Workflow Profile 原生保存失败；这次授权没有生效。");
      }
      return;
    }
    if (!profileStorage) {
      setLocalWorkflowProfile(next);
      setProfileNotice("这次设置只保留在当前窗口；原生 Profile 保存尚未连接。");
      return;
    }
    try {
      saveWorkflowProfile(profileStorage, next);
      setLocalWorkflowProfile(next);
      setProfileNotice(`已保存 Workflow Profile r${next.revision}。`);
    } catch {
      setProfileNotice("Workflow Profile 保存失败；这次授权没有生效。");
    }
  };
  const setDraft = (capabilityId: string, parameterId: string, value: unknown) => {
    setDrafts((current) => ({ ...current, [capabilityId]: { ...current[capabilityId], [parameterId]: value } }));
  };
  if (loading) return <div className="plugin-browser-state">正在读取已安装工具…</div>;
  if (!registry?.plugins.length) return (
    <div className="plugin-browser-state">
      <b>还没有安装插件</b>
      <span>把符合 editkin.plugin/v1 的工具放进你的插件文档夹，再重新扫描；不必修改安装包或重开 剪辑助手工具。</span>
      <div className="plugin-browser-actions">
        <button type="button" onClick={onOpenFolder}>打开插件文档夹</button>
        <button type="button" className="secondary" onClick={onRefresh}>重新扫描</button>
      </div>
    </div>
  );

  return (
    <div className="plugin-browser" data-testid="plugin-browser">
      <div className="plugin-browser-intro">
        <div><b>创作者工具</b><span>一般工具由你手动应用；Workflow Skill 只提供规划偏好，需明确授权后才会交给自动剪辑。</span></div>
        <div className="plugin-browser-actions">
          <button type="button" onClick={onOpenFolder}>插件文档夹</button>
          <button type="button" className="secondary" onClick={onRefresh}>重新扫描</button>
        </div>
      </div>
      {profileNotice && <div className="workflow-profile-notice" role="status">{profileNotice}</div>}
      {!hasSelectedClip && <div className="plugin-selection-tip">片段工具需先选择片段；标示「项目」的工具可直接应用，实际作用时间由工具参数决定</div>}
      {registry.plugins.map((plugin) => (
        <section className="plugin-group" key={plugin.id}>
          <header>
            <span><strong>{plugin.name}</strong><small>{plugin.publisher} · v{plugin.version}</small></span>
            <b>{plugin.capabilities.length}</b>
          </header>
          <div className="plugin-capability-list">
            {plugin.capabilities.map((capability) => {
              const id = `${plugin.id}/${capability.id}`;
              const planningOnly = capability.runtimeType === "skill_pack";
              const workflowSkill = workflowSkills.find((skill) => skill.skillId === id);
              const workflowStatus = workflowSkill ? workflowSkillAuthorizationStatus(workflowProfile, workflowSkill) : "unavailable";
              const workflowPriority = workflowProfile.priority.indexOf(id);
              const pluginAutomationIdentity = pluginAutomationIdentities.find((identity) => identity.pluginId === plugin.id && identity.capabilityId === capability.id);
              const pluginAutomationStatus = pluginAutomationIdentity ? pluginAutomationAuthorizationStatus(workflowProfile, pluginAutomationIdentity) : "unavailable";
              const applicationReady = capability.automationReady || (capability.kind === "effect" && capability.readiness === "RUNTIME_READY");
              const projectOnly = capability.runtimeType === "editgraph_commands"
                && capability.commandScopes.length > 0
                && capability.commandScopes.every((scope) => scope === "project");
              const disabled = planningOnly || !applicationReady || (!projectOnly && !hasSelectedClip) || Boolean(busyId);
              const draft = drafts[id] ?? {};
              return (
                <article className="plugin-capability" key={capability.id}>
                  <div className="plugin-capability-copy">
                    <span className="plugin-kind">{KIND_LABEL[capability.kind] ?? capability.kind}</span>
                    <strong>{capability.name}</strong>
                    <p>{capability.description}</p>
                    {planningOnly && <p className="workflow-skill-safety"><b>只读规划</b>：不能运行进程或直接修改项目；实际剪辑仍须通过同一份 v4 plan audit。</p>}
                    <div className="plugin-role-list">
                      {projectOnly && <small>项目</small>}
                      {capability.semanticRoles.slice(0, 3).map((role) => <small key={role}>{role}</small>)}
                    </div>
                  </div>
                  {planningOnly ? <div className="workflow-skill-controls">
                    <button
                      className="workflow-skill-toggle"
                      type="button"
                      disabled={!workflowSkill || workflowStatus === "unavailable"}
                      aria-pressed={workflowStatus === "enabled"}
                      title="只授权读取当前 manifest/pack hash 绑定的规划数据，不会直接运行 Skill"
                      onClick={() => workflowSkill && void commitWorkflowProfile(setWorkflowSkillEnabled(workflowProfile, workflowSkill, workflowStatus !== "enabled"))}
                    >
                      {workflowStatus === "enabled" ? "禁用自动剪辑" : workflowStatus === "needs_reauthorization" ? "重新授权新版" : workflowStatus === "disabled" ? "启用给自动剪辑" : "验证未通过"}
                    </button>
                    {workflowStatus === "enabled" && <div className="workflow-skill-priority" aria-label={`${capability.name} 的固定优先级`}>
                      <span>优先 {workflowPriority + 1}</span>
                      <button type="button" aria-label={`提高 ${capability.name} 优先级`} disabled={workflowPriority <= 0} onClick={() => void commitWorkflowProfile(moveWorkflowSkillPriority(workflowProfile, id, -1))}>↑</button>
                      <button type="button" aria-label={`降低 ${capability.name} 优先级`} disabled={workflowPriority < 0 || workflowPriority >= workflowProfile.priority.length - 1} onClick={() => void commitWorkflowProfile(moveWorkflowSkillPriority(workflowProfile, id, 1))}>↓</button>
                    </div>}
                  </div> : <div className="plugin-application-controls">
                    <button
                      className="plugin-apply"
                      type="button"
                      disabled={disabled}
                      title={applicationReady ? capability.readinessDetail : `当前不能直接应用：${capability.readinessDetail}`}
                      onClick={() => onApply?.(plugin.id, capability.id, draft)}
                    >
                      {busyId === id ? "应用中…" : applicationReady ? "应用" : "仅手动"}
                    </button>
                    {pluginAutomationIdentity && <button
                      className="plugin-automation-toggle"
                      type="button"
                      aria-pressed={pluginAutomationStatus === "enabled"}
                      title="只授权这个 manifest hash 下的指定 capability；实际动作仍须放进同一份 v4 plan 并通过 audit"
                      onClick={() => void commitWorkflowProfile(setPluginAutomationEnabled(workflowProfile, pluginAutomationIdentity, pluginAutomationIdentities, pluginAutomationStatus !== "enabled"))}
                    >
                      {pluginAutomationStatus === "enabled" ? "禁用自动应用" : pluginAutomationStatus === "needs_reauthorization" ? "重新授权新版" : "允许自动应用"}
                    </button>}
                  </div>}
                  {(planningOnly || capability.parameters.length > 0 || capability.requires.length > 0 || capability.avoidWhen.length > 0) && (
                    <details className="plugin-settings">
                      <summary>设置与使用时机</summary>
                      {planningOnly && workflowSkill && <div className="workflow-skill-contract">
                        <p><b>授权：</b>仅 workflow.read</p>
                        <p><b>版本绑定：</b>manifest {workflowSkill.manifestSha256.slice(0, 8)}… / pack {workflowSkill.packSha256.slice(0, 8)}…</p>
                        <p><b>冲突规则：</b>依你上方设置的固定顺序决定；版本或 hash 改变时自动失效。</p>
                      </div>}
                      {capability.parameters.length > 0 && <div className="plugin-parameter-list">
                        {capability.parameters.map((parameter) => {
                          const value = draft[parameter.id] ?? parameter.default;
                          if (parameter.type === "number") return (
                            <label className="plugin-parameter" key={parameter.id} title={parameter.description}>
                              <span>{parameter.name}<output>{Number(value).toFixed(parameter.step && parameter.step < 1 ? 2 : 0)}</output></span>
                              <input
                                type={parameter.min === undefined || parameter.max === undefined ? "number" : "range"}
                                min={parameter.min}
                                max={parameter.max}
                                step={parameter.step ?? "any"}
                                value={Number(value)}
                                onChange={(event) => setDraft(id, parameter.id, Number(event.target.value))}
                              />
                            </label>
                          );
                          if (parameter.type === "boolean") return (
                            <label className="plugin-parameter plugin-parameter-toggle" key={parameter.id} title={parameter.description}>
                              <span>{parameter.name}</span>
                              <input type="checkbox" checked={Boolean(value)} onChange={(event) => setDraft(id, parameter.id, event.target.checked)} />
                            </label>
                          );
                          if (parameter.type === "enum") return (
                            <label className="plugin-parameter" key={parameter.id} title={parameter.description}>
                              <span>{parameter.name}</span>
                              <select value={String(value)} onChange={(event) => setDraft(id, parameter.id, event.target.value)}>
                                {parameter.options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                              </select>
                            </label>
                          );
                          return (
                            <label className="plugin-parameter" key={parameter.id} title={parameter.description}>
                              <span>{parameter.name}</span>
                              <input
                                type={parameter.type === "color" ? "color" : "text"}
                                maxLength={parameter.type === "string" ? parameter.maxLength : undefined}
                                value={String(value)}
                                onChange={(event) => setDraft(id, parameter.id, event.target.value)}
                              />
                            </label>
                          );
                        })}
                        {Object.keys(draft).length > 0 && <button className="plugin-reset" type="button" onClick={() => setDrafts((current) => ({ ...current, [id]: {} }))}>恢复默认</button>}
                      </div>}
                      {(capability.requires.length > 0 || capability.avoidWhen.length > 0) && <div className="plugin-usage-notes">
                        {capability.requires.length > 0 && <p><b>适合：</b>{capability.requires.join("、")}</p>}
                        {capability.avoidWhen.length > 0 && <p><b>避免：</b>{capability.avoidWhen.join("、")}</p>}
                      </div>}
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {registry.diagnostics.length > 0 && <details className="plugin-diagnostics"><summary>{registry.diagnostics.length} 个插件未加载</summary><p>为了安全已阻挡，请检查版本、权限或文档完整性。</p></details>}
    </div>
  );
}
