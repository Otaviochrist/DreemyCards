import { readdirSync } from "node:fs";
import path from "node:path";

/**
 * `DreemyClient.loadDiscordEvents` instancia o export default de **todo** arquivo em `src/events/`
 * e usa o nome do arquivo como nome do evento. Um módulo auxiliar nessa pasta derruba o boot
 * ("module.default is not a constructor"). Utilitários do router ficam fora dela.
 */
const EVENTS_DIR = path.join(__dirname, "..", "src", "events");

const eventFiles = readdirSync(EVENTS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts"))
    .map((entry) => entry.name);

test("src/events contém ao menos um evento", () => {
    expect(eventFiles.length).toBeGreaterThan(0);
});

test.each(eventFiles)("src/events/%s exporta por padrão uma classe de evento com execute", (file) => {
    const loaded: unknown = require(path.join(EVENTS_DIR, file));
    const ctor = typeof loaded === "object" && loaded !== null ? Reflect.get(loaded, "default") : undefined;
    expect(typeof ctor).toBe("function");
    const prototype: unknown = typeof ctor === "function" ? ctor.prototype : undefined;
    const execute = typeof prototype === "object" && prototype !== null ? Reflect.get(prototype, "execute") : undefined;
    expect(typeof execute).toBe("function");
});
