import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import esbuild from "esbuild";

const pluginDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(pluginDir);
const outDir = join(repoRoot, ".obsidian", "plugins", "wywy-docs");

mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [join(pluginDir, "src", "main.ts")],
  outfile: join(outDir, "main.js"),
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node18",
  external: ["obsidian", "electron"],
});

copyFileSync(join(pluginDir, "manifest.json"), join(outDir, "manifest.json"));
