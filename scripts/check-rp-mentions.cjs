const fs = require("node:fs");
const path = require("node:path");
try {
    console.log("Projeto conferido:", process.cwd());
    for (const file of ["src/rp/streetPlay.ts", "src/rp/streetRuntime.ts", "dist/rp/streetPlay.js", "dist/rp/streetRuntime.js"]) {
        if (!fs.existsSync(file) || !fs.readFileSync(file, "utf8").includes("safeRpMentions"))
            throw new Error("Correcao ausente em " + file + ". Execute a instalacao e npm run build.");
        console.log("OK:", file);
    }
    const { safeRpMentions } = require(path.resolve("dist/security/rpMentions.js"));
    if (safeRpMentions("npc:away:0").users.length !== 0) throw new Error("O filtro de NPC nao passou.");
    if (safeRpMentions("851423710350409759").users[0] !== "851423710350409759") throw new Error("O narrador humano nao passou.");
    console.log("OK: codigo-fonte e build usam mencoes seguras. Reinicie esta instancia do bot e pare outras instancias do mesmo bot.");
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
