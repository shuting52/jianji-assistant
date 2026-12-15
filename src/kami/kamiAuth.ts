/**
 * 卡密登录系统对接（剪辑助手工具）
 *
 * 服务端：https://license.chengshuting.eu.cc（与卡密后台 kami-admin-build 同一服务端）
 * 接口约定（已实测）：
 *   POST /activate  { key, machine, app, app_name, version }  首次激活并绑定机器码
 *   POST /check     { key, machine, app, app_name, version }  启动复查
 *   成功：{ ok: true, tier?, expires?, permanent?, remaining_seconds?, remaining_days?, activated? }
 *   失败：{ ok: false, error: "卡密无效" | "已过期" | ... }（HTTP 200，error 为简体提示）
 *
 * 机器码为本机持久化的随机 UUID；重装系统或清除应用数据后会变化，
 * 管理员可在卡密后台对该卡执行「强制解绑」后重新登录。
 */

export const KAMI_SERVER = "https://license.chengshuting.eu.cc";
export const APP_NAME = "剪辑助手工具";
export const APP_PACKAGE = "top.jianji.APP";
export const APP_VERSION = "0.15.0";

const MACHINE_KEY = "jianji.kami.machine";
const SESSION_KEY = "jianji.kami.session";

export interface KamiSession {
  key: string;
  machine: string;
  tier?: string;
  expires?: string;
  permanent?: boolean;
  remainingSeconds?: number;
  verifiedAt: string;
  offline?: boolean;
}

export type KamiResult =
  | { ok: true; session: KamiSession }
  | { ok: false; error: string; network?: boolean };

const TIER_LABEL: Record<string, string> = {
  hour: "1小时卡",
  day: "1天卡",
  month: "月卡",
  quarter: "季卡",
  year: "年卡",
  forever: "永久卡",
  custom: "自定义卡",
};

export function tierLabel(tier?: string): string {
  return (tier && TIER_LABEL[tier]) || "授权卡";
}

export function getMachineCode(): string {
  try {
    const existing = window.localStorage.getItem(MACHINE_KEY);
    if (existing) return existing;
    const code =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `machine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(MACHINE_KEY, code);
    return code;
  } catch {
    return "machine-unavailable";
  }
}

/** 机器码短显（登录页展示用，不暴露完整码） */
export function shortMachineCode(machine: string): string {
  const clean = machine.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return clean.length > 8 ? `${clean.slice(0, 4)}…${clean.slice(-4)}` : clean;
}

export function loadStoredSession(): KamiSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as KamiSession;
    return parsed && typeof parsed.key === "string" && parsed.key ? parsed : null;
  } catch {
    return null;
  }
}

export function storeSession(session: KamiSession | null): void {
  try {
    if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // 存储不可用时不阻断登录，本次会话仍有效
  }
}

function sessionExpiredLocally(session: KamiSession): boolean {
  if (session.permanent) return false;
  if (session.expires) {
    const at = Date.parse(session.expires);
    if (!Number.isNaN(at)) return at <= Date.now();
  }
  if (typeof session.remainingSeconds === "number" && session.verifiedAt) {
    const verifiedAt = Date.parse(session.verifiedAt);
    if (!Number.isNaN(verifiedAt)) {
      return verifiedAt + session.remainingSeconds * 1000 <= Date.now();
    }
  }
  return false;
}

async function kamiRequest(path: "/activate" | "/check", key: string): Promise<KamiResult> {
  const machine = getMachineCode();
  let response: Response;
  try {
    response = await fetch(`${KAMI_SERVER}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        key: key.trim(),
        machine,
        app: APP_PACKAGE,
        app_name: APP_NAME,
        version: APP_VERSION,
      }),
    });
  } catch {
    return { ok: false, error: "连接不上卡密服务器，请检查网络后重试。", network: true };
  }
  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return { ok: false, error: `卡密服务器返回异常（状态码 ${response.status}），请稍后重试。`, network: true };
  }
  if (data.ok !== true) {
    const error = typeof data.error === "string" && data.error ? data.error : "卡密验证失败，请确认后重试。";
    return { ok: false, error };
  }
  const session: KamiSession = {
    key: key.trim(),
    machine,
    tier: typeof data.tier === "string" ? data.tier : undefined,
    expires:
      typeof data.expires === "string"
        ? data.expires
        : typeof data.expire_at === "string"
          ? data.expire_at
          : typeof data.expiry === "string"
            ? data.expiry
            : undefined,
    permanent: data.permanent === true || data.tier === "forever",
    remainingSeconds:
      typeof data.remaining_seconds === "number"
        ? data.remaining_seconds
        : typeof data.remaining_days === "number"
          ? data.remaining_days * 86400
          : undefined,
    verifiedAt: new Date().toISOString(),
  };
  return { ok: true, session };
}

/** 输入卡密登录：首次激活并绑定本机 */
export function activateKami(key: string): Promise<KamiResult> {
  return kamiRequest("/activate", key);
}

/** 启动复查已保存的卡密；断网且本地未到期时允许离线进入 */
export async function verifyStoredKami(): Promise<KamiResult | null> {
  const stored = loadStoredSession();
  if (!stored) return null;
  const result = await kamiRequest("/check", stored.key);
  if (result.ok) {
    storeSession(result.session);
    return result;
  }
  if (result.network && !sessionExpiredLocally(stored)) {
    return { ok: true, session: { ...stored, offline: true } };
  }
  if (!result.network) storeSession(null);
  return result;
}

export function formatKamiExpiry(session: KamiSession): string {
  if (session.permanent) return "永久授权";
  if (session.expires) {
    const at = new Date(session.expires);
    if (!Number.isNaN(at.getTime())) {
      const text = at.toLocaleString("zh-CN", { hour12: false });
      return `到期时间 ${text}`;
    }
    return `到期时间 ${session.expires}`;
  }
  if (typeof session.remainingSeconds === "number") {
    const sec = session.remainingSeconds;
    if (sec <= 0) return "已过期";
    if (sec < 3600) return `剩余 ${Math.max(1, Math.floor(sec / 60))} 分钟`;
    if (sec < 86400) return `剩余 ${Math.floor(sec / 3600)} 小时 ${Math.floor((sec % 3600) / 60)} 分钟`;
    return `剩余 ${Math.floor(sec / 86400)} 天 ${Math.floor((sec % 86400) / 3600)} 小时`;
  }
  return "授权有效";
}
