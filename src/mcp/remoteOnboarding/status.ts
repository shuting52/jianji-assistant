import { LEGACY_PROVIDER_PROPOSAL_SCHEMA, PROPOSAL_TTL_MS, PROVIDER_PROPOSAL_SCHEMA } from "./constants";
import { type RemoteJsonReadHooks } from "./types";
import { readJson, remoteSetupPaths } from "./stateFiles";
import { activeRuntime, isRecord, parseCandidate, parseConfig, parseLegacyPending, validVerification } from "./receipts";
import { parseProviderProposal, proposalExpired } from "./proposal";
import { recoverPendingRenewal, renewalReconciliationStatus } from "./renewal";

function stateReconciliationStatus(present: Array<"config" | "candidate" | "pending">, reason: string) {
  return {
    schema: "editkin.remote-setup-status/v1",
    status: "STATE_RECONCILIATION_REQUIRED" as const,
    transport: "unknown" as const,
    configured: false,
    resumeAvailable: false,
    conflict: {
      present,
      reason,
      automaticMutationPerformed: false as const,
    },
    policy: { mode: "user-owned-byo" as const, autoDeploy: false as const, costResponsibility: "end-user" as const, providerRequired: false as const },
    nextAction: "侦测到互斥或 lineage 不一致的 Remote state receipts；未隐藏、未提升、未重播，请在 Editkin 进行人工 reconciliation" as const,
  };
}

export async function getRemoteSetupStatus(
  environment: NodeJS.ProcessEnv = process.env,
  readHooks: RemoteJsonReadHooks = {},
) {
  const paths = remoteSetupPaths(environment);
  const recovery = await recoverPendingRenewal(paths);
  if (recovery.kind === "blocked") return renewalReconciliationStatus(recovery);
  const [rawConfig, rawCandidate, rawPending] = await Promise.all([
    readJson(paths.config, readHooks),
    readJson(paths.candidate, readHooks),
    readJson(paths.pending, readHooks),
  ]);
  const hasConfig = rawConfig !== undefined;
  const hasCandidate = rawCandidate !== undefined;
  const hasPending = rawPending !== undefined;
  const present: Array<"config" | "candidate" | "pending"> = [];
  if (hasConfig) present.push("config");
  if (hasCandidate) present.push("candidate");
  if (hasPending) present.push("pending");
  if (hasPending && (hasConfig || hasCandidate)) {
    return stateReconciliationStatus(present, "pending proposal/confirmation 不可与 config 或 candidate 共存");
  }
  const config = hasConfig ? parseConfig(rawConfig) : undefined;
  if (hasCandidate) {
    const candidate = parseCandidate(rawCandidate);
    if ((config && candidate.expectedConfigurationId !== config.configurationId)
      || (!config && candidate.expectedConfigurationId !== null)) {
      return stateReconciliationStatus(present, "candidate expectedConfigurationId 与当前 config identity 不一致");
    }
    return {
      schema: "editkin.remote-setup-status/v1",
      status: "AWAITING_DESKTOP_APPROVAL" as const,
      transport: candidate.configuration.transport,
      configured: Boolean(config),
      pendingDesktopApproval: {
        candidateRevision: candidate.candidateRevision,
        originHost: new URL(candidate.configuration.origin).host,
        providerId: candidate.configuration.providerId,
        expiresAtMs: candidate.expiresAtMs,
      },
      ...(config ? {
        configuration: {
          originHost: new URL(config.origin).host,
          providerId: config.providerId,
          configurationId: config.configurationId,
          configuredAt: config.configuredAt,
        },
      } : {}),
      policy: { mode: "user-owned-byo", autoDeploy: false, costResponsibility: "end-user", providerRequired: false },
      nextAction: config
        ? "当前正式设置仍维持原状；请回 Editkin 核对候选 revision 后再决定是否提升" as const
        : "请用户回到 Editkin，亲自按下启动按钮完成一次性桌面核准" as const,
    };
  }
  if (!config && hasPending) {
    if (isRecord(rawPending) && rawPending.schema === LEGACY_PROVIDER_PROPOSAL_SCHEMA) {
      return {
        schema: "editkin.remote-setup-status/v1",
        status: "LEGACY_PROVIDER_PROPOSAL_BLOCKED" as const,
        transport: "https-tunnel" as const,
        configured: false,
        resumeAvailable: false,
        policy: { mode: "user-owned-byo" as const, autoDeploy: false as const, costResponsibility: "end-user" as const, providerRequired: false as const },
        nextAction: "侦测到 proposal v1；它没有 connector identity 与 plan digest，不能核准、续接或自动覆写，必须由桌面安全迁移或舍弃" as const,
      };
    }
    if (isRecord(rawPending) && rawPending.schema === PROVIDER_PROPOSAL_SCHEMA) {
      const proposal = parseProviderProposal(rawPending);
      if (proposalExpired(proposal)) {
        return {
          schema: "editkin.remote-setup-status/v1",
          status: "PROPOSAL_EXPIRED" as const,
          transport: proposal.transport,
          configured: false,
          proposal,
          resumeAvailable: false,
          renewal: { expectedExpiredProposalRevision: proposal.proposalRevision },
          policy: { mode: "user-owned-byo", autoDeploy: false, costResponsibility: "end-user", providerRequired: false },
          nextAction: "此提案已过期且从未核准或部署；重新研究后须带入 exact expired proposal revision 才能更新" as const,
        };
      }
      return {
        schema: "editkin.remote-setup-status/v1",
        status: "PROPOSAL_READY_NOT_APPROVED" as const,
        transport: proposal.transport,
        configured: false,
        proposal,
        resumeAvailable: true,
        policy: { mode: "user-owned-byo", autoDeploy: false, costResponsibility: "end-user", providerRequired: false },
        nextAction: "请回 Editkin 查看价格、配额、权限与预计变更；当前尚未核准、登录供应商或部署" as const,
      };
    }
    const pending = parseLegacyPending(rawPending, false);
    const expiresAtMs = Date.parse(pending.preparedAt) + PROPOSAL_TTL_MS;
    const expired = expiresAtMs <= Date.now();
    return {
      schema: "editkin.remote-setup-status/v1",
      status: expired ? "LEGACY_PENDING_EXPIRED" as const : "LEGACY_PENDING_INCOMPLETE" as const,
      transport: pending.transport,
      configured: false,
      pendingProviderConfirmation: {
        schema: pending.schema,
        confirmationId: pending.confirmationId,
        providerId: pending.providerId,
        preparedAt: pending.preparedAt,
        expiresAtMs,
        costResponsibility: pending.costResponsibility,
      },
      resumeAvailable: !expired,
      policy: { mode: "user-owned-byo", autoDeploy: false, costResponsibility: "end-user", providerRequired: false },
      nextAction: expired
        ? "旧版确认单已过期；它没有价格、配额、权限与 digest，不能伪装成新版提案或自动部署" as const
        : "这是旧版确认单，只记录供应商识别，没有足够数据可视为新版外部动作核准" as const,
    };
  }
  if (!config) {
    return {
      schema: "editkin.remote-setup-status/v1",
      status: "LAN_DEFAULT" as const,
      transport: "lan" as const,
      configured: false,
      policy: { mode: "user-owned-byo", autoDeploy: false, costResponsibility: "end-user", providerRequired: false },
      nextAction: "prepare_remote_setup" as const,
    };
  }
  const verification = await readJson(paths.verification, readHooks).catch(() => undefined);
  const runtime = activeRuntime(await readJson(paths.runtime, readHooks).catch(() => undefined), config);
  const routeVerified = runtime
    ? validVerification(verification, config.configurationId, runtime)
    : false;
  return {
    schema: "editkin.remote-setup-status/v1",
    status: routeVerified ? "CONFIGURED_ROUTE_VERIFIED" as const : "CONFIGURED_UNVERIFIED" as const,
    transport: config.transport,
    configured: true,
    configuration: { originHost: new URL(config.origin).host, providerId: config.providerId, configurationId: config.configurationId, configuredAt: config.configuredAt },
    verification: routeVerified ? verification : undefined,
    policy: { mode: "user-owned-byo", autoDeploy: false, costResponsibility: "end-user", providerRequired: false },
    nextAction: routeVerified
      ? "路由与两次独立 TLS 连接已量测；仍须在 Editkin 以真手机确认配对与断线重连" as const
      : "verify_remote_access" as const,
  };
}
