/** Auditoria beta — TEST-008 (parte de banco): efeitos de partida oficial aplicados uma única vez. PostgreSQL real. */
import { settleFixture } from "../../src/competitions/settlement";
import { financialTransaction } from "../../src/economy/wallet";
import { emptyDice } from "../../src/rp/types";
import { finish, isolatedSchema, record, sheet } from "./lib";

async function main() {
    const env = await isolatedSchema("settle", 2);
    const [a, b] = env.dbs;
    try {
        const players = [await sheet(a), await sheet(a), await sheet(a)];
        const resting = await sheet(a, undefined, { injuryGames: 2 });
        const rows = await a.dreemyrp_sheets.findMany();
        const view = (id: string) => {
            const r = rows.find((x) => x.discordId === id)!;
            return { id: r.uuid, discordId: id, position: "mc", dice: emptyDice(12), fintas: 3, skillId: null, trained: [] };
        };
        const edition = await a.dreemycompetitions_editions.create({ data: { guildId: "g", name: "Liga", season: "2026", format: "league", status: "open", channelId: "c", createdBy: "audit" } });
        const home = await a.dreemycompetitions_participants.create({ data: { editionId: edition.uuid, teamKey: "h", name: "Casa", seed: 1 } });
        const away = await a.dreemycompetitions_participants.create({ data: { editionId: edition.uuid, teamKey: "a", name: "Fora", seed: 2 } });
        const lineup = { home: { sheets: players.map(view), captain: players[0], players, resting: [{ sheetId: rows.find((x) => x.discordId === resting)!.uuid, games: 2 }], ready: true, clubId: null } };
        const fx = await a.dreemycompetitions_fixtures.create({ data: { editionId: edition.uuid, stage: 0, round: 1, tieId: "t", homeId: home.uuid, awayId: away.uuid, status: "live", lineup: lineup as never } });
        const settle = (db: typeof a, effects: boolean) =>
            financialTransaction(db, async (tx) => {
                const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fx.uuid } });
                return settleFixture(tx, f as never, { homeGoals: 2, awayGoals: 1 }, "system", "auditoria", effects);
            });
        const first = await Promise.allSettled([settle(a, true), settle(b, true), settle(a, true), settle(b, true)]);
        await settle(a, true); // "reinício": o mesmo jogo é liquidado de novo
        await settle(a, false); // correção da staff
        const after = await a.dreemyrp_sheets.findMany();
        const xp = players.map((id) => after.find((x) => x.discordId === id)!.xp);
        const rest = after.find((x) => x.discordId === resting)!;
        const receipts = await a.dreemyeconomy_ledger.groupBy({ by: ["kind"], where: { kind: { startsWith: "competition." } }, _count: true });
        const results = await a.dreemycompetitions_results.count({ where: { fixtureId: fx.uuid } });
        const f = await a.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fx.uuid } });
        record(
            "S1.1",
            "liquidação concorrente (4×), repetida após reinício e corrigida pela staff concede XP e recuperação uma única vez",
            xp.every((x) => x === 1) && rest.injuryGames === 1 && receipts.find((r) => r.kind === "competition.xp")?._count === 3 && receipts.find((r) => r.kind === "competition.recovery")?._count === 1,
            `concorrentes ok=${first.filter((r) => r.status === "fulfilled").length}/4 · xp=${xp.join(",")} · lesão do reserva 2→${rest.injuryGames} · recibos=${JSON.stringify(receipts.map((r) => [r.kind, r._count]))} · revisões do resultado=${results} (fixture.revision=${f.revision})`,
        );
    } finally {
        await env.drop();
    }
    finish("settlement");
    process.exit(process.exitCode ?? 0);
}
main().catch((e) => {
    console.error("ERRO FATAL", e);
    process.exit(1);
});
