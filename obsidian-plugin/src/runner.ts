import { spawn } from "node:child_process";

import type { FormatResult } from "./coordinator.js";

export const FORMAT_TIMEOUT_MS = 45_000;

export function spawnRunner(
  cliPath: string,
  args: string[],
  cwd: string,
  timeoutMs: number = FORMAT_TIMEOUT_MS,
): Promise<FormatResult> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let stderr = "";

    const finish = (result: FormatResult): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(cliPath, args, {
      cwd,
      shell: false,
      stdio: ["ignore", "ignore", "pipe"],
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    timer = setTimeout(() => {
      child.kill();
      finish({ code: 1, stderr: "timed out" });
    }, timeoutMs);

    child.on("error", (error) => {
      finish({ code: 1, stderr: error.message });
    });

    child.on("close", (code) => {
      finish({ code: code ?? 1, stderr });
    });
  });
}
