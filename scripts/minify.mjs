import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

async function minifyDirectory(directory) {
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await minifyDirectory(filePath);
      continue;
    }
    if (!entry.name.endsWith(".js")) continue;

    const source = await readFile(filePath, "utf8");
    const result = await build({
      stdin: { contents: source, sourcefile: filePath, loader: "js" },
      bundle: false,
      minify: true,
      platform: "node",
      format: "cjs",
      write: false,
    });
    await writeFile(filePath, result.outputFiles[0].text);
  }
}

await minifyDirectory(path.resolve("dist"));
