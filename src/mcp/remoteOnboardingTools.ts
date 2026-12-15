import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { listRemoteProviderConnectors } from "./remoteProviderConnectors";
import { errorResult } from "./toolRuntime";
import { prepareRemoteSetupInputSchema } from "./remoteOnboarding/proposal";
import { getRemoteSetupStatus } from "./remoteOnboarding/status";
import { configureRemoteAccess, prepareRemoteSetup } from "./remoteOnboarding/setup";
import { verifyRemoteAccess } from "./remoteOnboarding/verify";
import { configureOutputSchema, connectorListOutputSchema, prepareOutputSchema, statusOutputSchema, verifyOutputSchema } from "./remoteOnboarding/toolSchemas";

function structuredResult(payload: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

export function listRemoteProviderConnectorStatus() {
  return {
    schema: "editkin.remote-provider-connector-list/v1" as const,
    status: "RESEARCH_ONLY_NO_EXTERNAL_ACTION" as const,
    connectors: listRemoteProviderConnectors().map((connector) => ({
      connectorId: connector.connectorId,
      connectorRevision: connector.connectorRevision,
      manifestSha256: connector.manifestSha256,
      providerId: connector.providerId,
      providerDisplayName: connector.providerDisplayName,
      productName: connector.productName,
      transport: connector.transport,
      availability: connector.availability,
      approvalAvailable: connector.approvalAvailable,
      attested: connector.attested,
      executionOwner: connector.executionOwner,
      authMode: connector.authMode,
      stableHttpsName: connector.stableHttpsName,
      supportedPublicPorts: connector.supportedPublicPorts,
      limitations: connector.limitations,
      sourceUrls: connector.sourceUrls,
    })),
    externalMutationToolAvailable: false as const,
    nextAction: "AI 只能选择清单中的 connector 创建 proposal；当前没有已 attested 且 enabled 的 connector，因此不能核准、登录或部署" as const,
  };
}

export function registerRemoteOnboardingTools(
  server: McpServer,
  environment: NodeJS.ProcessEnv = process.env,
  options: { includeConfigure?: boolean; includeVerify?: boolean } = {},
): void {
  server.registerTool("get_remote_setup_status", {
    description: "读取 Editkin Remote 的 LAN／用户自备跨网络设置与最后一次真实验证 receipt；不读取或回传任何供应商密钥。",
    inputSchema: z.object({}).strict(),
    outputSchema: statusOutputSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async () => {
    try { return structuredResult(await getRemoteSetupStatus(environment)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("list_remote_provider_connectors", {
    description: "唯读列出 Editkin closed registry 内的 Remote connector 研究状态、限制与 manifest identity。不登录、不运行 provider CLI、不创建／删除资源，也不开放 external mutation。",
    inputSchema: z.object({}).strict(),
    outputSchema: connectorListOutputSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async () => {
    try { return structuredResult(listRemoteProviderConnectorStatus()); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("prepare_remote_setup", {
    description: "从 closed registry 选择 connector，验证并保存一份绑定 connector manifest 与 exact plan digest、有来源／价格／配额／权限／预计变更的非机密 Remote provider proposal v2。这一步不登录供应商、不部署、不付款、不写正式设置，也不宣称路由或手机连接已完成。",
    inputSchema: prepareRemoteSetupInputSchema,
    outputSchema: prepareOutputSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    try { return structuredResult(await prepareRemoteSetup(input, environment)); }
    catch (error) { return errorResult(error); }
  });

  if (options.includeConfigure !== false) {
    server.registerTool("configure_remote_access", {
      description: "只保留给旧版 confirmation receipt 的兼容迁移：创建无密钥公开 HTTPS origin 短效候选，仍须桌面核准。新版 provider proposal 没有 proposal-bound approval／deployment receipt 时会明确拒绝；不接受 token、API key、cookie、密码或自动部署。",
      inputSchema: z.object({
        confirmationId: z.string().uuid(),
        origin: z.string().url().max(2_048),
        userConfirmedDeployment: z.literal(true),
        userConfirmedProviderCosts: z.literal(true),
        userConfirmedProviderPermissions: z.literal(true),
      }).strict(),
      outputSchema: configureOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async (input) => {
      try { return structuredResult(await configureRemoteAccess(input, environment)); }
      catch (error) { return errorResult(error); }
    });
  }

  if (options.includeVerify !== false) {
    server.registerTool("verify_remote_access", {
      description: "对桌面已核准的非机密 HTTPS origin，以预解析且固定的公开 IP 创建两个全新 TLS socket，量测 route latency 与 jitter。真 Editkin challenge 也只会回 PARTIAL；没有手机配对与断线重连证据绝不宣称端到端完成。",
      inputSchema: z.object({}).strict(),
      outputSchema: verifyOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }, async () => {
      try { return structuredResult(await verifyRemoteAccess(environment)); }
      catch (error) { return errorResult(error); }
    });
  }
}
