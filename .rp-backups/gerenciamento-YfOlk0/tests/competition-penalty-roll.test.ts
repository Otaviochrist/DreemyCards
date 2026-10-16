import type { ButtonInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { announceCompetitionPenaltyRoll, handleRpRoll } from "../src/rp/rollFlow";
import { actionRandom } from "../src/rp/rollRandom";
import { emptyDice, streetKickoffState } from "../src/rp/types";

jest.mock("../src/security/authorization", () => ({ isUserBlacklisted: jest.fn(async () => false) }));
const kicker = "111111111111111111",
    rival = "222222222222222222";
function harness(actor = kicker) {
    const sheet = { id: kicker, discordId: kicker, position: "ca", dice: emptyDice(12), skillId: null, fintas: 3, trained: [] };
    const state = {
        ...streetKickoffState("f", kicker, rival, [kicker], [rival], 0),
        phase: "penalties",
        competition: {
            fixtureId: "f",
            guildId: "g",
            sheets: { [kicker]: sheet },
            npcConst: { home: 0, away: 0 },
            homeName: "H",
            awayName: "A",
            decisive: true,
            extraTime: false,
            baseline: { home: 0, away: 0 },
            shootout: {
                orders: { home: [kicker], away: [rival] },
                ready: { home: true, away: true },
                kicks: [],
                pending: null,
                winner: null,
                since: 1,
            },
        },
    };
    const client = {
        prisma: { dreemyrp_street_matches: { findUnique: jest.fn(async () => ({ uuid: "live", state })) } },
    } as unknown as DreemyClient;
    const button = {
        user: { id: actor },
        guildId: "g",
        deferReply: jest.fn(),
        editReply: jest.fn(),
        fetchReply: jest.fn(async () => ({ components: [] })),
    };
    return { client, state, button };
}
it("announces publicly, waits for Rolar, and gives the selected sample to the shootout executor", async () => {
    const h = harness();
    let roll: number | undefined;
    const execute = jest.fn(async () => {
        roll = actionRandom();
    });
    await announceCompetitionPenaltyRoll(h.client, h.button as unknown as ButtonInteraction, "f", false, execute);
    expect(h.button.deferReply).toHaveBeenCalledWith();
    expect(execute).not.toHaveBeenCalled();
    const prompt = h.button.editReply.mock.calls[0][0];
    const rollId = prompt.components[0].toJSON().components[0].custom_id;
    const random = jest.spyOn(Math, "random").mockReturnValue(0.75);
    try {
        await handleRpRoll(h.client, {
            user: { id: kicker },
            guildId: "g",
            customId: rollId,
            deferUpdate: jest.fn(),
        } as unknown as ButtonInteraction);
        expect(execute).toHaveBeenCalledTimes(1);
        expect(roll).toBe(0.75);
    } finally {
        random.mockRestore();
    }
});
it("rejects a player whose turn has not arrived without executing the action", async () => {
    const h = harness(rival),
        execute = jest.fn();
    await expect(announceCompetitionPenaltyRoll(h.client, h.button as unknown as ButtonInteraction, "f", false, execute)).rejects.toThrow(
        "sua vez",
    );
    expect(execute).not.toHaveBeenCalled();
    expect(h.button.editReply).not.toHaveBeenCalled();
});
it("refuses a shootout selected from another server", async () => {
    const h = harness();
    h.button.guildId = "other";
    await expect(announceCompetitionPenaltyRoll(h.client, h.button as unknown as ButtonInteraction, "f", false, jest.fn())).rejects.toThrow(
        "neste servidor",
    );
});
it("does not accept a save before a shot is pending", async () => {
    const h = harness();
    await expect(announceCompetitionPenaltyRoll(h.client, h.button as unknown as ButtonInteraction, "f", true, jest.fn())).rejects.toThrow(
        "Nenhuma cobrança",
    );
});
