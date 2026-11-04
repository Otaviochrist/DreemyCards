import * as nationalityService from "../src/rp/nationality";
import { nationalityByCode } from "../src/config/nationalities";
import { RP_SKILLS } from "../src/config/rp";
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
    const tx = { dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(null), create } };
    const client = {
        prisma: { ...tx, $transaction: jest.fn(async (operation: (value: typeof tx) => Promise<unknown>) => operation(tx)) },
    } as unknown as DreemyClient;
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
        values: [Object.keys(RP_SKILLS)[0]],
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

it("requires nationality between name and position on the configured server and warns about a pending role", async () => {
    const country = nationalityByCode("BR")!;
    const guild = { roles: { fetch: jest.fn().mockResolvedValue(new Map([[country.roleId, {}]])) } };
    const client = { prisma: { dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(null) } } } as unknown as DreemyClient;
    const command = new FichaCommand();
    const render = jest.spyOn(command as unknown as { replySheet: () => Promise<void> }, "replySheet").mockResolvedValue(undefined);
    const create = jest.spyOn(nationalityService, "createNationalSheet").mockResolvedValue({
        sheet: {} as Awaited<ReturnType<typeof nationalityService.createNationalSheet>>["sheet"],
        rolePending: true,
    });
    try {
        const interaction = {
            guild,
            user: { id: "player" },
            reply: jest.fn().mockResolvedValue({ resource: { message: { edit: jest.fn() } } }),
        };
        await command.handleExecution(client, interaction as unknown as ChatInputCommandInteraction);
        const options = jest.mocked(collectSelect).mock.calls.at(-1)![0];
        const submitted = { fields: { getTextInputValue: () => "Thiago Silva" }, deferUpdate: jest.fn(), editReply: jest.fn() };
        await options.onCollect(
            {
                customId: options.customIds![0],
                values: ["criar"],
                showModal: jest.fn(),
                awaitModalSubmit: jest.fn().mockResolvedValue(submitted),
            } as unknown as StringSelectMenuInteraction,
            { stop: jest.fn() },
        );
        expect(submitted.editReply.mock.calls[0][0].components).toHaveLength(2);
        const skill = { customId: options.customIds![1], values: [Object.keys(RP_SKILLS)[0]], deferUpdate: jest.fn(), followUp: jest.fn() };
        await options.onCollect(skill as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
        expect(create).not.toHaveBeenCalled();
        await options.onCollect(
            {
                customId: options.customIds![2],
                values: ["BR"],
                deferUpdate: jest.fn(),
                editReply: jest.fn(),
            } as unknown as StringSelectMenuInteraction,
            { stop: jest.fn() },
        );
        await options.onCollect(skill as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
        expect(create).toHaveBeenCalledWith(
            client.prisma,
            guild,
            country,
            expect.objectContaining({ discordId: "player", name: "Thiago Silva", position: "gk" }),
        );
        expect(render).toHaveBeenCalled();
        expect(skill.followUp).toHaveBeenLastCalledWith(
            expect.objectContaining({ content: expect.stringContaining("cargo ficou pendente") }),
        );
    } finally {
        create.mockRestore();
        render.mockRestore();
    }
});
