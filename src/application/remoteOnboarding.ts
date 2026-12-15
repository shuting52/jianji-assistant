import {
  MOBILE_REMOTE_SETUP_PHASE,
  type MobileRemoteNetworkSummary,
} from "../desktop/mediaTypes";

export const EDITKIN_REMOTE_AGENT_TASK = [
  "请用 Editkin remote-only MCP 只完成 Remote 研究阶段：研究并创建一份可检查 proposal v2，不要设置或启动连接。",
  "先调用 get_remote_setup_status，再调用 list_remote_provider_connectors；若尚无有效方案，只能从 closed registry 选择 connector，依我的地区、既有账户、延迟、价格与免费额度检查适用性。清单标为 disabled／unsupported 的 connector 仍只能研究，不能核准或运行。",
  "只可调用 prepare_remote_setup 创建 proposal。方案必须明列 connectorId、供应商与产品、地区、预计 transport、价格金额／币别／计费单位、免费额度、配额、所需权限、预计异动、取消或删除后果、来源网址、不确定性与不支持的前置条件；connector identity、plan digest 与来源查核时间由 Editkin 在写入时可信地补上。",
  "创建 proposal 后立刻停下来，等我回 Editkin 检查；研究完成不代表已核准、已登录、已部署或已连接。不得调用 configure_remote_access 或 verify_remote_access，也不得登录供应商、运行供应商 CLI、部署 tunnel、创建外部资源、产生费用或修改正式设置。",
  "API key、token、cookie、密码或其他登录数据不得要求我提供、不得传给 Editkin MCP、不得写入 Editkin、proposal 或 log。AI 研究会使用我已登录的 Codex／Claude 账户，可能消耗我的方案额度或 API 费用；Tunnel 费用责任也只能标示为 end-user。无法查证价格或配额时必须列为不确定，不可猜测。",
].join(" ");

export function remoteProposalNeedsAttention(summary?: MobileRemoteNetworkSummary): boolean {
  return summary?.schema === "editkin.remote-network-summary/v2"
    && (summary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.EXACT_PROVIDER_PROPOSAL
      || summary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.EXPIRED
      || summary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.RENEWAL_RECONCILIATION_REQUIRED
      || summary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.LEGACY_PENDING_BLOCKED
      || summary.setupPhase === MOBILE_REMOTE_SETUP_PHASE.STATE_RECONCILIATION_REQUIRED
      || Boolean(summary.proposal));
}

export type AgentConnectionHealth = "connected" | "configured" | "outdated" | "missing" | "failed";

export interface AgentConnectionSummary {
  target: "codex" | "claude";
  available: boolean;
  configured: boolean;
  exactConfiguration: boolean;
  runtimeVerified?: boolean;
  sessionConnected?: boolean;
  loginReady?: boolean;
  launchReady?: boolean;
  directLaunchReady?: boolean;
  launcherPath?: string;
  launcherIdentityPinned?: boolean;
  hostConfigurationInspected?: boolean;
  launcherReason?: string;
  health: AgentConnectionHealth;
}

export interface AgentConnectionsResult {
  codex: AgentConnectionSummary;
  claude: AgentConnectionSummary;
  preferredTarget?: "codex" | "claude";
  checkedAt: number;
}

export function remoteAgentReady(connection: AgentConnectionSummary): boolean {
  return connection.exactConfiguration && connection.runtimeVerified === true && connection.health === "connected";
}

export function preferredRemoteAgent(connections?: AgentConnectionsResult): AgentConnectionSummary | undefined {
  if (!connections) return undefined;
  const preferred = connections.preferredTarget ? connections[connections.preferredTarget] : undefined;
  const launchReady = (connection: AgentConnectionSummary) => connection.directLaunchReady === true;
  if (preferred && launchReady(preferred)) return preferred;
  const launchable = [connections.codex, connections.claude].find(launchReady);
  if (launchable) return launchable;
  if (preferred && remoteAgentReady(preferred)) return preferred;
  const runtimeVerified = [connections.codex, connections.claude].find(remoteAgentReady);
  if (runtimeVerified) return runtimeVerified;
  const configured = (connection: AgentConnectionSummary) => connection.exactConfiguration
    && connection.configured && (connection.health === "configured" || connection.health === "connected");
  if (preferred && configured(preferred)) return preferred;
  return [connections.codex, connections.claude].find(configured);
}
