import * as nationalityService from "../src/rp/nationality";
import { nationalityByCode } from "../src/config/nationalities";
import { RP_SKILLS } from "../src/config/rp";
import type { ButtonInteraction, ChatInputCommandInteraction, StringSelectMenuInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import FichaCommand from "../src/commands/rp/fichaCommand";
import { collectButtons, collectSelect } from "../src/controllers/collectorController";
import { normalizePlayerName, sheetPlayerName, withPlayerName } from "../src/rp/sheetIdentity";

jest.mock("../src/controllers/collectorController", () => ({
    collectSelect: jest.fn(() => ({ stop: jest.fn() })),
    collectButtons: jest.fn(() => ({ stop: jest.fn() })),
    collectUserSelect: jest.fn(() => ({ stop: jest.fn() })),
}));

it("asks for the name before choosing a position and persists it with the new sheet", async () => {
    const create = jest.fn().mockResolvedValue({});
    const tx = {
        dreemyrp_promise_rolls: { upsert: jest.fn().mockResolvedValue({ roll: 5, used: false }), update: jest.fn() },
        dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(null), create },
        dreemyrp_influencers: { findUnique: jest.fn().mockResolvedValue(null) },
    };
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
        fields: { getTextInputValue: () => "  Thiago   Silva ", getStringSelectValues: () => ["homem"] },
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
    expect(select.showModal.mock.calls[0][0].toJSON().components[1].component).toMatchObject({
        custom_id: "playerGender",
        required: true,
        options: [expect.objectContaining({ label: "Homem" }), expect.objectContaining({ label: "Mulher" })],
    });
    expect(submitted.editReply).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    // A aba Profissão vem depois do modal; Jogador segue para a posição.
    const profession = { customId: options.customIds!.at(-1)!, values: ["jogador"], deferUpdate: jest.fn(), editReply: jest.fn() };
    await options.onCollect(profession as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    expect(profession.editReply).toHaveBeenCalledTimes(1);
    const skill = {
        customId: options.customIds![1],
        values: [Object.keys(RP_SKILLS)[0]],
        deferUpdate: jest.fn(),
        followUp: jest.fn(),
        editReply: jest.fn(),
    };
    await options.onCollect(skill as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    const buttons = jest.mocked(collectButtons).mock.calls.at(-1)![0];
    for (const index of [5, 6]) {
        await buttons.onCollect(
            { customId: buttons.customIds![index], isButton: () => true, editReply: jest.fn() } as unknown as ButtonInteraction,
            { stop: jest.fn() },
        );
    }

    expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
            data: expect.objectContaining({ discordId: "player", stats: { playerName: "Thiago Silva", playerGender: "homem" } }),
        }),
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
    const guild = {
        roles: { fetch: jest.fn().mockResolvedValue(new Map([[country.roleId, {}]])) },
        members: { list: jest.fn().mockResolvedValue(new Map()) },
    };
    const client = {
        prisma: {
            dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(null) },
            dreemyrp_influencers: { findUnique: jest.fn().mockResolvedValue(null) },
            dreemyrp_promise_rolls: { upsert: jest.fn().mockResolvedValue({ roll: 8, used: false }) },
        },
    } as unknown as DreemyClient;
    const command = new FichaCommand();
    const render = jest.spyOn(command as unknown as { replySheet: () => Promise<void> }, "replySheet").mockResolvedValue(undefined);
    const create = jest.spyOn(nationalityService, "createNationalSheet").mockResolvedValue({
        sheet: { fintas: 5 } as Awaited<ReturnType<typeof nationalityService.createNationalSheet>>["sheet"],
        rolePending: true,
        rolled: 8,
        fintasRoll: 12,
    });
    try {
        const interaction = {
            guild,
            user: { id: "player" },
            reply: jest.fn().mockResolvedValue({ resource: { message: { edit: jest.fn() } } }),
        };
        await command.handleExecution(client, interaction as unknown as ChatInputCommandInteraction);
        const options = jest.mocked(collectSelect).mock.calls.at(-1)![0];
        const buttons = jest.mocked(collectButtons).mock.calls.at(-1)![0];
        const submitted = {
            fields: { getTextInputValue: () => "Thiago Silva", getStringSelectValues: () => ["mulher"] },
            deferUpdate: jest.fn(),
            editReply: jest.fn(),
        };
        await options.onCollect(
            {
                customId: options.customIds![0],
                values: ["criar"],
                showModal: jest.fn(),
                awaitModalSubmit: jest.fn().mockResolvedValue(submitted),
            } as unknown as StringSelectMenuInteraction,
            { stop: jest.fn() },
        );
        // Depois do modal vem a aba Profissão; só então a nacionalidade.
        expect(submitted.editReply.mock.calls[0][0].components).toHaveLength(1);
        const profession = { customId: options.customIds!.at(-1)!, values: ["jogador"], deferUpdate: jest.fn(), editReply: jest.fn() };
        await options.onCollect(profession as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
        expect(profession.editReply.mock.calls[0][0].components).toHaveLength(1);
        const skill = {
            customId: options.customIds![1],
            values: [Object.keys(RP_SKILLS)[0]],
            deferUpdate: jest.fn(),
            followUp: jest.fn(),
            editReply: jest.fn(),
        };
        await options.onCollect(skill as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
        expect(create).not.toHaveBeenCalled();
        await options.onCollect(
            {
                customId: options.customIds![3],
                values: ["BR"],
                deferUpdate: jest.fn(),
                editReply: jest.fn(),
            } as unknown as StringSelectMenuInteraction,
            { stop: jest.fn() },
        );
        const position = { customId: buttons.customIds![1], editReply: jest.fn() };
        await buttons.onCollect(position as unknown as ButtonInteraction, { stop: jest.fn() });
        expect(position.editReply).toHaveBeenCalledTimes(1);
        await options.onCollect(skill as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
        expect(create).not.toHaveBeenCalled();
        expect(skill.editReply.mock.lastCall?.[0].embeds[0].toJSON().image.url).toBe("attachment://ficha-promise.png");
        const roll = async (index: number) => {
            const button = {
                customId: buttons.customIds![index],
                isButton: () => true,
                editReply: jest.fn(),
                followUp: jest.fn(),
            };
            await buttons.onCollect(button as unknown as ButtonInteraction, { stop: jest.fn() });
            return button;
        };
        const promise = await roll(5);
        expect(promise.editReply.mock.lastCall?.[0].embeds[0].toJSON().image.url).toBe("attachment://ficha-fintas.png");
        expect(create).not.toHaveBeenCalled();
        const fintas = await roll(6);
        expect(fintas.editReply.mock.lastCall?.[0].embeds[0].toJSON().description).toContain("5★");
        await roll(7);
        expect(create).toHaveBeenCalledWith(
            client.prisma,
            guild,
            country,
            expect.objectContaining({ discordId: "player", name: "Thiago Silva", gender: "mulher", position: "gk" }),
        );
        expect(render).toHaveBeenCalled();
        expect(fintas.followUp).toHaveBeenLastCalledWith(
            expect.objectContaining({ content: expect.stringContaining("cargo ficou pendente") }),
        );
    } finally {
        create.mockRestore();
        render.mockRestore();
    }
});
