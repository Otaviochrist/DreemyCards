import type { PrismaClient } from "@prisma/client";
import { PLAYER_ROLE_GUILD } from "../src/config/playerRoles";
import { resetCharacter, type CharacterResetRequest } from "../src/rp/sheetService";
import { MatchParticipationError } from "../src/rp/participation";
import { emptyDice, kickoffState } from "../src/rp/types";
import type { Tx } from "../src/economy/wallet";

function scenario() {
    const sheet = { uuid: "sheet", discordId: "player", skillId: "muralha", dice: emptyDice(), trained: [], fintas: 3, xp: 7 };
    const tx = {
        dreemyeconomy_loans: { findFirst: jest.fn().mockResolvedValue(null) },
        $queryRaw: jest.fn(),
        dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(sheet), delete: jest.fn() },
        dreemyrp_promise_rolls: { deleteMany: jest.fn() },
        dreemyrp_sheet_archive: { create: jest.fn() },
        dreemyrp_role_sync: { upsert: jest.fn() },
        dreemyrp_street_matches: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn(), update: jest.fn() },
        dreemycompetitions_fixtures: { findMany: jest.fn().mockResolvedValue([]) },
        dreemyrp_members: {
            findMany: jest.fn().mockResolvedValue([]),
            findFirst: jest.fn().mockResolvedValue(null),
            update: jest.fn(),
            updateMany: jest.fn(),
        },
        dreemyrp_clubs: { findUnique: jest.fn(), update: jest.fn() },
        dreemyrp_lives: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
        dreemyrp_fixtures: { updateMany: jest.fn() },
        dreemyrp_invites: { updateMany: jest.fn() },
        dreemyeconomy_clubs: { findUnique: jest.fn().mockResolvedValue({ weeklyWageCap: 20_000n }) },
        dreemyeconomy_contracts: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        dreemyeconomy_offers: { updateMany: jest.fn() },
        dreemyeconomy_ledger: { create: jest.fn() },
    };
    const transaction = jest.fn(async (operation: (tx: Tx) => Promise<unknown>) => operation(tx as unknown as Tx));
    const request: CharacterResetRequest = {
        discordId: "player",
        expectedSheetId: "sheet",
        actorId: "staff",
        guildId: PLAYER_ROLE_GUILD,
        mode: "delete",
    };
    return { sheet, tx, transaction, request, db: { $transaction: transaction } as unknown as PrismaClient };
}

describe("ciclo de vida do personagem", () => {
    it.each(["delete", "archive"] as const)("libera Promessa no modo %s e agenda cargos na mesma transação", async (mode) => {
        const s = scenario();
        await expect(resetCharacter(s.db, { ...s.request, mode })).resolves.toMatchObject({ sheet: s.sheet, clubEffect: "none" });
        expect(s.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
        expect(s.tx.dreemyrp_promise_rolls.deleteMany).toHaveBeenCalledWith({ where: { discordId: "player" } });
        expect(s.tx.dreemyrp_sheets.delete).toHaveBeenCalledWith({ where: { uuid: "sheet" } });
        expect(s.tx.dreemyrp_role_sync.upsert).toHaveBeenCalledWith(
            expect.objectContaining({ create: expect.objectContaining({ discordId: "player", clearNationality: true }) }),
        );
        if (mode === "archive") {
            expect(s.tx.dreemyrp_sheet_archive.create).toHaveBeenCalledWith({
                data: { uuid: "sheet", discordId: "player", snapshot: s.sheet },
            });
        } else expect(s.tx.dreemyrp_sheet_archive.create).not.toHaveBeenCalled();
    });

    it("não aplica uma confirmação antiga a outro personagem", async () => {
        const s = scenario();
        await expect(resetCharacter(s.db, { ...s.request, expectedSheetId: "previous-sheet" })).resolves.toBeNull();
        expect(s.tx.dreemyrp_promise_rolls.deleteMany).not.toHaveBeenCalled();
        expect(s.tx.dreemyeconomy_contracts.updateMany).not.toHaveBeenCalled();
        expect(s.tx.dreemyrp_sheets.delete).not.toHaveBeenCalled();
    });

    it("impede reset de um participante de partida ativa antes de encerrar contratos", async () => {
        const s = scenario();
        s.tx.dreemyrp_street_matches.findMany.mockResolvedValue([
            { uuid: "match", status: "live", homePlayers: ["player"], awayPlayers: [], state: {} },
        ]);
        await expect(resetCharacter(s.db, s.request)).rejects.toBeInstanceOf(MatchParticipationError);
        expect(s.tx.dreemyeconomy_contracts.updateMany).not.toHaveBeenCalled();
        expect(s.tx.dreemyrp_sheets.delete).not.toHaveBeenCalled();
    });

    it("impede arquivamento de jogador já escalado em lobby de competição", async () => {
        const s = scenario();
        s.tx.dreemycompetitions_fixtures.findMany.mockResolvedValue([
            { lineup: { home: { sheets: [{ ...s.sheet, id: "sheet", position: "gk" }] } } },
        ]);
        await expect(resetCharacter(s.db, { ...s.request, mode: "archive" })).rejects.toBeInstanceOf(MatchParticipationError);
        expect(s.tx.dreemyrp_sheet_archive.create).not.toHaveBeenCalled();
        expect(s.tx.dreemyeconomy_contracts.updateMany).not.toHaveBeenCalled();
    });

    it("transfere a gestão e encerra o contrato do sucessor que ultrapassa 40% do teto", async () => {
        const s = scenario();
        s.tx.dreemyrp_members.findFirst.mockResolvedValueOnce({ clubId: "club" }).mockResolvedValueOnce({
            uuid: "successor-membership",
            discordId: "successor",
        });
        s.tx.dreemyrp_clubs.findUnique.mockResolvedValue({ uuid: "club", name: "Clube", ownerId: "player" });
        s.tx.dreemyeconomy_contracts.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 });
        await expect(resetCharacter(s.db, s.request)).resolves.toMatchObject({
            clubEffect: "transferred",
            successorContractEnded: "successor",
        });
        expect(s.tx.dreemyeconomy_contracts.updateMany).toHaveBeenLastCalledWith(
            expect.objectContaining({ where: expect.objectContaining({ discordId: "successor", weeklySalary: { gt: 8_000n } }) }),
        );
        expect(s.tx.dreemyrp_clubs.update).toHaveBeenCalledWith({ where: { uuid: "club" }, data: { ownerId: "successor" } });
    });

    it("preserva jogos encerrados ao fechar um clube sem sucessor", async () => {
        const s = scenario();
        s.tx.dreemyrp_members.findFirst.mockResolvedValueOnce({ clubId: "club" });
        s.tx.dreemyrp_clubs.findUnique.mockResolvedValue({ uuid: "club", name: "Clube", ownerId: "player" });
        s.tx.dreemyrp_lives.findMany.mockResolvedValue([{ uuid: "old-match", state: { ...kickoffState("fixture", 0), phase: "ended" } }]);
        await expect(resetCharacter(s.db, s.request)).resolves.toMatchObject({ clubEffect: "closed" });
        expect(s.tx.dreemyrp_lives.update).not.toHaveBeenCalled();
    });

    it("recusa estado de partida corrompido sem apagar a ficha", async () => {
        const s = scenario();
        s.tx.dreemyrp_members.findFirst.mockResolvedValueOnce({ clubId: "club" });
        s.tx.dreemyrp_clubs.findUnique.mockResolvedValue({ uuid: "club", name: "Clube", ownerId: "player" });
        s.tx.dreemyrp_lives.findMany.mockResolvedValue([{ uuid: "broken-match", state: 42 }]);
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        try {
            await expect(resetCharacter(s.db, s.request)).rejects.toThrow("Estado da partida inválido");
            expect(s.tx.dreemyrp_sheets.delete).not.toHaveBeenCalled();
            expect(s.tx.dreemyrp_lives.update).not.toHaveBeenCalled();
        } finally {
            warn.mockRestore();
        }
    });

    it("propaga falha da transação sem anunciar sucesso ou agendar cargos", async () => {
        const s = scenario();
        s.tx.dreemyrp_sheets.delete.mockRejectedValueOnce(new Error("database unavailable"));
        await expect(resetCharacter(s.db, s.request)).rejects.toThrow("database unavailable");
        expect(s.tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
    });
});
