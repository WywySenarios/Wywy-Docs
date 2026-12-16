import type { FormatCoordinator } from "./coordinator.js";
import { isSaveShortcut } from "./policy.js";
import type { KeydownLike } from "./policy.js";

export function handleKeydown(
  evt: KeydownLike,
  activePath: string | null,
  coordinator: FormatCoordinator,
): void {
  if (!isSaveShortcut(evt)) return;
  if (activePath === null) return;
  coordinator.markSaveRequested(activePath);
}

export function handleModify(
  path: string,
  coordinator: FormatCoordinator,
): void {
  void coordinator.handleModify(path);
}
