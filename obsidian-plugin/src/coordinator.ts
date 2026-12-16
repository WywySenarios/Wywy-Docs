import {
  buildFormatArgs,
  isSaveRequestExpired,
  isTrackedDocPath,
  shouldFormatAfterSave,
} from "./policy.js";

export interface FormatResult {
  code: number;
  stderr: string;
}

export type FormatRunner = (
  cliPath: string,
  args: string[],
  cwd: string,
) => Promise<FormatResult>;

export type Notify = (message: string) => void;

export interface FormatCoordinatorOptions {
  basePath: string;
  cliPath: string;
  run: FormatRunner;
  notify: Notify;
  now?: () => number;
}

export class FormatCoordinator {
  private readonly basePath: string;
  private readonly cliPath: string;
  private readonly run: FormatRunner;
  private readonly notify: Notify;
  private readonly now: () => number;
  private readonly saveRequested = new Map<string, number>();
  private readonly formattingPaths = new Set<string>();

  constructor(options: FormatCoordinatorOptions) {
    this.basePath = options.basePath;
    this.cliPath = options.cliPath;
    this.run = options.run;
    this.notify = options.notify;
    this.now = options.now ?? Date.now;
  }

  markSaveRequested(path: string): void {
    if (!isTrackedDocPath(path)) return;
    this.saveRequested.set(path, this.now());
  }

  async handleModify(path: string): Promise<void> {
    const requestedAt = this.saveRequested.get(path);
    const nowMs = this.now();
    if (
      !shouldFormatAfterSave(path, requestedAt, nowMs, this.formattingPaths)
    ) {
      if (isSaveRequestExpired(requestedAt, nowMs)) {
        this.saveRequested.delete(path);
      }
      return;
    }
    this.saveRequested.delete(path);
    await this.executeFormat(path);
  }

  async formatNow(path: string): Promise<void> {
    if (!isTrackedDocPath(path)) return;
    if (this.formattingPaths.has(path)) return;
    this.saveRequested.delete(path);
    await this.executeFormat(path);
  }

  private async executeFormat(path: string): Promise<void> {
    this.formattingPaths.add(path);
    try {
      const result = await this.run(
        this.cliPath,
        buildFormatArgs(this.basePath, path),
        this.basePath,
      );
      if (result.code !== 0) {
        this.notifyFailure(result.stderr);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.notifyFailure(message);
    } finally {
      this.formattingPaths.delete(path);
    }
    if (this.saveRequested.has(path)) {
      await this.handleModify(path);
    }
  }

  private notifyFailure(message: string): void {
    this.notify(`Wywy-Docs format failed: ${message.trim()}`);
  }
}
