require("dotenv/config");
const { spawnSync } = require("node:child_process");

// Prisma 6: operações de schema precisam de sessão estável, sem pooler Neon.
// https://neon.com/blog/prisma-dx-improvements
let databaseUrl = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL obrigatório.");
const parsed = new URL(databaseUrl);
if (parsed.hostname.endsWith(".neon.tech")) parsed.hostname = parsed.hostname.replace("-pooler.", ".");
databaseUrl = parsed.toString();
const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", ...process.argv.slice(2)], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
