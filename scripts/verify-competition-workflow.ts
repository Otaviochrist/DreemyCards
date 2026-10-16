import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PermissionsBitField, PermissionFlagsBits, type ButtonInteraction, type ModalSubmitInteraction } from "discord.js";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { createEdition, publish, addParticipant } from "../src/competitions/service";
import {
    wizardData,
    saveSetup,
    prepareWizardAction,
    confirmWizardAction,
    setFinalOrder,
    batchGames,
    type WizardAction,
} from "../src/competitions/workflow";
import { workflowOf, signature } from "../src/competitions/workflowState";
import { setLineup } from "../src/competitions/live";
import { emptyDice } from "../src/rp/types";
import { json } from "../src/competitions/config";
import { openSeason, closeSeason, initializeClubs } from "../src/economy/clubs";
import { renderWizard, wizardHome, handleCompetitionWizard, WIZARD_PREFIX } from "../src/controllers/competitionWizard";
import type DreemyClient from "../src/client";
import { standings } from "../src/competitions/standings";

// Exige banco de teste explícito. Cria schema isolado e o remove ao terminar.
async function main() {
    if (!process.env.COMPETITION_TEST_DATABASE_URL) throw new Error("Informe COMPETITION_TEST_DATABASE_URL de um PostgreSQL de teste.");
    const url = new URL(process.env.COMPETITION_TEST_DATABASE_URL);
    const schema = `competition_verify_${randomUUID().replaceAll("-", "")}`;
    url.searchParams.set("schema", schema);
    const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    const scratch = mkdtempSync(path.join(tmpdir(), "competition-schema-"));
    const oldSchema = readFileSync("prisma/schema.prisma", "utf8")
        .replace(/model dreemyeconomy_salary_awards \{[\s\S]*?\n\}/, "")
        .replace(/^\s*workflow Json @default\("\{\}"\)\s*$/m, "");
    writeFileSync(path.join(scratch, "schema.prisma"), oldSchema);
    const push = spawnSync(
        process.execPath,
        ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", "--schema", path.join(scratch, "schema.prisma")],
        {
            env: { ...process.env, DATABASE_URL: url.toString() },
            encoding: "utf8",
        },
    );
    assert.equal(push.status, 0, push.stderr);
    const staff = { id: "100000000000000001", guildId: "100000000000000002", staff: true };
    let checks = 0;
    const pass = (name: string) => {
        checks++;
        console.log(`OK ${checks} · ${name}`);
    };
    try {
        await db.dreemyeconomy_wallets.create({ data: { discordId: "preservar", balance: 12345n } });
        for (let repeat = 0; repeat < 2; repeat++) {
            const prepared = spawnSync(process.execPath, ["scripts/prepare-competition-wizard.cjs"], {
                env: { ...process.env, DATABASE_URL: url.toString(), DATABASE_DIRECT_URL: url.toString() },
                encoding: "utf8",
            });
            assert.equal(prepared.status, 0, prepared.stderr);
        }
        assert.equal((await db.dreemyeconomy_wallets.findUniqueOrThrow({ where: { discordId: "preservar" } })).balance, 12345n);
        pass("preparação aditiva sobre schema anterior é repetível e preserva saldo existente");
        await initializeClubs(db);
        const e = await createEdition(db, staff, {
            name: "Brasileirão",
            season: "2026",
            format: "league",
            preset: "brasileirao",
            channelId: "100000000000000003",
        });
        const data = () => wizardData(db, staff, e.uuid);
        const run = async (action: WizardAction) => {
            const p = await prepareWizardAction(db, staff, e.uuid, (await data()).fingerprint, action);
            await confirmWizardAction(db, staff, p.token);
            return p;
        };
        await assert.rejects(publish(db, staff, e.uuid), /etapa/);
        pass("publicação bloqueada sem revisão das etapas");
        const stale = (await data()).fingerprint;
        for (const step of ["clubes", "regras", "vagas", "premios"] as const) {
            const d = await data();
            const patch =
                step === "vagas"
                    ? {
                          zones: [
                              {
                                  id: "top",
                                  name: "Vaga futura",
                                  color: "#00AA00",
                                  from: 1,
                                  to: 2,
                                  destination: { kind: "competition" as const, name: "Copa futura" },
                              },
                          ],
                      }
                    : step === "premios"
                      ? {
                            prizes: Array.from({ length: 20 }, (_, i) => ({
                                position: i + 1,
                                amount: String(1000 - i * 10),
                                salary: i < 2 ? "100" : "0",
                            })),
                        }
                      : undefined;
            await saveSetup(db, staff, e.uuid, d.fingerprint, step, patch, undefined, true);
        }
        await assert.rejects(saveSetup(db, staff, e.uuid, stale, "clubes", undefined, undefined, true), /mudou/);
        pass("progresso persistente e edição antiga rejeitada sem sobrescrever");
        const pub = await prepareWizardAction(db, staff, e.uuid, (await data()).fingerprint, { type: "publish" });
        await assert.rejects(confirmWizardAction(db, { ...staff, id: "outro" }, pub.token), /usuário/);
        await assert.rejects(confirmWizardAction(db, { ...staff, guildId: "outro" }, pub.token), /servidor/);
        await confirmWizardAction(db, staff, pub.token);
        await confirmWizardAction(db, staff, pub.token);
        assert.equal((await data()).games.length, 380);
        assert.equal((await data()).workflow.activeRound, 0);
        pass("publicação de 380 jogos; confirmação vinculada ao autor/servidor e repetição idempotente");
        let d = await data();
        const first = d.games.find((g) => g.round === 1)!;
        const humanTeams = [first.homeId, first.awayId];
        const humanIds = ["100000000000000011", "100000000000000012"];
        for (let i = 0; i < 2; i++) {
            const team = d.teams.find((t) => t.uuid === humanTeams[i])!;
            await db.dreemyrp_clubs.update({ where: { uuid: team.clubId! }, data: { ownerId: humanIds[i] } });
            const sheet = await db.dreemyrp_sheets.create({
                data: { discordId: humanIds[i], position: "ca", dice: json(emptyDice()), fintas: 3, trained: [] },
            });
            await db.dreemyrp_members.create({
                data: { clubId: team.clubId!, sheetId: sheet.uuid, discordId: humanIds[i], role: "owner" },
            });
        }
        await assert.rejects(setLineup(db, staff.guildId, humanIds[0], first.uuid, [humanIds[0]], true), /rodada/);
        pass("início de partida futura bloqueado inclusive pelo serviço");
        await run({ type: "open" });
        d = await data();
        assert.equal(batchGames(d).length, 9);
        await assert.rejects(prepareWizardAction(db, staff, e.uuid, d.fingerprint, { type: "finish" }), /Resolva/);
        const batch = await run({ type: "batch" });
        assert.equal((await db.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: first.uuid } })).status, "scheduled");
        await run({ type: "finish" });
        await run({ type: "open" });
        pass("simulação em lote exclui clubes humanos offline e humano×humano pode atrasar uma rodada");
        d = await data();
        const second = d.games.find((g) => g.round === 2 && [g.homeId, g.awayId].includes(humanTeams[0]))!;
        const side = second.homeId === humanTeams[0] ? "home" : "away";
        await setLineup(db, staff.guildId, staff.id, second.uuid, [humanIds[0]], true, { staff: true, side });
        assert.equal((await db.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: second.uuid } })).status, "live");
        await assert
            .rejects(
                setLineup(db, staff.guildId, staff.id, first.uuid, [humanIds[0]], true, { staff: true, side: "home" }),
                /outra partida/,
            )
            .catch(async () => {
                // Primeira confirmação só prepara lobby; o conflito precisa ser rejeitado quando o outro lado confirma.
                await assert.rejects(
                    setLineup(db, staff.guildId, staff.id, first.uuid, [humanIds[1]], true, { staff: true, side: "away" }),
                    /outra partida/,
                );
            });
        pass("staff substitui capitão; rodada atual antes da atrasada; um jogo ativo por humano");
        await assert.rejects(
            prepareWizardAction(db, staff, e.uuid, (await data()).fingerprint, {
                type: "simulate",
                fixtureId: second.uuid,
                reason: "teste",
                interrupt: false,
            }),
            /Interromper/,
        );
        const interruption = await prepareWizardAction(db, staff, e.uuid, (await data()).fingerprint, {
            type: "simulate",
            fixtureId: second.uuid,
            reason: "Prévia antes de novo lance",
            interrupt: true,
        });
        const liveRow = await db.dreemyrp_street_matches.findUniqueOrThrow({ where: { competitionFixtureId: second.uuid } });
        const state = liveRow.state as unknown as Record<string, unknown>;
        await db.dreemyrp_street_matches.update({
            where: { uuid: liveRow.uuid },
            data: { state: json({ ...state, lastActionAt: Date.now() + 10000 }) },
        });
        await assert.rejects(confirmWizardAction(db, staff, interruption.token), /partida avançou/);
        await run({ type: "simulate", fixtureId: second.uuid, reason: "Substituição confirmada", interrupt: true });
        pass("partida ativa exige interrupção explícita e motivo");
        d = await data();
        for (const g of d.games.filter((g) => g.round === 2 && !["done", "wo"].includes(g.status)))
            await run({ type: "simulate", fixtureId: g.uuid, reason: "teste rodada 2", interrupt: false });
        await assert.rejects(prepareWizardAction(db, staff, e.uuid, (await data()).fingerprint, { type: "finish" }), /Resolva/);
        await run({ type: "simulate", fixtureId: first.uuid, reason: "Resolvendo atraso", interrupt: false });
        await run({ type: "finish" });
        pass("pendência da 1 impede concluir a 2 e abrir a 3 até resolução");
        for (let round = 3; round <= 38; round++) {
            await run({ type: "open" });
            const batchData = await data();
            if (batchGames(batchData).length) await run({ type: "batch" });
            const current = (await data()).games.filter((g) => g.round === round && !["done", "wo"].includes(g.status));
            for (const g of current)
                await run({ type: "simulate", fixtureId: g.uuid, reason: "Simulação individual autorizada", interrupt: false });
            await run({ type: "finish" });
        }
        d = await data();
        assert.equal(d.games.filter((g) => ["done", "wo"].includes(g.status)).length, 380);
        assert.equal((await db.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: humanIds[0] } })).xp, 0);
        assert.equal(await db.dreemyeconomy_ledger.count({ where: { kind: "competition.xp" } }), 0);
        pass("38 rodadas completas; simulações não concedem XP nem efeitos individuais");
        for (const team of d.teams) await setFinalOrder(db, staff, e.uuid, (await data()).fingerprint, team.uuid);
        const before = new Map((await data()).budgets.map((b) => [b.clubName, b.transferBalance]));
        const close = await prepareWizardAction(db, staff, e.uuid, (await data()).fingerprint, { type: "close" });
        await Promise.all([confirmWizardAction(db, staff, close.token), confirmWizardAction(db, staff, close.token)]);
        d = await data();
        assert.equal(d.edition.status, "closed");
        assert.equal(d.payments.filter((l) => l.kind === "competition.prize").length, 20);
        assert.equal(d.awards.filter((a) => a.status === "pending").length, 2);
        assert.equal(
            d.budgets.reduce((sum, b) => sum + b.transferBalance - before.get(b.clubName)!, 0n),
            Array.from({ length: 20 }, (_, i) => BigInt(1000 - i * 10)).reduce((a, b) => a + b, 0n),
        );
        pass("encerramento concorrente paga uma vez aos 20 clubes, inclusive bots, e reserva salário");
        const capBefore = new Map(d.budgets.map((b) => [b.clubName, b.weeklyWageCap]));
        const season = await openSeason(db, staff.id, "Temporada financeira seguinte");
        d = await data();
        for (const award of d.awards)
            assert.equal(
                d.budgets.find((b) => b.clubName === award.clubName)!.weeklyWageCap,
                capBefore.get(award.clubName)! + award.amount,
            );
        await closeSeason(db, staff.id, season.uuid);
        d = await data();
        for (const b of d.budgets) assert.equal(b.weeklyWageCap, capBefore.get(b.clubName));
        assert(d.awards.every((a) => a.status === "expired"));
        pass("bônus salarial ativa uma vez na próxima temporada e expira preservando teto base");
        const old = d.games[0];
        await run({
            type: "result",
            fixtureId: old.uuid,
            reason: "Revisão de teste",
            result: { homeGoals: 4, awayGoals: 0 },
            special: true,
            interrupt: false,
        });
        assert.equal((await data()).edition.status, "review");
        const reconcile = await run({ type: "reconcile" });
        assert.equal((await data()).edition.status, "closed");
        assert.equal(await db.dreemyeconomy_ledger.count({ where: { kind: "competition.prize" } }), 20);
        pass("correção pós-encerramento separa revisão do ajuste financeiro e não repete prêmios");
        const mini = await createEdition(db, staff, {
            name: "Teste de revisão salarial",
            season: "2026",
            format: "league",
            channelId: "100000000000000003",
        });
        const botTeams = (await data()).teams.filter((t) => !humanTeams.includes(t.uuid)).slice(0, 2);
        for (const t of botTeams) await addParticipant(db, staff, mini.uuid, t.name, 1);
        const miniData = () => wizardData(db, staff, mini.uuid);
        const miniRun = async (action: WizardAction) => {
            const p = await prepareWizardAction(db, staff, mini.uuid, (await miniData()).fingerprint, action);
            await confirmWizardAction(db, staff, p.token);
            return p;
        };
        for (const step of ["clubes", "regras", "vagas", "premios"] as const)
            await saveSetup(
                db,
                staff,
                mini.uuid,
                (await miniData()).fingerprint,
                step,
                step === "premios" ? { prizes: [{ position: 1, amount: "100", salary: "10" }] } : undefined,
                undefined,
                true,
            );
        await miniRun({ type: "publish" });
        await miniRun({ type: "open" });
        const miniFixture = (await miniData()).games[0];
        await miniRun({
            type: "result",
            fixtureId: miniFixture.uuid,
            result: { homeGoals: 1, awayGoals: 0 },
            reason: "Resultado para verificar conciliação",
            special: false,
            interrupt: false,
        });
        await miniRun({ type: "finish" });
        await miniRun({ type: "close" });
        const originalWinner = (await miniData()).teams.find((t) => t.uuid === miniFixture.homeId)!;
        const nextWinner = (await miniData()).teams.find((t) => t.uuid === miniFixture.awayId)!;
        const budgetBefore = new Map((await miniData()).budgets.map((b) => [b.clubName, b.weeklyWageCap]));
        const activeSeason = await openSeason(db, staff.id, "Temporada de revisão ativa");
        await miniRun({
            type: "result",
            fixtureId: miniFixture.uuid,
            result: { homeGoals: 0, awayGoals: 1 },
            reason: "Correção para testar diferença financeira",
            special: true,
            interrupt: false,
        });
        const planned = await prepareWizardAction(db, staff, mini.uuid, (await miniData()).fingerprint, { type: "reconcile" });
        const winnerBudget = (await miniData()).budgets.find((b) => b.clubName === originalWinner.name)!;
        const contract = await db.dreemyeconomy_contracts.create({
            data: {
                seasonId: activeSeason.uuid,
                clubId: originalWinner.clubId!,
                discordId: "100000000000000099",
                weeklySalary: winnerBudget.weeklyWageCap,
            },
        });
        await assert.rejects(confirmWizardAction(db, staff, planned.token), /contratos ativos/);
        assert.equal((await miniData()).edition.status, "review");
        await db.dreemyeconomy_contracts.update({ where: { uuid: contract.uuid }, data: { endedAt: new Date() } });
        await confirmWizardAction(db, staff, planned.token);
        await confirmWizardAction(db, staff, planned.token);
        const reconciled = await miniData();
        assert.equal(
            reconciled.budgets.find((b) => b.clubName === originalWinner.name)!.weeklyWageCap,
            budgetBefore.get(originalWinner.name),
        );
        assert.equal(
            reconciled.budgets.find((b) => b.clubName === nextWinner.name)!.weeklyWageCap,
            budgetBefore.get(nextWinner.name)! + 10n,
        );
        assert.equal(
            reconciled.payments
                .filter((l) => (l.details as { editionId?: string }).editionId === mini.uuid)
                .reduce((sum, l) => sum + l.amount, 0n),
            100n,
        );
        await closeSeason(db, staff.id, activeSeason.uuid);
        for (const b of (await miniData()).budgets) assert.equal(b.weeklyWageCap, budgetBefore.get(b.clubName));
        pass("conciliação salarial ativa respeita contratos, redistribui só diferenças e expira sem alterar o teto base");
        const publicMessages = await db.dreemycompetitions_outbox.findMany();
        assert(!JSON.stringify(publicMessages).includes("Revisão de teste"));
        assert(!JSON.stringify(publicMessages).includes("Correção para testar diferença financeira"));
        pass("motivos administrativos ficam no histórico privado e não vazam nos avisos públicos");
        const client = { prisma: db } as unknown as DreemyClient;
        for (const screen of [await wizardHome(client, staff.guildId), await renderWizard(client, staff, e.uuid)]) {
            for (const row of screen.components ?? []) {
                const wire = "toJSON" in row ? row.toJSON() : row;
                assert("components" in wire);
                for (const component of wire.components) if ("custom_id" in component) assert(component.custom_id.length <= 100);
            }
            assert((screen.components?.length ?? 0) <= 5);
        }
        assert.equal(
            signature(workflowOf((await db.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: e.uuid } })).workflow)),
            signature((await data()).workflow),
        );
        assert(standings((await data()).teams, (await data()).games, (await data()).config).every((r) => r.played === 38));
        pass("telas serializam dentro dos limites Discord; progresso e classificação persistem no banco");
        process.env.DISCORD_GUILD_ID = staff.guildId;
        const uiEdition = await createEdition(db, staff, {
            name: "Brasileirão",
            season: "2027",
            format: "league",
            preset: "brasileirao",
            channelId: "100000000000000003",
        });
        let wire: Record<string, unknown> = {};
        const component = (customId: string, values?: string[], fields?: unknown) => ({
            customId,
            guildId: staff.guildId,
            user: { id: staff.id },
            memberPermissions: new PermissionsBitField(PermissionFlagsBits.Administrator),
            deferred: false,
            replied: false,
            values,
            fields,
            isModalSubmit: () => Boolean(fields),
            isStringSelectMenu: () => Boolean(values),
            isButton: () => !values && !fields,
            async deferUpdate() {
                this.deferred = true;
            },
            async deferReply() {
                this.deferred = true;
            },
            async editReply(value: Record<string, unknown>) {
                wire = value;
            },
            async reply(value: Record<string, unknown>) {
                wire = value;
            },
            async showModal(value: { toJSON(): unknown }) {
                wire = value.toJSON() as Record<string, unknown>;
            },
        });
        let uiData = await wizardData(db, staff, uiEdition.uuid);
        const modalClick = component(`${WIZARD_PREFIX}strength:${uiEdition.uuid}:-:${uiData.fingerprint}`, [uiData.teams[0].uuid]);
        await handleCompetitionWizard(client, modalClick as unknown as ButtonInteraction);
        assert.equal(wire.title, "Força do clube");
        assert(String(wire.custom_id).length <= 100);
        const submit = component(String(wire.custom_id), undefined, { getStringSelectValues: () => ["4"] });
        await handleCompetitionWizard(client, submit as unknown as ModalSubmitInteraction);
        assert.equal((await db.dreemycompetitions_participants.findUniqueOrThrow({ where: { uuid: uiData.teams[0].uuid } })).npcConst, 4);
        uiData = await wizardData(db, staff, uiEdition.uuid);
        await handleCompetitionWizard(
            client,
            component(`${WIZARD_PREFIX}stepdone:${uiEdition.uuid}:clubes:${uiData.fingerprint}`) as unknown as ButtonInteraction,
        );
        const resumed = await renderWizard({ prisma: db } as unknown as DreemyClient, staff, uiEdition.uuid);
        assert(String(JSON.stringify(resumed.embeds)).includes("Regras e desempates"));
        pass("menu→modal→salvar→continuar funciona no controlador e retoma a etapa com outro cliente");
        assert(batch.summary.length > 0 && reconcile.summary.length > 0);
        console.log(JSON.stringify({ checks, fixtures: 380, rounds: 38, isolated: true }));
    } finally {
        await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
        await db.$disconnect();
        rmSync(scratch, { recursive: true, force: true });
    }
}
main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
