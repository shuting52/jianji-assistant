import { useCallback, useEffect, useRef, useState } from "react";
import type { HaoDesktopApi, MobileRemoteNetworkSummary, MobileRemoteResult, MobileRemoteSnapshot, MobileRemoteStartOptions, MobileRemoteStatus } from "./types";
import { remoteProposalNeedsAttention } from "../application/remoteOnboarding";

interface MobileRemoteOptions {
  api?: HaoDesktopApi;
  snapshot: MobileRemoteSnapshot;
  onInstruction: (instruction: string) => void;
  onStatus: (message: string) => void;
}

export function useMobileRemote({ api, snapshot, onInstruction, onStatus }: MobileRemoteOptions) {
  const [remote, setRemote] = useState<MobileRemoteResult>();
  const [remoteStatus, setRemoteStatus] = useState<MobileRemoteStatus>();
  const [networkSummary, setNetworkSummary] = useState<MobileRemoteNetworkSummary>();
  const [showConnect, setShowConnect] = useState(false);
  const instructionRef = useRef(onInstruction);
  const statusRef = useRef(onStatus);
  instructionRef.current = onInstruction;
  statusRef.current = onStatus;

  const start = useCallback(async (options: MobileRemoteStartOptions = {}) => {
    if (!api?.startMobileRemote) return;
    if (remote?.active) {
      setShowConnect(true);
      return;
    }
    try {
      statusRef.current("正在创建一次性 QR 绑定码…");
      const result = await api.startMobileRemote(snapshot, options);
      setRemote(result);
      setRemoteStatus({ active: true, connectedCount: 0, devices: [] });
      setShowConnect(true);
      statusRef.current(result.transport === "lan"
        ? "手机遥控已用默认 LAN 启动；同 Wi-Fi 可直接配对，不会产生云端流量费。"
        : "手机遥控已用你自备的跨网络服务启动；供应商账号、用量与费用由你直接管理。");
    } catch (error) {
      statusRef.current(error instanceof Error ? `手机遥控启动失败：${error.message}` : "手机遥控启动失败");
    }
  }, [api, remote?.active, snapshot]);

  const open = useCallback(async () => {
    if (!api?.startMobileRemote) return;
    if (remote?.active) {
      if (api.getMobileRemoteNetworkSummary) {
        try { setNetworkSummary(await api.getMobileRemoteNetworkSummary()); }
        catch { /* live Remote remains usable; the modal will show quality as unverified */ }
      }
      setShowConnect(true);
      return;
    }
    if (!api.getMobileRemoteNetworkSummary) {
      await start();
      return;
    }
    try {
      const summary = await api.getMobileRemoteNetworkSummary();
      setNetworkSummary(summary);
      const proposalNeedsAttention = remoteProposalNeedsAttention(summary);
      if (summary.requiresExternalTrafficConsent || proposalNeedsAttention) {
        setShowConnect(true);
        statusRef.current(proposalNeedsAttention
          ? "Remote 方案尚未核准、部署或连接；请先检查价格、配额、权限与预计异动。"
          : "跨网络 Remote 尚未启动；请先确认你自己的供应商费用与数据传输范围。");
        return;
      }
      await start();
    } catch (error) {
      statusRef.current(error instanceof Error ? `Remote 设置检查失败：${error.message}` : "Remote 设置检查失败");
    }
  }, [api, remote?.active, start]);

  const stop = useCallback(async () => {
    try { await api?.stopMobileRemote?.(); }
    finally {
      setRemote(undefined);
      setRemoteStatus(undefined);
      setShowConnect(false);
      statusRef.current("手机遥控已停止；已绑定设备仍保留，下次启动会自动重连。");
    }
  }, [api]);

  const revoke = useCallback(async (deviceId: string) => {
    const result = await api?.revokeMobileDevice?.(deviceId);
    if (!result?.revoked) return;
    setRemoteStatus((current) => current ? {
      ...current,
      connectedCount: Math.max(0, current.connectedCount - (current.devices.find((device) => device.id === deviceId)?.connected ? 1 : 0)),
      trustedCount: Math.max(0, (current.trustedCount ?? current.devices.length) - 1),
      devices: current.devices.filter((device) => device.id !== deviceId),
    } : current);
    statusRef.current("已撤销这台手机；它必须重新扫描 QR 才能连接。");
  }, [api]);

  useEffect(() => {
    const getSummary = api?.getMobileRemoteNetworkSummary;
    if (!showConnect || remote?.active || !getSummary) return;
    let canceled = false;
    const refresh = async () => {
      try {
        const next = await getSummary();
        if (!canceled) setNetworkSummary(next);
      } catch { /* fail closed in start; keep the last non-secret summary while Agent works */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2_000);
    return () => { canceled = true; window.clearInterval(timer); };
  }, [api, remote?.active, showConnect]);

  useEffect(() => {
    if (!remote?.active || !api?.updateMobileSnapshot) return;
    void api.updateMobileSnapshot(snapshot).catch((error) => {
      statusRef.current(error instanceof Error ? `手机状态同步失败：${error.message}` : "手机状态同步失败");
    });
  }, [api, remote?.active, snapshot]);

  useEffect(() => {
    const pollCommands = api?.pollMobileCommands;
    if (!remote?.active || !pollCommands) return;
    let canceled = false;
    let busy = false;
    const poll = async () => {
      if (busy || canceled) return;
      busy = true;
      try {
        const commands = await pollCommands();
        if (!canceled) commands.forEach((command) => instructionRef.current(command.instruction));
      } catch (error) {
        if (!canceled) statusRef.current(error instanceof Error ? `手机指令接收失败：${error.message}` : "手机指令接收失败");
      } finally { busy = false; }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 400);
    return () => { canceled = true; window.clearInterval(timer); };
  }, [api, remote?.active]);

  useEffect(() => {
    const getStatus = api?.getMobileRemoteStatus;
    if (!remote?.active || !getStatus) return;
    let canceled = false;
    const refresh = async () => {
      try {
        const next = await getStatus();
        if (canceled) return;
        setRemoteStatus(next);
        if (next.url && next.transport) setRemote((current) => current ? { ...current, url: next.url!, transport: next.transport!, warning: next.warning } : current);
        if (!next.active) {
          setRemote(undefined);
          setShowConnect(false);
          statusRef.current("手机遥控服务已停止；请重启配对。");
        }
      } catch { /* a partial devices.json write is transient; the next heartbeat retries */ }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 750);
    return () => { canceled = true; window.clearInterval(timer); };
  }, [api, remote?.active]);

  return { remote, remoteStatus, networkSummary, showConnect, setShowConnect, open, start, stop, revoke };
}
