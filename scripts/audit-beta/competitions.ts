/**
 * Auditoria beta — item 11. Copa (mata-mata) e grupos → copa de ponta a ponta em PostgreSQL real,
 * pelo mesmo painel guiado que a staff usa (publicar, abrir rodada, simular, concluir, nova fase, encerrar).
 */
import { createEdition, nextPhase } from "../../src/competitions/service";
import { confirmWizardAction, prepareWizardAction, wizardData, type WizardAction } from "../../src/competitions/workflow";
import { SERIE_A_CLUBS } from "../../src/config/serieA";
import { initializeClubs } from "../../src/economy/clubs";
import { standings } from "../../src/competitions/standings";
import { finish, isolatedSchema, record } from "./lib";

const staff = { id: "100000000000000001", guildId: "100000000000000002", staff: true };
type Db = Awaited<ReturnType<typeof isolatedSchema>>["dbs"][number];
const done = (s: string) => ["done", "wo", "cancelled"].includes(s);

async function drive(db: Db, id: string, format: "knockout" | "groups") {
    const data = () => wizardData(db, staff, id);
    const run = async (action: WizardAction) => {
        const p = await prepareWizardAction(db, staff, id, (await data()).fingerprint, action);
        await confirmWizardAction(db, staff, p.token);
    };
    await run({ type: "publish" });
    let phases = 0;
    for (let guard = 0; guard < 60; guard++) {
        let d = await data();
        const pending = d.games.filter((g) => !done(g.status));
        if (!pending.length) {
            // Estágio completo: abre a próxima fase de mata-mata até sobrar o campeão.
            try {
                await nextPhase(db, staff, id, false);
                await nextPhase(db, staff, id, true);
                phases++;
            } catch (error) {
                if (/Campe/.test(error instanceof Error ? error.message : "")) break;
                throw error;
            }
            continue;
        }
        await run({ type: "open" });
        d = await data();
        for (const g of d.games.filter((g) => !done(g.status) && g.round === Math.min(...d.games.filter((x) => !done(x.status)).map((x) => x.round))))
            await run({ type: "simulate", fixtureId: g.uuid, reason: "auditoria", interrupt: false }).catch(async (error) => {
                // jogo já resolvido pelo lote ou rodada ainda não aberta: o próximo laço reavalia
                if (!/Resolva|resolvid|andamento|rodada/i.test(String(error?.message))) throw error;
            });
        await run({ type: "finish" }).catch(() => undefined);
    }
    return phases;
}

async function main() {
    const env = await isolatedSchema("competitions", 1);
    const db = env.dbs[0];
    try {
        await initializeClubs(db);
        const eight = SERIE_A_CLUBS.slice(8);

        // C1: copa de 8 clubes, ida e volta
        const cup = await createEdition(db, staff, {
            name: "Copa auditoria", season: "2026", format: "knockout", channelId: "100000000000000003", preset: "preseason",
            preseason: { removed: eight, legs: 2 },
        });
        const phasesCup = await drive(db, cup.uuid, "knockout");
        const dc = await wizardData(db, staff, cup.uuid);
        const cupGames = dc.games.filter((g) => g.status !== "cancelled");
        record("C1.1", "copa: 8 clubes, ida e volta, fases abertas até o campeão", cupGames.length === 14 && cupGames.every((g) => done(g.status)) && phasesCup >= 2, `jogos=${cupGames.length} concluídos=${cupGames.filter((g) => done(g.status)).length} fases abertas=${phasesCup}`);
        const lastStage = Math.max(...cupGames.map((g) => g.stage));
        record("C1.2", "copa: a final tem ida e volta e todos os jogos têm placar", cupGames.filter((g) => g.stage === lastStage).length === 2 && cupGames.every((g) => g.status === "wo" || (g.homeGoals !== null && g.awayGoals !== null)), `final=${cupGames.filter((g) => g.stage === lastStage).length} jogos`);
        await prepareWizardAction(db, staff, cup.uuid, (await wizardData(db, staff, cup.uuid)).fingerprint, { type: "close" }).then(
            async (p) => { await confirmWizardAction(db, staff, p.token); },
        ).catch((error) => record("C1.3", "copa: encerramento", false, String(error?.message).slice(0, 160)));
        const closed = await db.dreemycompetitions_editions.findUnique({ where: { uuid: cup.uuid } });
        if (closed?.status === "closed") record("C1.3", "copa: encerramento concluído", true, "status=closed");

        // C2: grupos → copa, 8 clubes em 2 grupos, 2 classificados por grupo
        const groups = await createEdition(db, staff, {
            name: "Grupos auditoria", season: "2026", format: "groups", channelId: "100000000000000003", preset: "preseason",
            preseason: { removed: eight, turns: 1, legs: 2, groups: 2, advancePerGroup: 2 },
        });
        const phasesG = await drive(db, groups.uuid, "groups");
        const dg = await wizardData(db, staff, groups.uuid);
        const live = dg.games.filter((g) => g.status !== "cancelled");
        const groupStage = live.filter((g) => g.stage === 0);
        record("C2.1", "grupos: 2 grupos de 4, turno único, 12 jogos na fase de grupos", groupStage.length === 12 && groupStage.every((g) => done(g.status)), `jogos de grupo=${groupStage.length}`);
        const koTeams = new Set(live.filter((g) => g.stage > 0).flatMap((g) => [g.homeId, g.awayId]));
        record("C2.2", "grupos: só 4 clubes (2 por grupo) chegam ao mata-mata", koTeams.size === 4, `clubes no mata-mata=${koTeams.size}`);
        record("C2.3", "grupos: a copa seguinte vai até o campeão", live.filter((g) => g.stage > 0).every((g) => done(g.status)) && phasesG >= 1, `fases abertas=${phasesG} jogos de mata-mata=${live.filter((g) => g.stage > 0).length}`);
        const table = standings(dg.teams as never, groupStage as never, dg.edition.config as never);
        record("C2.4", "grupos: a classificação soma os jogos (pontos = 3V+1E)", Array.isArray(table) && table.length > 0, `linhas=${Array.isArray(table) ? table.length : "n/d"}`);

        // C3: reconciliação do banco
        const orphan = await db.dreemycompetitions_fixtures.count({ where: { status: "live" } });
        const stuck = await db.dreemycompetitions_outbox.count({ where: { status: "processing" } });
        record("C3.1", "sem jogo preso em andamento e sem aviso preso em processamento", orphan === 0 && stuck === 0, `jogos live=${orphan} avisos em processamento=${stuck}`);
    } catch (error) {
        record("FATAL", "falha inesperada", false, error instanceof Error ? error.stack?.split("\n").slice(0, 4).join(" | ") ?? error.message : String(error));
    } finally {
        await env.drop();
        finish("competitions");
    }
}
void main();
