import type { ButtonInteraction, ChatInputCommandInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import FichaCommand from "../src/commands/rp/fichaCommand";
import { collectButtons, collectSelect } from "../src/controllers/collectorController";
import { handleAdminButton, handleAdminModal } from "../src/controllers/adminFlow";
import { nationalityByCode } from "../src/config/nationalities";

jest.mock("../src/controllers/collectorController", () => ({
    collectSelect: jest.fn(() => ({ stop: jest.fn() })),
    collectButtons: jest.fn(() => ({ stop: jest.fn() })),
    collectUserSelect: jest.fn(() => ({ stop: jest.fn() })),
}));
jest.mock("../src/security/authorization", () => ({
    ...jest.requireActual("../src/security/authorization"),
    isAdminInteraction: jest.fn(() => true),
}));
jest.mock("../src/security/audit", () => ({ audit: jest.fn().mockResolvedValue(undefined) }));

const brazil = nationalityByCode("BR")!;

function database(influencer: unknown = null) {
    const tx = {
        dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(null) },
        dreemyrp_influencers: {
            findUnique: jest.fn().mockResolvedValue(influencer),
            create: jest.fn().mockResolvedValue({}),
            deleteMany: jest.fn().mockResolvedValue({ count: influencer ? 1 : 0 }),
        },
        dreemyrp_role_sync: { upsert: jest.fn() },
    };
    return { tx, prisma: { ...tx, $transaction: jest.fn(async (run: (value: typeof tx) => Promise<unknown>) => run(tx)) } };
}

it("cadastra um Influencer: modal, profissão, nacionalidade sem consulta de vagas e perfil final", async () => {
    const { tx, prisma } = database();
    const guild = {
        roles: { fetch: jest.fn().mockResolvedValue(new Map([[brazil.roleId, {}]])) },
        members: { list: jest.fn().mockResolvedValue(new Map()) },
    };
    const client = { prisma } as unknown as DreemyClient;
    const interaction = {
        guild,
        user: { id: "player" },
        reply: jest.fn().mockResolvedValue({ resource: { message: { edit: jest.fn() } } }),
    };
    await new FichaCommand().handleExecution(client, interaction as unknown as ChatInputCommandInteraction);
    const options = jest.mocked(collectSelect).mock.calls.at(-1)![0];
    const submitted = {
        fields: { getTextInputValue: () => "Vivi", getStringSelectValues: () => ["mulher"] },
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
    const profession = { customId: options.customIds!.at(-1)!, values: ["influencer"], deferUpdate: jest.fn(), editReply: jest.fn() };
    await options.onCollect(profession as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    expect(profession.editReply.mock.calls[0][0].components).toHaveLength(1);
    expect(guild.members.list).not.toHaveBeenCalled();
    const country = { customId: options.customIds![3], values: ["BR"], deferUpdate: jest.fn(), editReply: jest.fn(), followUp: jest.fn() };
    await options.onCollect(country as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    expect(tx.dreemyrp_influencers.create).toHaveBeenCalledWith({
        data: { discordId: "player", name: "Vivi", gender: "mulher", nationality: "BR" },
    });
    expect(JSON.stringify(country.editReply.mock.calls[0][0].embeds[0].toJSON())).toContain("Influencer");
});

it("mostra ao Influencer o perfil e encerra o cadastro depois da confirmação", async () => {
    const profile = { discordId: "player", name: "Vivi", gender: "mulher", nationality: "BR" };
    const { tx, prisma } = database(profile);
    const client = { prisma } as unknown as DreemyClient;
    const interaction = {
        guildId: "outro-servidor",
        user: { id: "player" },
        reply: jest.fn().mockResolvedValue({ resource: { message: { edit: jest.fn() } } }),
    };
    await new FichaCommand().handleExecution(client, interaction as unknown as ChatInputCommandInteraction);
    expect(JSON.stringify(interaction.reply.mock.calls[0][0].embeds[0].toJSON())).toContain("Vivi");
    const options = jest.mocked(collectSelect).mock.calls.at(-1)![0];
    const ask = { customId: options.customIds![0], values: ["encerrar"], deferUpdate: jest.fn(), editReply: jest.fn(), followUp: jest.fn() };
    await options.onCollect(ask as unknown as StringSelectMenuInteraction, { stop: jest.fn() });
    expect(tx.dreemyrp_influencers.deleteMany).not.toHaveBeenCalled();
    const confirmId = ask.editReply.mock.calls[0][0].components[0].components[0].data.custom_id;
    const buttons = jest.mocked(collectButtons).mock.calls.at(-1)![0];
    expect(buttons.customIds).toContain(confirmId);
    const confirm = { customId: confirmId, editReply: jest.fn(), followUp: jest.fn() };
    await buttons.onCollect(confirm as unknown as ButtonInteraction, { stop: jest.fn() });
    expect(tx.dreemyrp_influencers.deleteMany).toHaveBeenCalledWith({ where: { discordId: "player" } });
    expect(JSON.stringify(confirm.editReply.mock.calls[0][0].embeds[0].toJSON())).toContain("encerrado");
});

it("deixa a staff resetar um Influencer pelo /admin", async () => {
    const { tx, prisma } = database({ discordId: "851423710350409759" });
    const client = { prisma } as unknown as DreemyClient;
    const modal = {
        customId: "admin:modal:ficha_resetar",
        user: { id: "staff" },
        fields: { getTextInputValue: () => "851423710350409759" },
        reply: jest.fn(),
    };
    await handleAdminModal(client, modal as unknown as ModalSubmitInteraction);
    const confirmationId = modal.reply.mock.calls[0][0].components[0].components[0].data.custom_id;
    const button = { customId: confirmationId, user: { id: "staff" }, deferUpdate: jest.fn(), followUp: jest.fn(), editReply: jest.fn() };
    await handleAdminButton(client, button as unknown as ButtonInteraction);
    expect(tx.dreemyrp_influencers.deleteMany).toHaveBeenCalledWith({ where: { discordId: "851423710350409759" } });
    expect(button.editReply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("Influencer") }));
});
