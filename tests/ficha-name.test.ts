import type { ChatInputCommandInteraction, StringSelectMenuInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import FichaCommand from "../src/commands/rp/fichaCommand";
import { collectSelect } from "../src/controllers/collectorController";
import { normalizePlayerName, sheetPlayerName, withPlayerName } from "../src/rp/sheetIdentity";

jest.mock("../src/controllers/collectorController", () => ({
    collectSelect: jest.fn(() => ({ stop: jest.fn() })),
    collectButtons: jest.fn(() => ({ stop: jest.fn() })),
    collectUserSelect: jest.fn(() => ({ stop: jest.fn() })),
}));

it("asks for the name before choosing a position and persists it with the new sheet", async () => {
    const create = jest.fn().mockResolvedValue({});
    const client = { prisma: { dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(null), create } } } as unknown as DreemyClient;
    const command = new FichaCommand();
    const message = { edit: jest.fn() };
    const interaction = {
        user: { id: "player" },
        reply: jest.fn().mockResolvedValue({ resource: { message } }),
    } as unknown as ChatInputCommandInteraction;
    await command.handleExecution(client, interaction);
    const options = jest.mocked(collectSelect).mock.calls.at(-1)![0];
    expect(options.skipDefer).toBe(true);
    const submitted = {
        user: { id: "player" },
        fields: { getTextInputValue: () => "  Thiago   Silva " },
        deferUpdate: jest.fn(),
        editReply: jest.fn(),
    };
    const select = {
        customId: options.customIds![0],
        values: ["criar"],
        showModal: jest.fn(),
        awaitModalSubmit: jest.fn().mockResolvedValue(submitted),
    };
    await options.onCollect(select as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    expect(select.showModal).toHaveBeenCalledTimes(1);
    expect(submitted.editReply).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    const skill = {
        customId: options.customIds![1],
        values: ["test-skill"],
        deferUpdate: jest.fn(),
        followUp: jest.fn(),
        isChatInputCommand: () => false,
    };
    await options.onCollect(skill as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ discordId: "player", stats: { playerName: "Thiago Silva" } }) }),
    );
});

it("preserves appearance and existing statistics when storing a name", () => {
    const stats = { bannerUrl: "https://example.com/banner.png", embedColor: 0x123456, goals: 8 };
    const saved = withPlayerName(stats, "Thiago Silva");
    expect(saved).toEqual({ ...stats, playerName: "Thiago Silva" });
    expect(stats).not.toHaveProperty("playerName");
    expect(sheetPlayerName(saved)).toBe("Thiago Silva");
    expect(sheetPlayerName(null)).toBeNull();
    expect(normalizePlayerName("   ")).toBeNull();
    expect(normalizePlayerName("a".repeat(41))).toBeNull();
});
