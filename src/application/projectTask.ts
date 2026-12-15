import type { ProjectTask } from "./projectSession";

/** Never publish an old operation's status into a replacement editor session. */
export function acceptProjectTask(task: ProjectTask, onStatus: (message: string) => void, action: string): boolean {
  if (task.isCurrent()) return true;
  if (task.isSessionCurrent()) onStatus(`${action}期间项目已有新修改，未应用旧结果；请以当前版本重新运行。`);
  return false;
}
