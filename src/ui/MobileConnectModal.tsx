import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  EDITKIN_REMOTE_AGENT_TASK,
  preferredRemoteAgent,
  type AgentConnectionSummary,
  type AgentConnectionsResult,
} from "../application/remoteOnboarding";
import type { MobileRemoteNetworkSummary, MobileRemoteResult, MobileRemoteStartOptions, MobileRemoteStatus } from "../desktop/types";
import {
  remoteAgentLaunchBusy,
  type RemoteAgentLaunchState,
} from "../desktop/remoteAgentLaunchStore";
import {
  MOBILE_REMOTE_SETUP_PHASE,
  REMOTE_PROVIDER_ACTION_STATE,
  type RemoteProviderActionSummary,
  type RemoteProviderProposal,
} from "../desktop/mediaTypes";
import "./mobileConnect.css";

interface MobileConnectModalProps {
  remote?: MobileRemoteResult;
  status?: MobileRemoteStatus;
  networkSummary?: MobileRemoteNetworkSummary;
  agentLaunch: RemoteAgentLaunchState;
  onStartAgent: (target: "codex" | "claude") => Promise<unknown>;
  onCancelAgent: () => Promise<void>;
  onClose: () => void;
  onStart?: (options: MobileRemoteStartOptions) => void;
  onStop: () => void;
  onRevoke: (deviceId: string) => void;
  onOpenAgentConnect?: () => void;
  onProviderAction?: (intent: "login" | "resume" | "cancel" | "reconcile") => void;
}

const AGENT_LABEL = { codex: "Codex", claude: "Claude Code" } as const;
const BILLING_UNIT_LABEL: Record<Exclude<RemoteProviderProposal["pricing"]["billingUnit"], "unknown">, string> = {
  "per-month": "／月",
  "per-gigabyte": "／GB",
  "per-hour": "／小时",
  "one-time": "（一次性）",
};
const KNOWN_BILLING_UNITS = new Set<string>(Object.keys(BILLING_UNIT_LABEL));

type ProposalPresentationState = "none" | "legacy" | "ready" | "expired" | "invalid";

export function dismissRemoteAgentModal(
  agentLaunch: RemoteAgentLaunchState,
  onClose: () => void,
): boolean {
  if (remoteAgentLaunchBusy(agentLaunch)) return false;
  onClose();
  return true;
}

export function agentState(connection?: AgentConnectionSummary): string {
  if (!connection) return "检查中";
  if (connection.directLaunchReady) return "可产生 Remote 方案";
  if (connection.sessionConnected) return "工作阶段已连接";
  if (connection.runtimeVerified) return "MCP 探测通过";
  if (connection.health === "configured" && connection.exactConfiguration) return "已设置，待工作阶段确认";
  if (connection.health === "outdated") return "需更新";
  if (connection.health === "failed") return "检查失败";
  return connection.available ? "未设置" : "未安装";
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  }
}

function remoteProposalIsCoherent(proposal: RemoteProviderProposal): boolean {
  if (!proposal || typeof proposal !== "object"
      || !proposal.provider || !proposal.expectedEndpoint || !proposal.pricing
      || !Array.isArray(proposal.permissions) || proposal.permissions.length === 0
      || !Array.isArray(proposal.plannedMutations) || proposal.plannedMutations.length === 0
      || !Array.isArray(proposal.sources) || proposal.sources.length === 0
      || !Array.isArray(proposal.uncertainties)
      || !Array.isArray(proposal.unsupportedPrerequisites)) return false;
  const pricing = proposal.pricing;
  const pricingIsCoherent = pricing.kind === "unknown"
    ? pricing.amountMicros === null && pricing.currency === null && pricing.billingUnit === "unknown" && proposal.uncertainties.length > 0
    : Number.isSafeInteger(pricing.amountMicros) && pricing.amountMicros >= 0
      && /^[A-Z]{3}$/.test(pricing.currency) && KNOWN_BILLING_UNITS.has(pricing.billingUnit);
  const connectorApprovalAvailable = proposal.connector?.availability === "enabled"
    && proposal.connector.attested === true
    && proposal.connector.approvalEnabled === true;
  return proposal.schema === "editkin.remote-provider-proposal/v2"
    && proposal.phase === "EXACT_PROVIDER_PROPOSAL"
    && proposal.truthLabel === "PROPOSAL_READY_NOT_APPROVED"
    && proposal.costResponsibility === "end-user"
    && proposal.externalMutationPerformed === false
    && proposal.autoDeploy === false
    && typeof proposal.connector?.connectorId === "string"
    && typeof proposal.connector?.connectorRevision === "string"
    && /^[a-f0-9]{64}$/.test(proposal.connector?.manifestSha256 ?? "")
    && proposal.connector?.executionOwner === "native-typed-connector"
    && proposal.approvalAvailable === connectorApprovalAvailable
    && /^[a-f0-9]{64}$/.test(proposal.planDigest)
    && proposal.expectedEndpoint.publicOriginRequired === true
    && proposal.expectedEndpoint.transport === proposal.transport
    && proposal.transport === "https-tunnel"
    && proposal.sources.every((source) => Boolean(safeHttpsUrl(source.url))
      && Number.isSafeInteger(source.checkedAtMs) && source.checkedAtMs > 0)
    && Number.isSafeInteger(proposal.expiresAtMs)
    && proposal.expiresAtMs > 0
    && pricingIsCoherent;
}

export type ProviderActionIntent = "login" | "resume" | "cancel" | "reconcile";

export function providerActionPresentation(
  action?: RemoteProviderActionSummary,
  proposal?: RemoteProviderProposal,
): { valid: boolean; title: string; detail: string; intent?: ProviderActionIntent; label?: string } | undefined {
  if (!action) return undefined;
  const exactBinding = proposal?.approvalAvailable === true
    && proposal.proposalDigest === action.proposalDigest
    && proposal.planDigest === action.planDigest
    && proposal.connector.connectorId === action.connectorId
    && proposal.connector.connectorRevision === action.connectorRevision
    && proposal.connector.manifestSha256 === action.connectorManifestSha256
    && action.providerOwnedLogin === true
    && action.secretsAcceptedByEditkin === false
    && /^[a-f0-9]{32}$/.test(action.actionId);
  const mutationTruthMatchesState = action.state === REMOTE_PROVIDER_ACTION_STATE.PROVIDER_ACTION_RECONCILIATION_REQUIRED
    ? action.mutationTruth === "unknown"
    : action.state === REMOTE_PROVIDER_ACTION_STATE.AWAITING_DESKTOP_APPROVAL
      ? action.mutationTruth === "confirmed"
      : action.state === REMOTE_PROVIDER_ACTION_STATE.PROVIDER_ACTION_RUNNING
        ? action.mutationTruth === "none" || action.mutationTruth === "unknown"
        : action.mutationTruth === "none";
  if (!exactBinding || !mutationTruthMatchesState) return {
    valid: false,
    title: "供应商动作状态不一致",
    detail: "Proposal、connector 或 plan identity 不一致；剪辑助手工具 已停止，不会重播或创建外部资源。",
  };
  switch (action.state) {
    case REMOTE_PROVIDER_ACTION_STATE.APPROVED_NOT_STARTED:
      return { valid: true, title: "已核准，尚未运行", detail: "即将由 native connector 运行单一已核准 plan；AI 不会操作供应商。", intent: "resume", label: "开始已核准的设置" };
    case REMOTE_PROVIDER_ACTION_STATE.PROVIDER_AUTH_REQUIRED:
      return { valid: true, title: "需要在供应商完成登录", detail: "登录由供应商自己的浏览器流程处理；剪辑助手工具 不读取或保存密码、token、cookie。", intent: "login", label: "打开供应商登录" };
    case REMOTE_PROVIDER_ACTION_STATE.PROVIDER_ACTION_RUNNING:
      return action.cancelAvailable
        ? { valid: true, title: "供应商正在处理", detail: "只运行这次核准的单一 plan；停止后仍会先对账，绝不盲目重送。", intent: "cancel", label: "停止并安全对账" }
        : { valid: true, title: "供应商正在处理", detail: "当前不可安全取消；剪辑助手工具 会保留 action ID 并等待可验证结果。" };
    case REMOTE_PROVIDER_ACTION_STATE.PROVIDER_ACTION_RECONCILIATION_REQUIRED:
      return action.reconcileAvailable
        ? { valid: true, title: "结果不明，需要安全对账", detail: "不会重跑 create 或 delete；只读检查同一 action/resource 的真实状态。", intent: "reconcile", label: "只读对账供应商状态" }
        : { valid: true, title: "结果不明，已停止", detail: "当前没有可验证的只读对账路径；禁止盲目重试。" };
    case REMOTE_PROVIDER_ACTION_STATE.FAILED_NO_MUTATION:
      return action.resumeAvailable
        ? { valid: true, title: "设置未创建任何资源", detail: "已确认没有外部 mutation；可沿用同一 idempotency identity 再次开始。", intent: "resume", label: "重新开始已核准 plan" }
        : { valid: true, title: "设置未完成", detail: "已确认没有外部 mutation；当前不可重试。" };
    case REMOTE_PROVIDER_ACTION_STATE.CANCELED_NO_MUTATION:
      return action.resumeAvailable
        ? { valid: true, title: "已取消，没有创建资源", detail: "已确认外部状态干净；可稍后沿用同一核准 identity。", intent: "resume", label: "继续已核准 plan" }
        : { valid: true, title: "已取消，没有创建资源", detail: "外部状态已确认干净。" };
    case REMOTE_PROVIDER_ACTION_STATE.AWAITING_DESKTOP_APPROVAL:
      return { valid: true, title: "供应商步骤完成，等待桌面核准", detail: "这还不是已设置或已连接；请核对候选网址与 configuration identity 后再启动。" };
  }
}

export function proposalPresentationState(
  networkSummary?: MobileRemoteNetworkSummary,
  nowMs = Date.now(),
): ProposalPresentationState {
  if (!networkSummary) return "none";
  if (networkSummary.schema !== "editkin.remote-network-summary/v2") return "legacy";
  if (!networkSummary.proposal) return "none";
  if (!remoteProposalIsCoherent(networkSummary.proposal)
      || networkSummary.proposedTransport !== networkSummary.proposal.transport) return "invalid";
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.EXPIRED) {
    return networkSummary.truthLabel === "PROPOSAL_EXPIRED_NOT_APPROVED" ? "expired" : "invalid";
  }
  if (networkSummary.proposal.expiresAtMs <= nowMs) return "expired";
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.EXACT_PROVIDER_PROPOSAL
      && networkSummary.truthLabel === "PROPOSAL_READY_NOT_APPROVED") return "ready";
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.AWAITING_DESKTOP_APPROVAL
      || networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.CONFIGURED_UNVERIFIED
      || networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.ROUTE_PARTIAL_VERIFIED
      || networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.CONNECTED) return "none";
  return "invalid";
}

export function remoteProposalGenerationBlocked(networkSummary?: MobileRemoteNetworkSummary): boolean {
  if (!networkSummary || networkSummary.schema !== "editkin.remote-network-summary/v2") return false;
  const researchCanStart = networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.RESEARCH_READY
    && networkSummary.truthLabel === "READY_TO_RESEARCH";
  const expiredCanRenew = networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.EXPIRED
    && networkSummary.truthLabel === "PROPOSAL_EXPIRED_NOT_APPROVED";
  return !researchCanStart && !expiredCanRenew;
}

function blockedRemoteSetupCopy(networkSummary?: MobileRemoteNetworkSummary): { title: string; detail: string } | undefined {
  if (!networkSummary || networkSummary.schema !== "editkin.remote-network-summary/v2") return undefined;
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.RENEWAL_RECONCILIATION_REQUIRED
      && networkSummary.truthLabel === "RENEWAL_RECOVERY_REQUIRED_NO_AUTOMATIC_REPLAY") {
    return { title: "续约复原需要人工处理", detail: "旧方案不会自动重播；请先完成状态对账，再创建新的研究方案。" };
  }
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.LEGACY_PENDING_BLOCKED
      && networkSummary.truthLabel === "LEGACY_PENDING_REQUIRES_MIGRATION_OR_DISCARD") {
    return { title: "旧版确认单已封锁", detail: "它缺少价格、配额、权限与完整 identity，必须先迁移或安全舍弃。" };
  }
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.ENV_CONFIGURED_READ_ONLY
      && networkSummary.truthLabel === "ENV_CONFIGURED_OUTSIDE_EDITKIN") {
    return { title: "当前由环境变量管理", detail: "剪辑助手工具 只读显示这个外部设置，不会让 AI 覆写或把它当成桌面核准候选。" };
  }
  if (networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.STATE_RECONCILIATION_REQUIRED
      && networkSummary.truthLabel === "STATE_CONFLICT_REQUIRES_MANUAL_RECONCILIATION") {
    return { title: "Remote 状态需要人工对账", detail: "侦测到互相冲突或过期的状态来源；在完成安全清理前，不会研究、核准或启动。" };
  }
  return undefined;
}

export function remoteStartApproval(networkSummary?: MobileRemoteNetworkSummary): MobileRemoteStartOptions | undefined {
  if (!networkSummary || networkSummary.schema !== "editkin.remote-network-summary/v2") return undefined;
  const phaseTruthMatches = networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.AWAITING_DESKTOP_APPROVAL
    ? networkSummary.truthLabel === "DESKTOP_APPROVAL_REQUIRED_NOT_CONNECTED"
    : networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.CONFIGURED_UNVERIFIED
      ? networkSummary.truthLabel === "CONFIGURED_NOT_VERIFIED"
      : networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.ENV_CONFIGURED_READ_ONLY
        ? networkSummary.truthLabel === "ENV_CONFIGURED_OUTSIDE_EDITKIN"
      : networkSummary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.ROUTE_PARTIAL_VERIFIED
        ? networkSummary.truthLabel === "ROUTE_PARTIAL_NOT_REAL_PHONE_RECONNECT_VERIFIED"
        : false;
  if (!phaseTruthMatches || !networkSummary.requiresExternalTrafficConsent) return undefined;
  if (networkSummary.pendingDesktopApproval
      && (!networkSummary.candidateRevision || !networkSummary.configurationId)) return undefined;
  if (!networkSummary.pendingDesktopApproval && !networkSummary.configurationId) return undefined;
  if (!networkSummary.pendingDesktopApproval) return {
    externalTrafficConfirmed: true,
    expectedConfigurationId: networkSummary.configurationId,
  };
  return {
    externalTrafficConfirmed: true,
    expectedCandidateRevision: networkSummary.candidateRevision,
    expectedConfigurationId: networkSummary.configurationId,
  };
}

function formatCheckedAt(checkedAtMs: number): string {
  if (!Number.isFinite(checkedAtMs) || checkedAtMs <= 0) return "查核时间无效";
  const checkedAt = new Date(checkedAtMs);
  if (!Number.isFinite(checkedAt.getTime())) return "查核时间无效";
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(checkedAt);
}

function formatProposalPrice(proposal: RemoteProviderProposal): string {
  const pricing = proposal.pricing;
  if (pricing.kind === "unknown") return `价格尚未查证 · ${pricing.summary}`;
  const amount = pricing.amountMicros / 1_000_000;
  let formatted = `${pricing.currency} ${amount.toLocaleString("zh-CN")}`;
  try {
    formatted = new Intl.NumberFormat("zh-CN", { style: "currency", currency: pricing.currency }).format(amount);
  } catch {
    // Keep the explicit currency code when the runtime does not recognize it.
  }
  return `${pricing.kind === "estimate" ? "估算 " : "公开牌价 "}${formatted}${BILLING_UNIT_LABEL[pricing.billingUnit]} · ${pricing.summary}`;
}

function safeHttpsUrl(value: string): string | undefined {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:"
      && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function ProposalList({ items, emptyLabel = "未列出" }: { items: string[]; emptyLabel?: string }) {
  if (items.length === 0) return <p className="remote-proposal-empty">{emptyLabel}</p>;
  return <ul className="remote-proposal-list">{items.slice(0, 8).map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>;
}

function RemoteProposalCard({
  proposal,
  state,
  resumeAvailable,
}: {
  proposal: RemoteProviderProposal;
  state: "ready" | "expired";
  resumeAvailable: boolean;
}) {
  const sources = proposal.sources.map((source) => ({ ...source, safeUrl: safeHttpsUrl(source.url) }));
  return <section className={`remote-proposal-card ${state}`} aria-label="Remote 可检查方案">
    <header>
      <div>
        <span className="remote-proposal-kicker">REMOTE · 可检查研究方案</span>
        <h3>{proposal.provider.displayName} · {proposal.provider.productName}</h3>
      </div>
      <span className="remote-proposal-badge">{state === "expired" ? "已过期" : "待你检查"}</span>
    </header>
    <p className="remote-proposal-truth"><b>尚未登录 · 尚未部署 · 尚未连接</b><span>{state === "expired" ? "这份方案已失效，不能核准或启动；必须先重新研究。" : "这只是研究结果，不会自动创建资源或产生费用。"}</span></p>
    <dl className="remote-proposal-summary">
      <div className="wide"><dt>Native connector</dt><dd>{proposal.connector.connectorId} · {proposal.connector.availability === "enabled" ? "已启用" : proposal.connector.availability === "research-only-disabled" ? "研究中，尚未启用" : "暂时方案，不支持产品使用"}</dd></div>
      <div><dt>供应商地区</dt><dd>{proposal.provider.region}</dd></div>
      <div><dt>连接方式</dt><dd>{proposal.transport === "https-tunnel" ? "用户自备 HTTPS tunnel" : "用户自备 WSS relay"}</dd></div>
      <div className="wide"><dt>价格</dt><dd>{formatProposalPrice(proposal)}</dd></div>
      <div><dt>免费额度</dt><dd>{proposal.freeTier}</dd></div>
      <div><dt>配额</dt><dd>{proposal.quota}</dd></div>
      <div className="wide"><dt>费用责任</dt><dd>由你自己的供应商账户承担；剪辑助手工具 不代付。</dd></div>
      <div className="wide"><dt>方案有效至</dt><dd>{formatCheckedAt(proposal.expiresAtMs)}</dd></div>
    </dl>
    <details className="remote-proposal-details">
      <summary>检查权限、异动与来源</summary>
      <div className="remote-proposal-detail-grid">
        <section><h4>需要的权限</h4><ProposalList items={proposal.permissions} /></section>
        <section><h4>预计异动</h4><ProposalList items={proposal.plannedMutations} /></section>
        <section className="wide"><h4>预期公开端点</h4><p>{proposal.expectedEndpoint.description}（当前尚未创建）</p></section>
        <section className="wide"><h4>取消／删除后果</h4><p>{proposal.cancellationOrDeletionConsequences}</p></section>
        <section><h4>不确定性</h4><ProposalList items={proposal.uncertainties} emptyLabel="未列出不确定性" /></section>
        <section><h4>不支持的前置条件</h4><ProposalList items={proposal.unsupportedPrerequisites} emptyLabel="没有已知项目" /></section>
        <section className="wide"><h4>公开来源</h4><ul className="remote-proposal-sources">{sources.slice(0, 8).map((source, index) => <li key={`${index}-${source.label}`}><span>{source.label}</span>{source.safeUrl ? <a href={source.safeUrl} target="_blank" rel="noreferrer noopener">打开来源</a> : <em>非 HTTPS，未提供链接</em>}<small>方案记录时间：{formatCheckedAt(source.checkedAtMs)}</small></li>)}</ul></section>
      </div>
    </details>
    {!proposal.approvalAvailable && state === "ready" && <p className="remote-proposal-resume"><b>当前只能研究，不能核准</b> · 此 connector 尚未同时通过 enabled 与 native attestation；剪辑助手工具 不会显示登录或部署按钮。</p>}
    {resumeAvailable && state === "ready" && <small className="remote-proposal-resume">方案已安全保留，可稍后回来检查；不会自动部署。</small>}
  </section>;
}

export function MobileConnectModal({ remote, status, networkSummary, agentLaunch, onStartAgent, onCancelAgent, onClose, onStart, onStop, onRevoke, onOpenAgentConnect, onProviderAction }: MobileConnectModalProps) {
  const [qrCode, setQrCode] = useState<string>();
  const [copied, setCopied] = useState(remote?.copied ?? false);
  const [agentTaskCopied, setAgentTaskCopied] = useState(false);
  const [agentConnections, setAgentConnections] = useState<AgentConnectionsResult>();
  const [agentCheckFailed, setAgentCheckFailed] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<"codex" | "claude">();
  const [agentScopeConfirmed, setAgentScopeConfirmed] = useState(false);
  const agentLaunchBusy = remoteAgentLaunchBusy(agentLaunch);
  const agentLaunchResult = agentLaunch.result;
  const agentLaunchError = agentLaunch.error ?? agentLaunch.cancelError;
  const connected = Boolean(remote) && (status?.connectedCount ?? 0) > 0;
  const pairingConsumed = Boolean(remote) && Boolean(status?.pairingConsumed);
  const activeTransport = remote?.transport ?? networkSummary?.transport ?? "lan";
  const internet = activeTransport !== "lan";
  const transportLabel = activeTransport === "cloud-relay" ? "用户自备 WSS relay" : activeTransport === "https-tunnel" ? "用户自备 HTTPS tunnel" : "默认 LAN";
  const preferredAgent = useMemo(() => preferredRemoteAgent(agentConnections), [agentConnections]);
  const selectedConnection = selectedAgent ? agentConnections?.[selectedAgent] : undefined;
  const proposalState = proposalPresentationState(networkSummary);
  const proposal = networkSummary?.schema === "editkin.remote-network-summary/v2" ? networkSummary.proposal : undefined;
  const startApproval = remoteStartApproval(networkSummary);
  const proposalGenerationBlocked = remoteProposalGenerationBlocked(networkSummary);
  const blockedSetupCopy = blockedRemoteSetupCopy(networkSummary);
  const providerAction = networkSummary?.schema === "editkin.remote-network-summary/v2" ? networkSummary.providerAction : undefined;
  const providerActionCopy = providerActionPresentation(providerAction, proposal);
  const canRequestProposal = !remote && !startApproval
    && !proposalGenerationBlocked
    && (proposalState === "none" || proposalState === "legacy" || proposalState === "expired");
  const showAgentSetup = canRequestProposal || agentLaunchBusy || Boolean(agentLaunchError);

  useEffect(() => {
    if (!remote) {
      setQrCode(undefined);
      return;
    }
    let active = true;
    void QRCode.toDataURL(remote.url, {
      width: 360,
      margin: 1,
      color: { dark: "#08090d", light: "#ffffff" },
      errorCorrectionLevel: "M",
    }).then((value) => { if (active) setQrCode(value); });
    return () => { active = false; };
  }, [remote]);

  useEffect(() => {
    let active = true;
    const inspect = window.haoDesktop?.inspectAgentConnections;
    if (!inspect) {
      setAgentCheckFailed(true);
      return () => { active = false; };
    }
    void inspect().then((result) => {
      if (active) {
        setAgentConnections(result);
        setSelectedAgent((current) => current ?? preferredRemoteAgent(result)?.target);
      }
    }).catch(() => {
      if (active) setAgentCheckFailed(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissRemoteAgentModal(agentLaunch, onClose);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [agentLaunch, onClose]);

  const copy = async () => {
    if (!remote) return;
    setCopied(await copyText(remote.url));
  };

  const startAiSetup = async () => {
    setAgentTaskCopied(false);
    const target = selectedAgent ?? preferredAgent?.target;
    const connection = target ? agentConnections?.[target] : undefined;
    if (!target || !connection?.directLaunchReady) {
      onOpenAgentConnect?.();
      return;
    }
    if (!agentScopeConfirmed) return;
    const launch = onStartAgent(target);
    setAgentScopeConfirmed(false);
    await launch;
  };

  const cancelAiSetup = async () => {
    await onCancelAgent();
  };

  const chooseAgent = (target: "codex" | "claude") => {
    if (target === selectedAgent) return;
    setSelectedAgent(target);
    setAgentScopeConfirmed(false);
  };

  const copyManualFallback = async () => {
    setAgentTaskCopied(await copyText(EDITKIN_REMOTE_AGENT_TASK));
  };

  const quality = networkSummary?.quality;
  const hasMeasuredQuality = Number.isFinite(quality?.latencyP50Ms) && Number.isFinite(quality?.jitterMs);
  const qualityVerified = quality?.status === "verified" && hasMeasuredQuality && quality.reconnectVerified;
  const qualityText = qualityVerified
    ? `已实测 ${Math.round(quality!.latencyP50Ms!)} ms · jitter ${Math.round(quality!.jitterMs!)} ms · 重新连接通过`
    : quality?.status === "partial" && hasMeasuredQuality
      ? `路由实测 ${Math.round(quality.latencyP50Ms!)} ms · jitter ${Math.round(quality.jitterMs!)} ms · 真手机重连待验证`
    : internet ? "尚未完成外网健康与重新连接实测" : "LAN 不经外部供应商";
  const previewText = activeTransport === "cloud-relay"
    ? "Relay 模式只传控制与状态，不传视频预览。"
    : activeTransport === "https-tunnel"
      ? "Tunnel 设计上支持手机预览，仍待真手机外网实测；预览流量会计入你的供应商用量。"
      : "LAN 预览只在同一个局域网路传输。LAN 使用未加密的 HTTP：同一网络上的人可能截取配对链接与设备凭证，请只在你信任的网络配对。";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) dismissRemoteAgentModal(agentLaunch, onClose); }}>
      <section className="mobile-connect-modal" role="dialog" aria-modal="true" aria-labelledby="mobile-connect-title">
        <button type="button" className="modal-close" onClick={() => dismissRemoteAgentModal(agentLaunch, onClose)} disabled={agentLaunchBusy} aria-label={agentLaunchBusy ? "Remote AI 运行中，请先取消" : "关闭"}>×</button>
        <div className="mobile-connect-copy">
          <span className="mobile-connect-kicker">EDITKIN REMOTE</span>
          <h2 id="mobile-connect-title">{connected
            ? "手机已绑定 剪辑助手工具"
            : remote
              ? "扫描 QR，连上你的电脑"
              : proposalState === "ready"
                ? "检查 AI 准备的 Remote 方案"
                : proposalState === "expired"
                  ? "Remote 方案已过期"
                  : "启动前先确认连接方式"}</h2>
          <p>{remote
            ? connected
              ? internet ? "手机已通过你自己的跨网络服务连接；素材与 GPU 输出仍留在桌机。" : "手机已在同一个 Wi-Fi 连接；素材与 GPU 输出都留在桌机。"
              : internet ? "已使用跨网络设置，仍待真手机外网实测；供应商账号与连接由你管理。" : "当前使用免费 LAN；手机与电脑连到同一个 Wi-Fi 即可。"
            : "剪辑助手工具 不持有 AI 或供应商 API key。AI 只研究并创建绑定 connector 与 plan digest 的方案；所有未来供应商动作只能由 native typed connector 在你核准后运行，当前不会替你登录、部署或冒充已连接。"}</p>

          {proposal && (proposalState === "ready" || proposalState === "expired") && networkSummary?.schema === "editkin.remote-network-summary/v2" && <RemoteProposalCard proposal={proposal} state={proposalState} resumeAvailable={networkSummary.resumeAvailable} />}
          {proposalState === "invalid" && <div className="remote-proposal-invalid" role="alert"><b>方案数据不完整，已停止后续操作</b><span>剪辑助手工具 不会显示核准或启动按钮。请重新产生一份符合安全格式的方案。</span></div>}
          {blockedSetupCopy && <div className="mobile-external-consent" role="status"><strong>{blockedSetupCopy.title}</strong><p>{blockedSetupCopy.detail}</p></div>}
          {providerActionCopy && <section className={`mobile-external-consent ${providerActionCopy.valid ? "" : "invalid"}`} role={providerActionCopy.valid ? "status" : "alert"} aria-label="Remote provider 动作状态">
            <strong>{providerActionCopy.title}</strong>
            <p>{providerActionCopy.detail}</p>
            {providerActionCopy.intent && providerActionCopy.label && onProviderAction && <button type="button" onClick={() => onProviderAction(providerActionCopy.intent!)}>{providerActionCopy.label}</button>}
          </section>}

          {showAgentSetup && <section className="mobile-ai-setup" aria-label="AI 辅助跨网络方案研究">
            <div className="mobile-agent-picker" aria-label="选择 AI">
              {(["codex", "claude"] as const).map((target) => <button type="button" key={target} className={selectedAgent === target ? "selected" : ""} onClick={() => chooseAgent(target)} disabled={agentLaunchBusy} aria-pressed={selectedAgent === target}><strong>{AGENT_LABEL[target]}</strong><small>{agentCheckFailed ? "无法检查" : agentState(agentConnections?.[target])}</small></button>)}
            </div>
            <label className="mobile-agent-consent">
              <input type="checkbox" checked={agentScopeConfirmed} onChange={(event) => setAgentScopeConfirmed(event.currentTarget.checked)} disabled={agentLaunchBusy || !selectedAgent} />
              <span><b>允许 AI 研究 Remote 方案</b><small>AI 只可检查状态、读取 closed connector 清单并创建 proposal，不可登录或操作供应商。这次最长 5 分钟的研究会使用 Codex／Claude CLI 已登录的账户，可能消耗你的方案额度或 API 费用；剪辑助手工具 只检查并立即丢弃「是否已登录」状态，不要求、读取或保存 key、token、cookie、密码，也不代付费用。</small></span>
            </label>
            {selectedConnection?.launcherPath && <small className="mobile-agent-launcher-path" title={selectedConnection.launcherPath}>将启动已检查的 CLI：{selectedConnection.launcherPath}</small>}
            <button type="button" className="mobile-ai-primary" onClick={() => void startAiSetup()} data-testid="ai-remote-setup" disabled={agentLaunchBusy || (Boolean(selectedAgent && selectedConnection?.directLaunchReady) && !agentScopeConfirmed)}>
              <span aria-hidden="true">✦</span> {agentLaunchBusy ? "AI 正在产生可检查方案…" : "让 AI 产生可检查方案"}
            </button>
            {agentLaunchBusy && <button type="button" className="mobile-ai-cancel" onClick={() => void cancelAiSetup()} disabled={agentLaunch.phase === "cancel_requested"}>{agentLaunch.phase === "cancel_requested" ? "正在取消并确认清理…" : "取消并清理子行程"}</button>}
            {agentLaunchResult && <div className={`mobile-ai-result ${agentLaunchResult.status}`} role="status"><b>{agentLaunchResult.message}</b><small>Windows 内部候选 · 真手机跨网重连与 Mac 尚未验证，不会冒充完成。</small></div>}
            {(agentLaunchError || agentLaunchResult?.manualFallbackAvailable) && <button type="button" className="mobile-ai-fallback" onClick={() => void copyManualFallback()}>{agentTaskCopied ? "✓ 一般工作阶段任务已复制" : "复制一般工作阶段任务"}</button>}
            <small>{agentLaunchError
              ? `${agentLaunchError}；可${agentTaskCopied ? "将已复制任务贴到" : "复制任务到"}一般可见的 Codex／Claude 工作阶段。这不是隔离环境：只应使用 剪辑助手工具 remote-only MCP，任何其他工具调用都要逐次人工审核。`
              : agentTaskCopied
                ? `✓ 已复制 Remote 分阶段任务，可贴到一般可见的 ${selectedAgent ? AGENT_LABEL[selectedAgent] : "Codex／Claude"} 工作阶段；只应使用 剪辑助手工具 remote-only MCP，任何其他工具调用都要逐次人工审核。`
                : agentLaunchResult?.manualFallbackAvailable
                  ? "这会在一般可见的 Codex／Claude 工作阶段运行，不是隔离环境；只应使用 剪辑助手工具 remote-only MCP，任何其他工具调用都要逐次人工审核。"
                : selectedAgent && agentConnections?.[selectedAgent]?.directLaunchReady
                  ? `${AGENT_LABEL[selectedAgent]} 可由 剪辑助手工具 注入 remote-only MCP；CLI 只沿用自己的既有登录，任务走 stdin 且不交给 shell。`
                  : selectedAgent
                    ? agentConnections?.[selectedAgent]?.launcherReason ?? "尚未通过安全启动检查。"
                    : "选择 Codex 或 Claude Code；未验证登录与 剪辑助手工具 MCP 前不会启动。"}</small>
          </section>}

          <div className={`mobile-quality ${qualityVerified ? "verified" : "pending"}`}>
            <strong>{transportLabel}</strong><span>{qualityText}</span><small>{previewText}</small>
          </div>

          {startApproval && networkSummary && !remote && <div className="mobile-external-consent">
            <strong>{networkSummary.pendingDesktopApproval ? "AI 已准备好，等待你在桌面核准" : "外部流量尚未启动"}</strong>
            <p>这次会使用你的 {networkSummary.providerId} 账户{networkSummary.originHost ? `（${networkSummary.originHost}）` : ""}；用量与费用由你承担。剪辑助手工具 不代付、不保存供应商密钥。</p>
            <button type="button" onClick={() => onStart?.(startApproval)}>{networkSummary.pendingDesktopApproval ? "核对无误，写入设置并启动" : "我了解并启动已设置的跨网络 Remote"}</button>
          </div>}

          {remote && <>
            <ol>
              <li>{pairingConsumed ? "这个 QR 已被使用，不能再绑定其他手机；要添加设备，请先暂停 Remote，再重新打开以产生新的 QR" : "扫描右侧一次性 QR Code（只能绑定一台手机）"}</li>
              <li>{connected ? "Remote 重启或网络暂断后，网址可达时会自动重新连接" : "手机浏览器直接打开，不需安装或登录 剪辑助手工具 账号"}</li>
              <li>{connected ? "遗失手机时，可在下方单独撤销该设备" : "不用输入 IP、连接端口或配对码"}</li>
            </ol>
            {remote.warning && <div className="mobile-remote-warning">{remote.warning}</div>}
            {(status?.devices.length ?? 0) > 0 && <div className="mobile-device-list">{status?.devices.map((device) => <span key={device.id} className={device.connected ? "online" : "offline"}><i />{device.name}<button type="button" onClick={() => onRevoke(device.id)} aria-label={`撤销 ${device.name}`}>撤销</button></span>)}</div>}
            <button type="button" className="secondary-button" onClick={() => void copy()} disabled={pairingConsumed}>{copied ? "✓ 配对链接已备妥" : "复制配对链接"}</button>
            <button type="button" className="danger-link" onClick={onStop}>暂停 Remote（保留已绑定设备）</button>
          </>}
        </div>
        <div className={`mobile-connect-qr ${connected ? "connected" : ""} ${remote ? "" : "preflight"}`}>
          {remote ? qrCode ? <img src={qrCode} alt="剪辑助手工具 Remote 配对 QR Code" /> : <div className="qr-placeholder">产生安全配对码…</div> : <div className="remote-preflight-mark"><b>1</b><span>研究方案</span><b>2</b><span>确认费用</span><b>3</b><span>桌面核准</span><b>4</b><span>实测连接</span></div>}
          <span><i /> {remote ? connected ? `${status?.connectedCount} 台手机在线` : "等待手机扫描" : "尚未产生或发送配对凭证"}</span>
          <small>{remote ? connected ? `${status?.trustedCount ?? status?.devices.length ?? 0} 台已绑定 · 可随时撤销` : `${transportLabel} · ${internet ? "费用由你的供应商账户承担" : "零云端流量费"} · QR 10 分钟内限用一次${internet ? "" : " · LAN 未加密"}` : "部署与外部流量都必须先取得你的确认"}</small>
        </div>
      </section>
    </div>
  );
}
