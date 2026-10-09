import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import type DreemyClient from "../src/client";
import { nextPayrollDate, WEEK_MS } from "../src/config/clubEconomy";
import { acceptOffer, claimClub, closeSeason, openSeason, processPayroll, proposeContract, setTransferWindow } from "../src/economy/clubs";
import { financialTransaction, initializeWallets, moveWallet, walletBalance } from "../src/economy/wallet";
import { awardCards, buyPlayer, sellPlayer } from "../src/controllers/economyManager";

/** Integração real em schema aleatório descartável; não lê/escreve tabelas da economia ativa. */
async function main() {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL obrigatório.");
    const schema = `economy_verify_${randomUUID().replaceAll("-", "")}`;
    const url = new URL(process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL);
    if (url.hostname.endsWith(".neon.tech")) url.hostname = url.hostname.replace("-pooler.", ".");
    url.searchParams.set("schema", schema);
    const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    try {
        const push = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], {
            env: { ...process.env, DATABASE_URL: url.toString() },
            encoding: "utf8",
        });
        assert.equal(push.status, 0, "Não foi possível preparar o schema isolado de verificação.");
        const legacyId = "100000000000000001";
        await db.dreemycards_users.create({
            data: {
                id: legacyId,
                timeName: "Legado",
                timeSigla: "LEG",
                money: 1_877_700_000n,
                elenco: [],
                vantages: {},
                functionalities: {},
            },
        });
        await initializeWallets(db);
        await initializeWallets(db);
        const initial = await db.dreemyeconomy_wallets.findUniqueOrThrow({ where: { discordId: legacyId } });
        assert.equal(initial.balance, 10_000n);
        assert.equal(initial.legacyMoney, 1_877_700_000n);
        assert.equal(await db.dreemyeconomy_ledger.count({ where: { sourceKey: `starter:${legacyId}` } }), 1);
        const withdrawals = await Promise.allSettled(
            [1, 2].map(() => financialTransaction(db, (tx) => moveWallet(tx, legacyId, -9_000n, "verify.withdraw"))),
        );
        assert.equal(withdrawals.filter((x) => x.status === "fulfilled").length, 1);
        assert.equal(await walletBalance(db, legacyId), 1_000n);
        const client = { prisma: db } as unknown as DreemyClient;
        assert.deepEqual(await buyPlayer(client, legacyId, "verify_card", 400), { ok: true });
        assert.deepEqual(await sellPlayer(client, legacyId, "verify_card", 4), { ok: true });
        await awardCards(
            client,
            legacyId,
            [
                { id: "pack_card", resaleValue: 5 },
                { id: "pack_card", resaleValue: 5 },
            ],
            100,
        );
        assert.equal(await walletBalance(db, legacyId), 509n);
        assert.equal((await db.dreemycards_users.findUniqueOrThrow({ where: { id: legacyId } })).money, 1_877_700_000n);

        const ownerA = "100000000000000002",
            ownerB = "100000000000000003",
            player = "100000000000000004";
        const others = ["100000000000000005", "100000000000000006"];
        for (const discordId of [ownerA, ownerB, player, ...others])
            await db.dreemyrp_sheets.create({
                data: {
                    discordId,
                    position: "mc",
                    dice: {},
                    fintas: 3,
                    trained: [],
                },
            });
        const a = await claimClub(db, ownerA, "Flamengo");
        const b = await claimClub(db, ownerB, "Mirassol");
        const season = await openSeason(db, ownerA, "Verificação isolada");
        await assert.rejects(proposeContract(db, ownerA, ownerA, 24_001n), /40%/);
        const ownerOffer = await proposeContract(db, ownerA, ownerA, 20_000n);
        await acceptOffer(db, ownerA, ownerOffer.uuid);
        const playerOffer = await proposeContract(db, ownerA, player, 10_000n);
        await assert.rejects(acceptOffer(db, ownerB, playerOffer.uuid), /Apenas/);
        await acceptOffer(db, player, playerOffer.uuid);

        const offers = await Promise.all(others.map((id) => proposeContract(db, ownerA, id, 25_000n)));
        const accepts = await Promise.allSettled(offers.map((o, i) => acceptOffer(db, others[i], o.uuid)));
        assert.equal(accepts.filter((x) => x.status === "fulfilled").length, 1, "Duas contratações concorrentes não podem superar teto.");
        const committed = await db.dreemyeconomy_contracts.aggregate({
            where: { clubId: a.uuid, endedAt: null },
            _sum: { weeklySalary: true },
        });
        assert.equal(committed._sum.weeklySalary, 55_000n);

        const nextMonday = nextPayrollDate(new Date());
        const pastTick = new Date(nextMonday.getTime() - 2 * WEEK_MS);
        const began = new Date(pastTick.getTime() - WEEK_MS);
        await db.dreemyeconomy_seasons.update({ where: { uuid: season.uuid }, data: { openedAt: began, nextPayrollAt: pastTick } });
        await db.dreemyeconomy_contracts.updateMany({ where: { discordId: { in: [ownerA, player] } }, data: { startedAt: began } });
        await db.dreemyrp_members.updateMany({ where: { discordId: { in: [ownerA, player] } }, data: { joinedAt: began } });
        await assert.rejects(proposeContract(db, ownerB, player, 5_000n, 100_000n), /janela/);
        await setTransferWindow(db, ownerA, true);
        const transfer = await proposeContract(db, ownerB, player, 5_000n, 100_000n);
        await acceptOffer(db, ownerA, transfer.uuid);
        assert.equal((await db.dreemyeconomy_clubs.findUnique({ where: { clubName: "Mirassol" } }))?.transferBalance, 300_000n);
        await acceptOffer(db, player, transfer.uuid);
        await assert.rejects(acceptOffer(db, player, transfer.uuid), /encerrada/);
        const budgetA = await db.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName: "Flamengo" } });
        const budgetB = await db.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName: "Mirassol" } });
        assert.equal(budgetA.transferBalance, 1_080_000n);
        assert.equal(budgetA.expenseReserve, 20_000n);
        assert.equal(budgetB.transferBalance, 200_000n);
        assert.equal((await db.dreemyrp_members.findFirstOrThrow({ where: { discordId: player, leftAt: null } })).clubId, b.uuid);

        // Recupera duas semanas antigas com salário/clube anteriores à transferência.
        assert.equal(await processPayroll(db), 2);
        assert.equal(await walletBalance(db, ownerA), 50_000n);
        assert.equal(await walletBalance(db, player), 30_000n);
        assert.equal(await processPayroll(db), 0);
        assert.equal(await db.dreemyeconomy_ledger.count({ where: { kind: "salary", account: `user:${player}` } }), 2);
        await closeSeason(db, ownerA, season.uuid);
        assert.equal(await processPayroll(db, new Date(nextMonday.getTime() + WEEK_MS)), 0);
        assert.equal(await db.dreemyeconomy_contracts.count({ where: { endedAt: null } }), 0);
        assert.equal((await db.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName: "Flamengo" } })).expenseReserve, 0n);

        // Reassumir clube vago não repete orçamento; a chave pertence ao clube real.
        await db.dreemyrp_members.updateMany({ where: { clubId: b.uuid, leftAt: null }, data: { leftAt: new Date() } });
        await db.dreemyrp_clubs.update({ where: { uuid: b.uuid }, data: { ownerId: "" } });
        await claimClub(db, ownerB, "Mirassol");
        assert.equal((await db.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName: "Mirassol" } })).transferBalance, 200_000n);
        assert.equal(await db.dreemyeconomy_ledger.count({ where: { sourceKey: "club.initial:Mirassol" } }), 1);
        console.log(
            "Integração econômica aprovada: carteira, concorrência, cartas, contratos, três aceites, reserva anual, folha histórica, reinício e orçamento único.",
        );
    } finally {
        await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await db.$disconnect();
    }
}
main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Falha na verificação econômica.");
    process.exitCode = 1;
});
