import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { spawnRunner } from "./runner.js";

const EX_TIMEOUT_MS = 50;
const EX_INJECTED_ARG = "ex-arg; echo ex-injected";

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), "ex-wywy-runner-"));
}

test("test_spawn_runner_passes_argument_array_without_shell", async () => {
  const tempDir = makeTempDir();
  try {
    const result = await spawnRunner(
      process.execPath,
      ["-e", "process.stderr.write(process.argv[1] || '')", EX_INJECTED_ARG],
      tempDir,
    );
    assert.deepStrictEqual(result, {
      code: 0,
      stderr: EX_INJECTED_ARG,
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("test_spawn_runner_maps_exit_code_and_stderr", async () => {
  const tempDir = makeTempDir();
  try {
    const result = await spawnRunner(
      process.execPath,
      ["-e", "process.stderr.write('ex-failure'); process.exit(2)"],
      tempDir,
    );
    assert.deepStrictEqual(result, {
      code: 2,
      stderr: "ex-failure",
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("test_spawn_runner_runs_in_requested_cwd", async () => {
  const tempDir = makeTempDir();
  try {
    const result = await spawnRunner(
      process.execPath,
      ["-e", "process.stderr.write(process.cwd())"],
      tempDir,
    );
    assert.deepStrictEqual(result, {
      code: 0,
      stderr: tempDir,
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("test_spawn_runner_maps_spawn_error_to_failure_result", async () => {
  const tempDir = makeTempDir();
  try {
    const result = await spawnRunner("/ex/missing-cli", [], tempDir);
    assert.strictEqual(result.code, 1);
    assert.strictEqual(result.stderr.includes("ENOENT"), true);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("test_spawn_runner_kills_child_and_reports_timeout", async () => {
  const tempDir = makeTempDir();
  try {
    const result = await spawnRunner(
      process.execPath,
      ["-e", "setTimeout(() => {}, 5000)"],
      tempDir,
      EX_TIMEOUT_MS,
    );
    assert.deepStrictEqual(result, {
      code: 1,
      stderr: "timed out",
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
