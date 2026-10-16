import { existsSync, readFileSync } from "node:fs";
import type { ChatInputCommandInteraction, Message, StringSelectMenuInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import CompetitionCommand from "../src/commands/rp/competicaoCommand";
import ChampionshipCommand from "../src/commands/rp/campeonatoCommand";
import { collectSelect } from "../src/controllers/collectorController";
import {
    COMPETITION_HELP_PAGES,
    COMPETITION_PANEL_COLOR,
    COMPETITION_PANEL_IMAGE,
    competitionHelpBanner,
    competitionHelpEmbed,
    competitionHelpMenu,
    isCompetitionHelpPage,
} from "../src/controllers/competitionHelpUi";

jest.mock("../src/controllers/collectorController", () => ({ collectSelect: jest.fn() }));
it("covers every public campeonato subcommand and keeps administration out of the panel", () => {
    const definitions = new ChampionshipCommand().builder.toJSON().options ?? [];
    expect(
        Object.keys(COMPETITION_HELP_PAGES)
            .filter((k) => k !== "inicio")
            .sort(),
    ).toEqual(definitions.map((o) => o.name).sort());
    for (const page of Object.keys(COMPETITION_HELP_PAGES)) {
        if (!isCompetitionHelpPage(page)) throw new Error("Missing page");
        const embed = competitionHelpEmbed("<@123>", page).toJSON();
        expect(JSON.stringify(embed)).not.toContain("/campeonato-admin");
        expect(embed.color).toBe(COMPETITION_PANEL_COLOR);
        expect(embed.image?.url).toBe(`attachment://${COMPETITION_PANEL_IMAGE}`);
        expect((embed.fields ?? []).every((f) => f.value.length <= 1024)).toBe(true);
        expect(competitionHelpEmbed("<@123>", page).length).toBeLessThanOrEqual(6000);
        const menu = competitionHelpMenu("menu", page).toJSON();
        expect(menu.components[0].options.filter((o) => o.default).map((o) => o.value)).toEqual([page]);
    }
    expect(isCompetitionHelpPage("__proto__")).toBe(false);
    expect(isCompetitionHelpPage("constructor")).toBe(false);
});
it("ships the photo as a real three-to-one banner attachment", () => {
    const file = String(competitionHelpBanner().attachment);
    expect(existsSync(file)).toBe(true);
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16) / png.readUInt32BE(20)).toBe(3);
});
it("opens for a regular member, navigates without losing the banner, and removes expired controls", async () => {
    const command = new CompetitionCommand();
    expect(command.builder.toJSON().default_member_permissions).toBeUndefined();
    const message = { edit: jest.fn().mockResolvedValue(undefined) };
    const i = { user: { id: "123" }, reply: jest.fn().mockResolvedValue({ resource: { message } }) };
    await command.handleExecution({} as DreemyClient, i as unknown as ChatInputCommandInteraction);
    const sent = i.reply.mock.calls[0][0];
    expect(sent.embeds[0].toJSON().image.url).toBe(`attachment://${COMPETITION_PANEL_IMAGE}`);
    expect(sent.files).toHaveLength(1);
    const options = jest.mocked(collectSelect).mock.calls.at(-1)![0];
    expect(options.allowedUserIds).toEqual(["123"]);
    const editReply = jest.fn();
    await options.onCollect({ values: ["escalar"], editReply } as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    const updated = editReply.mock.calls[0][0];
    expect(updated.embeds[0].toJSON().description).toContain("Escalação");
    expect(updated.embeds[0].toJSON().image.url).toBe(`attachment://${COMPETITION_PANEL_IMAGE}`);
    expect(updated.files).toBeUndefined();
    expect(updated.attachments).toBeUndefined();
    await options.onEnd?.(new Map() as never, "time");
    expect(message.edit).toHaveBeenCalledWith({ components: [] });
    expect(options.message).toBe(message as unknown as Message);
});
