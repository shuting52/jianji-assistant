import { useEffect } from "react";
import { startAutomaticUpdateChecks } from "../application/automaticUpdates";
import type { UpdateCheckResult } from "./types";

export function useAutomaticUpdates(
  check: ((options?: { download?: boolean }) => Promise<UpdateCheckResult>) | undefined,
  notify: (message: string) => void,
): void {
  useEffect(() => {
    if (!check) return;
    return startAutomaticUpdateChecks({
      check: () => check({ download: false }),
      onResult: (result) => {
        document.documentElement.dataset.updateCheck = result.status;
        if (result.status === "ready") notify(`${result.message} 按「更新」即可安装。`);
        if (result.status === "available") notify(`${result.message} 按「更新」后才会下载，不影响当前剪辑。`);
      },
      onError: () => { document.documentElement.dataset.updateCheck = "error"; },
    });
  }, [check, notify]);
}
