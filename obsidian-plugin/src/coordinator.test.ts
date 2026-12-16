import assert from "node:assert/strict";
import { test } from "node:test";

import { FormatCoordinator } from "./coordinator.js";
import type { FormatResult, FormatRunner, Notify } from "./coordinator.js";

interface RunnerCall {
  cliPath: string;
  args: string[];
  cwd: string;
}

const EX_BASE_PATH = "/ex/vault";
const EX_CLI_PATH = "/ex/bin/wywy-docs-format";
const EX_TRACKED_NOTE = "docs/ex-note.mdx";
const EX_INTERNAL_NOTE = "internal/ex-note.mdx";
const EX_UNTRACKED_NOTE = "other/ex-note.mdx";
const EX_ARGS = ["--root", EX_BASE_PATH, EX_TRACKED_NOTE];
const EX_NOW_MS = 1_000;
const EX_EXPIRED_NOW_MS = 7_000;
const EX_SUCCESS: FormatResult = { code: 0, stderr: "" };

function makeRecordingRunner(result: FormatResult): {
  calls: RunnerCall[];
  run: FormatRunner;
} {
  const calls: RunnerCall[] = [];
  return {
    calls,
    run: async (cliPath, args, cwd) => {
      calls.push({ cliPath, args, cwd });
      return result;
    },
  };
}

function makeDeferredRunner(): {
  calls: RunnerCall[];
  run: FormatRunner;
  resolve: (result: FormatResult) => void;
} {
  const calls: RunnerCall[] = [];
  let resolveRun: (result: FormatResult) => void = () => {};
  const pending = new Promise<FormatResult>((resolve) => {
    resolveRun = resolve;
  });
  return {
    calls,
    run: async (cliPath, args, cwd) => {
      calls.push({ cliPath, args, cwd });
      return pending;
    },
    resolve: (result) => resolveRun(result),
  };
}

function makeNotices(): { notices: string[]; notify: Notify } {
  const notices: string[] = [];
  return {
    notices,
    notify: (message) => notices.push(message),
  };
}

test("test_coordinator_runs_requested_save_once_with_exact_args", async () => {
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { notices, notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run: runner.run,
    notify,
    now: () => EX_NOW_MS,
  });

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  await coordinator.handleModify(EX_TRACKED_NOTE);

  assert.deepStrictEqual(runner.calls, [
    { cliPath: EX_CLI_PATH, args: EX_ARGS, cwd: EX_BASE_PATH },
  ]);
  assert.deepStrictEqual(notices, []);

  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 1);
});

test("test_coordinator_ignores_untracked_unrequested_and_expired_saves", async () => {
  let nowMs = EX_NOW_MS;
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run: runner.run,
    notify,
    now: () => nowMs,
  });

  coordinator.markSaveRequested(EX_UNTRACKED_NOTE);
  await coordinator.handleModify(EX_UNTRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 0);

  coordinator.markSaveRequested(EX_INTERNAL_NOTE);
  await coordinator.handleModify(EX_INTERNAL_NOTE);
  assert.strictEqual(runner.calls.length, 1);

  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 1);

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  nowMs = EX_EXPIRED_NOW_MS;
  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 1);

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 2);
});

test("test_coordinator_reruns_when_save_arrives_during_in_flight_format", async () => {
  const runner = makeDeferredRunner();
  const { notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run: runner.run,
    notify,
    now: () => EX_NOW_MS,
  });

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  const first = coordinator.handleModify(EX_TRACKED_NOTE);
  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  const second = coordinator.handleModify(EX_TRACKED_NOTE);
  await second;

  assert.strictEqual(runner.calls.length, 1);

  runner.resolve(EX_SUCCESS);
  await first;

  assert.deepStrictEqual(runner.calls, [
    { cliPath: EX_CLI_PATH, args: EX_ARGS, cwd: EX_BASE_PATH },
    { cliPath: EX_CLI_PATH, args: EX_ARGS, cwd: EX_BASE_PATH },
  ]);
});

test("test_coordinator_notifies_on_nonzero_exit_and_clears_in_flight_path", async () => {
  const runner = makeRecordingRunner({ code: 1, stderr: "ex-failure\n" });
  const { notices, notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run: runner.run,
    notify,
    now: () => EX_NOW_MS,
  });

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.deepStrictEqual(notices, ["Wywy-Docs format failed: ex-failure"]);

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 2);
});

test("test_coordinator_notifies_on_runner_rejection_and_clears_in_flight_path", async () => {
  const calls: RunnerCall[] = [];
  const run: FormatRunner = async (cliPath, args, cwd) => {
    calls.push({ cliPath, args, cwd });
    throw new Error("ex-spawn-failed");
  };
  const { notices, notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run,
    notify,
    now: () => EX_NOW_MS,
  });

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.deepStrictEqual(notices, ["Wywy-Docs format failed: ex-spawn-failed"]);

  coordinator.markSaveRequested(EX_TRACKED_NOTE);
  await coordinator.handleModify(EX_TRACKED_NOTE);
  assert.strictEqual(calls.length, 2);
});

test("test_coordinator_format_now_runs_tracked_path_without_save_request", async () => {
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { notices, notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run: runner.run,
    notify,
    now: () => EX_NOW_MS,
  });

  await coordinator.formatNow(EX_TRACKED_NOTE);

  assert.deepStrictEqual(runner.calls, [
    { cliPath: EX_CLI_PATH, args: EX_ARGS, cwd: EX_BASE_PATH },
  ]);
  assert.deepStrictEqual(notices, []);

  await coordinator.formatNow(EX_UNTRACKED_NOTE);
  assert.strictEqual(runner.calls.length, 1);
});

test("test_coordinator_format_now_ignores_in_flight_duplicate", async () => {
  const runner = makeDeferredRunner();
  const { notify } = makeNotices();
  const coordinator = new FormatCoordinator({
    basePath: EX_BASE_PATH,
    cliPath: EX_CLI_PATH,
    run: runner.run,
    notify,
    now: () => EX_NOW_MS,
  });

  const first = coordinator.formatNow(EX_TRACKED_NOTE);
  const second = coordinator.formatNow(EX_TRACKED_NOTE);
  await second;

  assert.strictEqual(runner.calls.length, 1);

  runner.resolve(EX_SUCCESS);
  await first;

  assert.strictEqual(runner.calls.length, 1);
});
