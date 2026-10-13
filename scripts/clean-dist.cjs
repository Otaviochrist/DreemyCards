const fs = require("node:fs");
const path = require("node:path");
const dist = path.resolve(__dirname, "../dist");
const source = path.resolve(__dirname, "../src");
function removeObsolete(directory) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) removeObsolete(file);
        else if (entry.name.endsWith(".js")) {
            const relative = path.relative(dist, file).replace(/\.js$/, ".ts");
            if (!fs.existsSync(path.join(source, relative))) fs.unlinkSync(file);
        }
    }
}
removeObsolete(dist);
