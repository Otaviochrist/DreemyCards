import type { ButtonInteraction, ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { handleAdminButton, handleAdminModal } from "../src/controllers/adminFlow";

jest.mock("../src/security/authorization", () => ({
    ...jest.requireActual("../src/security/authorization"),
    isAdminInteraction: jest.fn(() => true),
}));
jest.mock("../src/security/audit", () => ({ audit: jest.fn().mockResolvedValue(undefined) }));

async function resetSheet(stats: unknown, archive = false) {
    const sheet = {
        uuid: "sheet",
        discordId: "851423710350409759",
        position: "gk",
        skillId: "skill",
        dice: {},
        trained: ["passe"],
        fintas: 3,
        xp: 10,
        promiseFaces: ["passe", "passe", "passe"],
        promiseDiscounts: 2,
        stats,
    };
    const remove = jest.fn();
    const archiveCreate = jest.fn();
    const promiseUpsert = jest.fn();
    const promiseDelete = jest.fn();
    const client = {
        prisma: {
            dreemyrp_promise_rolls: { upsert: promiseUpsert, deleteMany: promiseDelete },
            dreemyrp_sheet_archive: { create: archiveCreate },
            dreemyrp_street_matches: { findMany: jest.fn().mockResolvedValue([]) },
            dreemycompetitions_fixtures: { findMany: jest.fn().mockResolvedValue([]) },
            $queryRaw: jest.fn(),
            dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(sheet), delete: remove },
            dreemyeconomy_loans: { findFirst: jest.fn().mockResolvedValue(null) },
            dreemyrp_members: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
            dreemyeconomy_contracts: { updateMany: jest.fn() },
            dreemyeconomy_offers: { updateMany: jest.fn() },
            dreemyeconomy_ledger: { create: jest.fn() },
        },
    } as unknown as DreemyClient;
    const modal = {
        customId: archive ? "admin:modal:ficha_encerrar" : "admin:modal:ficha_resetar",
        user: { id: "staff" },
        fields: { getTextInputValue: () => sheet.discordId },
        reply: jest.fn(),
    };
    await handleAdminModal(client, modal as unknown as ModalSubmitInteraction);
    expect(modal.reply.mock.calls[0][0].content).toContain("novo sorteio de Promessa");
    const confirmationId = modal.reply.mock.calls[0][0].components[0].components[0].data.custom_id;
    const button = {
        customId: confirmationId,
        user: { id: "staff" },
        deferUpdate: jest.fn(),
        followUp: jest.fn(),
        deleteReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn(),
    };
    await handleAdminButton(client, button as unknown as ButtonInteraction);
    expect(remove).toHaveBeenCalledWith({ where: { uuid: sheet.uuid } });
    expect(promiseDelete).toHaveBeenCalledWith({ where: { discordId: sheet.discordId } });
    expect(promiseUpsert).not.toHaveBeenCalled();
    if (archive) {
        expect(archiveCreate).toHaveBeenCalledWith({ data: { uuid: sheet.uuid, discordId: sheet.discordId, snapshot: sheet } });
        expect(button.editReply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("ID interno: `sheet`") }));
        expect(JSON.stringify(button.followUp.mock.calls)).not.toContain("ID interno");
        return;
    }
    expect(archiveCreate).not.toHaveBeenCalled();
}

it.each([null, [], {}, { playerName: "Thiago Silva", nationality: "BR" }])(
    "deletes the sheet and its promise roll so the player can start over (%j)",
    async (stats) => {
        await resetSheet(stats);
    },
);

it("archives a character without exposing the internal ID in the public notice", async () => {
    await resetSheet({ playerName: "Jogador antigo" }, true);
});
