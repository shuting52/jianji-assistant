import { lookup } from "node:dns/promises";
import { RELAY_PROBE_ROOM, VERIFICATION_SCHEMA } from "./constants";
import { type FetchLike, type LookupLike, type RemoteRouteVerification } from "./types";
import { privateAddress } from "./network";
import { readJson, remoteSetupPaths, writeJsonAtomic } from "./stateFiles";
import { activeRuntime, parseConfig, sameRuntimeInstance } from "./receipts";
import { probePinnedHttps, probeWithFetch } from "./probe";

export async function verifyRemoteAccess(
  environment: NodeJS.ProcessEnv = process.env,
  fetchImpl?: FetchLike,
  lookupImpl: LookupLike = async (hostname) => lookup(hostname, { all: true, verbatim: true }),
) {
  const paths = remoteSetupPaths(environment);
  const config = parseConfig(await readJson(paths.config));
  const hostname = new URL(config.origin).hostname;
  const addresses = await lookupImpl(hostname);
  if (!addresses.length || addresses.some(({ address }) => privateAddress(address))) {
    throw new Error("Remote origin DNS 指向本地或私人网段；已拒绝 MCP 网络探测");
  }
  const runtime = config.transport === "https-tunnel"
    ? activeRuntime(await readJson(paths.runtime), config)
    : undefined;
  if (config.transport === "https-tunnel" && !runtime) return {
    schema: VERIFICATION_SCHEMA,
    status: "BLOCKED" as const,
    verified: false,
    reason: "找不到当前这次 Editkin Remote 的本地 challenge；请先在 Editkin 明确同意费用并重启 Remote",
  };
  const target = config.transport === "cloud-relay"
    ? `${config.origin}/r/${RELAY_PROBE_ROOM}`
    : `${config.origin}/api/health`;
  const pinnedAddress = [...addresses].map(({ address }) => address).sort()[0];
  const probe = (runtimeProbeId?: string) => fetchImpl
    ? probeWithFetch(target, fetchImpl, runtimeProbeId)
    : probePinnedHttps(target, pinnedAddress, runtimeProbeId);
  const first = await probe(runtime?.probeId);
  const second = first.ok ? await probe(runtime?.probeId) : { ok: false, latencyMs: 0 };
  if (!first.ok || !second.ok) return {
    schema: VERIFICATION_SCHEMA,
    status: "BLOCKED" as const,
    verified: false,
    observed: { firstConnectionSucceeded: first.ok, secondIndependentConnectionSucceeded: second.ok, latencyMs: [first.latencyMs, second.latencyMs] },
    reason: config.transport === "https-tunnel"
      ? "未观测到可公开访问的 Editkin Remote；请先在 Editkin 重启 Remote，确认 tunnel 指向固定连接端口后再试"
      : "未观测到兼容的 Editkin HTTPS/WSS relay 页面；不得把部署视为完成",
  };
  const sorted = [first.latencyMs, second.latencyMs].sort((left, right) => left - right);
  const observedLatency = {
    latencyMs: [first.latencyMs, second.latencyMs] as [number, number],
    latencyP50Ms: Math.round(((sorted[0] + sorted[1]) / 2) * 10) / 10,
    jitterMs: Math.round(Math.abs(first.latencyMs - second.latencyMs) * 10) / 10,
  };
  if (config.transport === "cloud-relay") return {
    schema: VERIFICATION_SCHEMA,
    status: "PARTIAL" as const,
    verified: false,
    providerEndpointVerified: true,
    ...observedLatency,
    reason: "只观测到兼容 relay 的公开 HTTPS landing；尚未证明桌机 WSS、手机配对或断线重连，不能标记 Remote 完成",
    nextAction: "在 Editkin 启动 Remote 并用真手机跨网络配对；最终状态仍以本地 UI 的在线设备为准" as const,
  };
  const currentConfig = parseConfig(await readJson(paths.config));
  const currentRuntime = activeRuntime(await readJson(paths.runtime), currentConfig);
  if (currentConfig.configurationId !== config.configurationId || !runtime || !currentRuntime
    || !sameRuntimeInstance(runtime, currentRuntime)) return {
    schema: VERIFICATION_SCHEMA,
    status: "BLOCKED" as const,
    verified: false,
    reason: "Editkin Remote runtime 在探测期间已更换或停止；已拒绝签发 stale verification receipt",
  };
  const verifiedAtMs = Math.max(Date.now(), runtime.startedAtMs + 1);
  const receipt: RemoteRouteVerification = {
    schema: VERIFICATION_SCHEMA,
    configurationId: config.configurationId,
    status: "PARTIAL",
    verified: false,
    verifiedAt: new Date(verifiedAtMs).toISOString(),
    verifiedAtMs,
    probeId: runtime.probeId,
    runtimeInstanceId: runtime.runtimeInstanceId,
    processId: runtime.processId,
    startedAtMs: runtime.startedAtMs,
    endpointKind: "editkin-tunnel",
    successfulTlsConnections: 2,
    ...observedLatency,
    routeEvidence: "two-pinned-independent-tls-connections-succeeded",
    reconnectVerified: false,
    requiresActiveMobileProof: true,
  };
  await writeJsonAtomic(paths.verification, receipt);
  return {
    ...receipt,
    reason: "已量测两次全新、DNS pinning 的 TLS 路由，但尚未观测真手机配对、断线与重连，所以不宣称端到端完成",
    nextAction: "请用真手机跨网络配对并在 Editkin 确认在线；手机重新连接证据尚未自动收集" as const,
  };
}
