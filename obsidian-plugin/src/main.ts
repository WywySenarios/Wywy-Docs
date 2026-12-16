import {
  FileSystemAdapter,
  MarkdownView,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import type { App } from "obsidian";

import { FormatCoordinator } from "./coordinator.js";
import { installMdxIndexing } from "./indexer.js";
import { isSaveShortcut, isTrackedDocPath, resolveCliPath } from "./policy.js";
import { spawnRunner } from "./runner.js";

interface WywyDocsSettings {
  cliPath: string;
}

const DEFAULT_SETTINGS: WywyDocsSettings = { cliPath: "" };

function parseSettings(data: unknown): WywyDocsSettings {
  if (typeof data === "object" && data !== null) {
    const cliPath = (data as { cliPath?: unknown }).cliPath;
    if (typeof cliPath === "string") return { cliPath };
  }
  return { ...DEFAULT_SETTINGS };
}

export default class WywyDocsPlugin extends Plugin {
  settings: WywyDocsSettings = { ...DEFAULT_SETTINGS };

  override async onload(): Promise<void> {
    this.settings = parseSettings(await this.loadData());

    this.registerExtensions(["mdx"], "markdown");
    const restoreMdxIndexing = installMdxIndexing(this.app);
    this.register(() => restoreMdxIndexing());

    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) {
      new Notice("Wywy-Docs requires a local file system vault");
      return;
    }

    const basePath = adapter.getBasePath();
    const coordinator = new FormatCoordinator({
      basePath,
      cliPath: resolveCliPath(basePath, this.settings.cliPath),
      run: spawnRunner,
      notify: (message) => new Notice(message),
    });

    this.addSettingTab(new WywyDocsSettingTab(this.app, this));

    this.registerDomEvent(
      window,
      "keydown",
      (evt) => {
        const activeFile = this.app.workspace.getActiveFile();
        if (
          activeFile === null ||
          !isSaveShortcut(evt) ||
          !isTrackedDocPath(activeFile.path)
        ) {
          return;
        }
        const path = activeFile.path;
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        void (async () => {
          if (view !== null) {
            try {
              await view.save();
            } catch {
              return;
            }
          }
          await coordinator.formatNow(path);
        })();
      },
      { capture: true },
    );

    this.addCommand({
      id: "format-current-file",
      name: "Format current file",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (file === null || !isTrackedDocPath(file.path)) return false;
        if (!checking) {
          void coordinator.formatNow(file.path);
        }
        return true;
      },
    });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}

class WywyDocsSettingTab extends PluginSettingTab {
  private readonly plugin: WywyDocsPlugin;

  constructor(app: App, plugin: WywyDocsPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("Format CLI path")
      .setDesc(
        "Path to the wywy-docs-format CLI. Reload the plugin after changing this setting.",
      )
      .addText((text) =>
        text
          .setPlaceholder(".venv/bin/wywy-docs-format")
          .setValue(this.plugin.settings.cliPath)
          .onChange(async (value) => {
            this.plugin.settings.cliPath = value;
            await this.plugin.saveSettings();
          }),
      );
  }
}
