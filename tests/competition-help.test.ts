import { existsSync, readFileSync } from "node:fs";
import CompetitionCommand from "../src/commands/rp/competicaoCommand";
import * as legacyModule from "../src/commands/rp/campeonatoCommand";
import * as adminCompetitionModule from "../src/commands/admin/campeonatoAdminCommand";
import { competitionHelpBanner } from "../src/controllers/competitionHelpUi";

it("ships the photograph as a real three-to-one banner", () => {
    const file = String(competitionHelpBanner().attachment);
    expect(existsSync(file)).toBe(true);
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16) / png.readUInt32BE(20)).toBe(3);
});
it("registers one public competition command with no subcommands or admin restriction", () => {
    const command = new CompetitionCommand().builder.toJSON();
    expect(command.name).toBe("competicao");
    expect(command.options ?? []).toHaveLength(0);
    expect(command.default_member_permissions).toBeUndefined();
    expect(Object.hasOwn(legacyModule, "default")).toBe(false);
    expect(Object.hasOwn(adminCompetitionModule, "default")).toBe(false);
});
