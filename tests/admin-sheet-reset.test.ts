import type { ButtonInteraction, ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { handleAdminButton, handleAdminModal } from "../src/controllers/adminFlow";

jest.mock("../src/security/authorization", () => ({
    ...jest.requireActual("../src/security/authorization"),
    isAdminInteraction: jest.fn(() => true),
}));
jest.mock("../src/security/audit", () => ({ audit: jest.fn().mockResolvedValue(undefined) }));

async function resetSheet(stats: unknown) {
    const sheet = {
        uuid: "sheet",
        discordId: "851423710350409759",
        position: "gk",
        skillId: "skill",
        dice: {},
        trained: ["passe"],
        fintas: 3,
        xp: 10,
        stats,
    };
    const update = jest.fn().mockResolvedValue({ ...sheet, position: "mc", skillId: null, trained: [], xp: 0 });
    const client = {
        prisma: {
            dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(sheet), update },
            dreemyrp_members: { findFirst: jest.fn().mockResolvedValue(null) },
            dreemyeconomy_contracts: { updateMany: jest.fn() },
            dreemyeconomy_offers: { updateMany: jest.fn() },
            dreemyeconomy_ledger: { create: jest.fn() },
        },
    } as unknown as DreemyClient;
    const modal = {
        customId: "admin:modal:ficha_resetar",
        user: { id: "staff" },
        fields: { getTextInputValue: () => sheet.discordId },
        reply: jest.fn(),
    };
    await handleAdminModal(client, modal as unknown as ModalSubmitInteraction);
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
    expect(update).toHaveBeenCalledTimes(1);
    return update.mock.calls[0][0].data;
}

it("preserves permanent player identity when staff resets a sheet, while clearing appearance and progression", async () => {
    const identity = {
        playerName: "Thiago Silva",
        playerGender: "homem",
        nationality: "BR",
        nationalityGuildId: "guild",
        nationalityRolePending: true,
        nationalityRoleDeliveryId: "delivery",
        nationalityRoleDeliveryState: "issuing",
    };
    const reset = await resetSheet({ ...identity, bannerUrl: "https://example.com/banner.png", embedColor: 0x123456, otherStats: 5 });
    expect(reset.stats).toEqual(identity);
    expect(reset).toMatchObject({ skillId: null, trained: [], xp: 0, position: "mc" });
});

it.each([null, [], {}])("keeps legacy sheet resets working without saved identity (%j)", async (stats) => {
    const reset = await resetSheet(stats);
    expect(reset.stats).toEqual({});
});
