import { randomUUID } from "node:crypto";
import { access, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateProject, validateProject } from "../domain/editGraph";
import { projectSchema } from "../domain/schema";
import type { EditProject } from "../domain/types";
import { resolveAestheticSystem } from "./editkinAesthetic";
import { dehydrateAutoRotoFramePreviews } from "../domain/autoRotoPreviewProjection";
import { readBoundedFile } from "../shared/boundedFile";

export class ProjectRevisionConflictError extends Error {
  constructor(expected: number, actual: number) {
    super(`项目已被其他窗口或 Agent 更新（当前 revision ${actual}，你的版本 ${expected}）；请重新打开后再应用修改。`);
    this.name = "ProjectRevisionConflictError";
  }
}

export function parseProject(input: unknown): EditProject {
  const project = dehydrateAutoRotoFramePreviews(validateProject(projectSchema.parse(migrateProject(input))));
  project.aestheticSystem ??= resolveAestheticSystem(project.editorialProfile, project.width > project.height ? "longform" : "shorts");
  return validateProject(project);
}

function previousPath(path: string): string { return `${path}.previous`; }
function lockPath(path: string): string { return `${path}.lock`; }

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

export const PROJECT_MAX_BYTES = 64 * 1024 * 1024;

/** Reads a user-selected project file, refusing one larger than `maxBytes` before it is buffered. */
export async function readProjectText(path: string, maxBytes = PROJECT_MAX_BYTES): Promise<string> {
  return (await readBoundedFile(path, maxBytes, {
    // Preserve the existing user-selected project symlink behavior.
    followSymlinks: true,
    messages: {
      notRegular: `项目路径不是一般文档：${path}`,
      tooLarge: `项目档超过 ${Math.floor(maxBytes / 1024 / 1024)} MiB 上限，拒绝读取`,
      changed: "项目档在读取时变动，拒绝读取",
    },
  })).toString("utf8");
}

async function readCandidate(path: string): Promise<EditProject | undefined> {
  if (!await exists(path)) return undefined;
  return parseProject(JSON.parse(await readProjectText(path)));
}

export async function readProjectFile(path: string): Promise<EditProject> {
  try {
    const primary = await readCandidate(path);
    if (primary) return primary;
    const previous = await readCandidate(previousPath(path));
    if (previous) return previous;
    throw Object.assign(new Error(`找不到项目：${path}`), { code: "ENOENT" });
  } catch (primaryError) {
    try {
      const recovered = await readCandidate(previousPath(path));
      if (recovered) return recovered;
    } catch { /* report the primary corruption below */ }
    throw primaryError;
  }
}

export async function acquireProjectLock(path: string): Promise<() => Promise<void>> {
  await mkdir(dirname(path), { recursive: true });
  const target = lockPath(path);
  const retry = () => new Promise<void>(resolvePromise => setTimeout(resolvePromise, 20));
  // A permanent directory prevents old file-lock writers from acquiring this
  // path or removing it with their nonrecursive unlink. Never expire/delete it:
  // the actual ownership below is an OS lock, not the directory's existence.
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await mkdir(target);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let entry;
      try { entry = await lstat(target); }
      catch (inspectionError) {
        if ((inspectionError as NodeJS.ErrnoException).code === "ENOENT") { await retry(); continue; }
        throw inspectionError;
      }
      if (entry.isSymbolicLink()) throw new Error("项目保存锁不可使用链接路径，请另存新档。");
      if (entry.isDirectory()) break;
      // Unknown/live legacy locks are never stolen. New-protocol crashes leave
      // a reusable directory, not a PID marker that requires this migration.
      if (attempt === 49) throw new Error("项目留有旧版保存锁，暂不覆写。请等其他窗口或 Agent 完成；若先前进程已异常关闭，请用「另存新档」保留修改。");
      await retry();
    }
  }
  const databasePath = join(target, "lease.sqlite");
  try {
    const entry = await lstat(databasePath);
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error("项目保存锁文档无效，请另存新档。");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  // node:sqlite is already in the bundled Node runtime. No helper process owns
  // the lease on our behalf: the process doing the writes owns the OS handle.
  // No project data or user SQL is stored here; extensions remain disabled.
  const database = new DatabaseSync(databasePath, { allowExtension: false });
  try {
    database.exec("PRAGMA busy_timeout = 0");
    for (let attempt = 0; attempt < 50; attempt += 1) {
      try {
        database.exec("BEGIN IMMEDIATE");
        let released = false;
        return async () => {
          if (released) return;
          released = true;
          try { database.exec("ROLLBACK"); }
          finally { database.close(); }
        };
      } catch (error) {
        const sqliteCode = Number((error as { errcode?: number }).errcode) & 0xff;
        if (sqliteCode !== 5 && sqliteCode !== 6) throw error; // SQLITE_BUSY / SQLITE_LOCKED only.
        if (attempt === 49) throw new Error("项目正在由另一个 Editkin 窗口或 Agent 保存，请稍后再试。");
        // SQLite's blocking busy timeout would stall the service event loop.
        await retry();
      }
    }
    throw new Error("无法取得项目保存锁");
  } catch (error) {
    database.close();
    throw error;
  }
}

async function writeSynced(path: string, text: string): Promise<void> {
  const handle = await open(path, "wx");
  try { await handle.writeFile(text, "utf8"); await handle.sync(); }
  finally { await handle.close(); }
}

export async function writeProjectFileAtomic(
  path: string,
  project: EditProject,
  expectedRevision: number | null = project.revision,
  options: { createOnly?: boolean } = {},
): Promise<EditProject> {
  const valid = parseProject(project);
  const release = await acquireProjectLock(path);
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  const backup = previousPath(path);
  let movedCurrent = false;
  try {
    if (options.createOnly && (await exists(path) || await exists(backup))) throw new Error("项目已存在；拒绝覆盖既有或可复原的剪辑");
    let current: EditProject | undefined;
    try { current = await readProjectFile(path); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") current = undefined;
      else if (!await exists(backup)) throw error;
    }
    const actualRevision = current?.revision ?? 0;
    if (expectedRevision !== null && actualRevision !== expectedRevision) {
      throw new ProjectRevisionConflictError(expectedRevision, actualRevision);
    }
    const saved: EditProject = {
      ...valid,
      revision: expectedRevision === null ? Math.max(actualRevision, valid.revision) + 1 : actualRevision + 1,
      updatedAt: new Date().toISOString(),
    };
    await writeSynced(temporary, `${JSON.stringify(saved, null, 2)}\n`);
    if (await exists(path)) {
      let primaryValid = false;
      try { primaryValid = Boolean(await readCandidate(path)); } catch { /* preserve corrupt bytes separately */ }
      if (primaryValid) {
        await rm(backup, { force: true });
        await rename(path, backup);
        movedCurrent = true;
      } else {
        await rename(path, `${path}.corrupt-${Date.now()}`);
      }
    }
    await rename(temporary, path);
    return saved;
  } catch (error) {
    if (movedCurrent && !await exists(path) && await exists(backup)) await rename(backup, path);
    throw error;
  } finally {
    try { await rm(temporary, { force: true }); }
    finally { await release(); }
  }
}
