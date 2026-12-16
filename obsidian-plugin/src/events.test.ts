import assert from "node:assert/strict";
import { test } from "node:test";

import { FormatCoordinator } from "./coordinator.js";
import type { FormatResult, FormatRunner, Notify } from "./coordinator.js";
import { handleKeydown, handleModify } from "./events.js";

interface RunnerCall {
  cliPath: string;
  args: string[];
  cwd: string;
}

const EX_BASE_PATH = "/ex/vault";
const EX_CLI_PATH = "/ex/bin/wywy-docs-format";
const EX_TRACKED_NOTE = "docs/ex-note.mdx";
const EX_UNTRACKED_NOTE = "other/ex-note.mdx";
const EX_ARGS = ["--root", EX_BASE_PATH, EX_TRACKED_NOTE];
const EX_NOW_MS = 1_000;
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

function makeCoordinator(runner: { calls: RunnerCall[]; run: FormatRunner }): {
  coordinator: FormatCoordinator;
  notices: string[];
} {
  const notices: string[] = [];
  const notify: Notify = (message) => notices.push(message);
  return {
    coordinator: new FormatCoordinator({
      basePath: EX_BASE_PATH,
      cliPath: EX_CLI_PATH,
      run: runner.run,
      notify,
      now: () => EX_NOW_MS,
    }),
    notices,
  };
}

function saveKeydown(): {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  key: string;
} {
  return {
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    key: "s",
  };
}

async function flushAsyncWork(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

test("test_events_handle_keydown_then_modify_formats_tracked_save", async () => {
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { coordinator, notices } = makeCoordinator(runner);

  handleKeydown(saveKeydown(), EX_TRACKED_NOTE, coordinator);
  handleModify(EX_TRACKED_NOTE, coordinator);
  await flushAsyncWork();

  assert.deepStrictEqual(runner.calls, [
    { cliPath: EX_CLI_PATH, args: EX_ARGS, cwd: EX_BASE_PATH },
  ]);
  assert.deepStrictEqual(notices, []);
});

test("test_events_handle_keydown_ignores_null_and_untracked_active_path", async () => {
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { coordinator } = makeCoordinator(runner);

  handleKeydown(saveKeydown(), null, coordinator);
  handleKeydown(saveKeydown(), EX_UNTRACKED_NOTE, coordinator);
  handleModify(EX_TRACKED_NOTE, coordinator);
  handleModify(EX_UNTRACKED_NOTE, coordinator);
  await flushAsyncWork();

  assert.strictEqual(runner.calls.length, 0);
});

test("test_events_handle_modify_alone_does_not_format", async () => {
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { coordinator } = makeCoordinator(runner);

  handleModify(EX_TRACKED_NOTE, coordinator);
  await flushAsyncWork();

  assert.strictEqual(runner.calls.length, 0);
});

test("test_events_handle_keydown_ignores_non_save_key", async () => {
  const runner = makeRecordingRunner(EX_SUCCESS);
  const { coordinator } = makeCoordinator(runner);

  handleKeydown(
    {
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      key: "x",
    },
    EX_TRACKED_NOTE,
    coordinator,
  );
  handleModify(EX_TRACKED_NOTE, coordinator);
  await flushAsyncWork();

  assert.strictEqual(runner.calls.length, 0);
});
