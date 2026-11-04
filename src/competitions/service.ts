import { validatePreseason, type PreseasonSetup } from "../config/preseason";
import { publicationProblems, SETUP_STEPS, workflowOf } from "./workflowState";
import { createHash } from "node:crypto";
import type { PrismaClient, dreemycompetitions_editions as Edition, dreemycompetitions_participants as Participant } from "@prisma/client";
import { SERIE_A_STRENGTH } from "../config/clubStrength";
import { SERIE_A_CLUBS, canonSerieAClub } from "../config/serieA";
import { ensureClubBudget, ensureSerieAClubs } from "../economy/clubs";
import { financialTransaction, ledger, type Tx } from "../economy/wallet";
import {
    configOf,
    DEFAULT_CONFIG,
    httpsUrl,
    isPreseason,
    json,
    requireStaff,
    validateConfig,
    type CompetitionConfig,
    type CompetitionFormat,
    type StaffActor,
} from "./config";
import { knockout, roundRobin, shuffled, type ScheduledGame } from "./schedule";
import { completed, standings, tableGroups } from "./standings";

export async function edition(tx: Tx, id: string, guildId: string): Promise<Edition> {
    const e = await tx.dreemycompetitions_editions.findUnique({ where: { uuid: id } });
    if (!e || e.guildId !== guildId) throw new Error("Competição não encontrada neste servidor.");
    return e;
}
export async function queue(tx: Tx, key: string, channelId: string, payload: unknown): Promise<void> {
    await tx.dreemycompetitions_outbox.upsert({
        where: { sourceKey: key },
        create: { sourceKey: key, channelId, payload: json(payload) },
        update: {},
    });
}
async function log(tx: Tx, actor: StaffActor, e: Edition, action: string, details: unknown = {}) {
    await ledger(tx, `competition.${action}`, `competition:${e.uuid}`, 0n, actor.id, json(details));
}
async function requirePreview(tx: Tx, actor: StaffActor, e: Edition, kind: string, data: unknown, confirm: boolean) {
    const hash = createHash("sha256").update(JSON.stringify(data)).digest("hex"),
        sourceKey = `competition.preview:${e.uuid}:${kind}:${hash}`;
    const exists = await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey } });
    if (confirm && !exists)
        throw new Error("Abra a prévia correspondente antes de confirmar. Os resultados/configurações podem ter mudado.");
    if (!confirm && !exists) await ledger(tx, `competition.${kind}.preview`, `competition:${e.uuid}`, 0n, actor.id, json(data), sourceKey);
}
function draft(e: Edition) {
    if (e.status !== "draft") throw new Error("Participantes e regras estruturais só podem mudar no rascunho.");
}
async function invalidateDraft(tx: Tx, e: Edition) {
    await tx.dreemycompetitions_fixtures.deleteMany({ where: { editionId: e.uuid } });
}
export async function createEdition(
    db: PrismaClient,
    actor: StaffActor,
    data: {
        name: string;
        season: string;
        format: CompetitionFormat;
        channelId: string;
        negotiationChannelId?: string;
        preset?: CompetitionConfig["preset"];
        preseason?: PreseasonSetup;
    },
) {
    requireStaff(actor);
    if (
        !data.name.trim() ||
        data.name.length > 80 ||
        !data.season.trim() ||
        data.season.length > 60 ||
        !["league", "knockout", "groups"].includes(data.format)
    )
        throw new Error("Nome/temporada/formato inválidos.");
    if (data.preset === "brasileirao" && data.format !== "league") throw new Error("O modelo Brasileirão exige formato de liga.");
    const setup = data.preseason;
    if (data.preset === "preseason" && !setup) throw new Error("Configure a Pré-temporada pelo assistente do /admin.");
    const clubs = data.preset === "preseason" && setup ? validatePreseason(data.format, setup) : SERIE_A_CLUBS;
    return financialTransaction(db, async (tx) => {
        const { name, season, format, channelId, negotiationChannelId, preset } = data;
        const config: CompetitionConfig =
            preset === "brasileirao"
                ? { ...DEFAULT_CONFIG, preset, turns: 2 }
                : preset === "preseason" && setup
                  ? {
                        ...DEFAULT_CONFIG,
                        preset,
                        turns: setup.turns ?? 1,
                        legs: setup.legs ?? 1,
                        groups: setup.groups ?? DEFAULT_CONFIG.groups,
                        advancePerGroup: setup.advancePerGroup ?? DEFAULT_CONFIG.advancePerGroup,
                    }
                  : DEFAULT_CONFIG;
        validateConfig(config);
        const e = await tx.dreemycompetitions_editions.create({
            data: {
                name,
                season,
                format,
                channelId,
                negotiationChannelId,
                guildId: actor.guildId,
                createdBy: actor.id,
                config: json(config),
                workflow: json({
                    version: 1,
                    confirmed: preset === "preseason" ? [...SETUP_STEPS] : [],
                    activeRound: 0,
                    closedRound: 0,
                    revision: 0,
                }),
            },
        });
        if (preset === "brasileirao" || preset === "preseason") {
            await ensureSerieAClubs(tx);
            for (let seed = 0; seed < clubs.length; seed++) {
                const name = clubs[seed];
                const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { name } });
                await tx.dreemycompetitions_participants.create({
                    data: {
                        editionId: e.uuid,
                        teamKey: `club:${name}`,
                        name,
                        clubId: club.uuid,
                        npcConst: SERIE_A_STRENGTH[name],
                        seed,
                    },
                });
            }
        }
        await log(tx, actor, e, "create", { preset: preset ?? "custom" });
        return e;
    });
}
export async function registerNpc(db: PrismaClient, actor: StaffActor, name: string, crestUrl: string) {
    requireStaff(actor);
    if (!name.trim() || name.length > 60) throw new Error("Nome do NPC deve ter 1–60 caracteres.");
    if (canonSerieAClub(name))
        throw new Error("Esse clube brasileiro já existe; use-o como participante, sem criar outro NPC com o mesmo nome.");
    return db.dreemycompetitions_npcs.create({ data: { name: name.trim(), crestUrl: httpsUrl(crestUrl), createdBy: actor.id } });
}
export async function configure(db: PrismaClient, actor: StaffActor, id: string, patch: Partial<CompetitionConfig>) {
    requireStaff(actor);
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId),
            c = { ...configOf(e.config), ...patch };
        validateConfig(c);
        if (e.status === "draft") await invalidateDraft(tx, e);
        else if (["open", "review"].includes(e.status)) {
            if (workflowOf(e.workflow).version === 1)
                throw new Error("Regras, vagas e prêmios foram fixados na publicação. Use o gerenciamento guiado.");
            if (Object.keys(patch).some((k) => !["zones", "tieBreakOrder"].includes(k)))
                throw new Error("Após publicar, apenas faixas e desempates podem mudar.");
            if (patch.zones) {
                const structural = (zones: CompetitionConfig["zones"]) =>
                    JSON.stringify(zones.map((z) => ({ id: z.id, from: z.from, to: z.to, destination: z.destination })));
                if (structural(c.zones) !== structural(configOf(e.config).zones)) {
                    if (e.stage > 0 || (await tx.dreemycompetitions_fixtures.count({ where: { editionId: id, stage: { gt: 0 } } })))
                        throw new Error("A próxima fase já foi aberta; as vagas/destinos não podem mudar.");
                    throw new Error("Mudança de vagas requer /campeonato-admin faixas-confirmar, com confirmação explícita.");
                }
            }
        } else throw new Error("Competição encerrada. Use correção especial de resultados/finanças.");
        const updated = await tx.dreemycompetitions_editions.update({ where: { uuid: id }, data: { config: json(c) } });
        await log(tx, actor, e, "configure", patch);
        if (updated.status !== "draft")
            await queue(tx, `table:config:${id}:${updated.updatedAt.toISOString()}`, e.channelId, { type: "table", editionId: id });
        return updated;
    });
}
export async function confirmZones(db: PrismaClient, actor: StaffActor, id: string, zones: CompetitionConfig["zones"], reason: string) {
    requireStaff(actor);
    if (!reason.trim()) throw new Error("Informe motivo da mudança confirmada de vagas.");
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId),
            c = { ...configOf(e.config), zones };
        if (workflowOf(e.workflow).version === 1) throw new Error("Vagas fixadas na publicação.");
        validateConfig(c);
        if (e.status !== "open" || e.stage !== 0)
            throw new Error("Vagas só podem mudar antes da próxima fase e enquanto a edição estiver aberta.");
        const starters = await tx.dreemycompetitions_participants.count({ where: { editionId: id, entryStage: 0 } });
        const tableSize = e.format === "groups" ? starters / c.groups : starters;
        if (zones.some((z) => z.to > tableSize)) throw new Error("Faixa aponta para posição inexistente nesta tabela/grupo.");
        if (e.format === "league" && zones.some((z) => z.destination?.kind === "phase"))
            throw new Error("Liga usa destinos de outra competição/divisão, não fase interna.");
        const updated = await tx.dreemycompetitions_editions.update({ where: { uuid: id }, data: { config: json(c) } });
        await log(tx, actor, e, "zones.confirm", { zones, reason });
        await queue(tx, `zones:${id}:${updated.updatedAt.toISOString()}`, e.channelId, {
            content: `Faixas de **${e.name}** alteradas pela staff. Motivo: ${reason}`,
        });
    });
}
export async function addParticipant(db: PrismaClient, actor: StaffActor, id: string, team: string, npcConst: number, crestUrl?: string) {
    requireStaff(actor);
    if (!Number.isInteger(npcConst) || npcConst < 0 || npcConst > 5) throw new Error("Força NPC: 0–5.");
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        draft(e);
        const count = await tx.dreemycompetitions_participants.count({ where: { editionId: id } });
        let data: { teamKey: string; name: string; clubId?: string; npcId?: string; crestUrl?: string };
        if (team.startsWith("npc:")) {
            const npc = await tx.dreemycompetitions_npcs.findUnique({ where: { uuid: team.slice(4) } });
            if (!npc) throw new Error("NPC não encontrado.");
            if (configOf(e.config).preset === "brasileirao") throw new Error("O Brasileirão usa somente os 20 clubes da Série A.");
            data = { teamKey: team, name: npc.name, npcId: npc.uuid, crestUrl: npc.crestUrl };
        } else {
            const name = canonSerieAClub(team);
            if (!name) throw new Error("Escolha um clube brasileiro atual ou npc:<ID>.");
            const club = await tx.dreemyrp_clubs.upsert({
                where: { name },
                create: { name, ownerId: "", npcConst: SERIE_A_STRENGTH[name as keyof typeof SERIE_A_STRENGTH] },
                update: {},
            });
            data = { teamKey: `club:${name}`, name, clubId: club.uuid, crestUrl: crestUrl ? httpsUrl(crestUrl) : undefined };
        }
        const existing = await tx.dreemycompetitions_participants.findUnique({
            where: { editionId_teamKey: { editionId: id, teamKey: data.teamKey } },
        });
        if (!existing && count >= 20) throw new Error("Máximo de 20 participantes.");
        const row = await tx.dreemycompetitions_participants.upsert({
            where: { editionId_teamKey: { editionId: id, teamKey: data.teamKey } },
            create: { ...data, editionId: id, npcConst, seed: count },
            update: { npcConst, ...(data.crestUrl ? { crestUrl: data.crestUrl } : {}) },
        });
        await invalidateDraft(tx, e);
        await log(tx, actor, e, "participant.add", { team: row.uuid, npcConst });
        return row;
    });
}
export async function removeParticipant(db: PrismaClient, actor: StaffActor, id: string, participantId: string) {
    requireStaff(actor);
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        draft(e);
        if (configOf(e.config).preset === "brasileirao")
            throw new Error("Os 20 participantes do Brasileirão são fixos. Use participante para ajustar a força ou o escudo.");
        await tx.dreemycompetitions_participants.deleteMany({ where: { uuid: participantId, editionId: id } });
        await invalidateDraft(tx, e);
        await log(tx, actor, e, "participant.remove", { participantId });
    });
}
export async function insertSchedule(tx: Tx, e: Edition, stage: number, games: ScheduledGame[], published: boolean) {
    for (const game of games)
        await tx.dreemycompetitions_fixtures.create({
            data: {
                editionId: e.uuid,
                stage,
                round: game.round,
                group: game.group,
                tieId: game.tieId,
                leg: game.leg,
                homeId: game.homeId,
                awayId: game.awayId,
                status: game.bye ? "done" : published ? "scheduled" : "draft",
                homeGoals: game.bye ? 0 : undefined,
                awayGoals: game.bye ? 0 : undefined,
                winnerId: game.bye ? game.homeId : undefined,
                effectsApplied: Boolean(game.bye),
                settledAt: game.bye ? new Date() : undefined,
            },
        });
}
async function prepareDraft(tx: Tx, e: Edition) {
    const config = configOf(e.config);
    validateConfig(config);
    if (e.format === "league" && config.zones.some((z) => z.destination?.kind === "phase"))
        throw new Error("Liga não possui fase interna; use destino de outra competição ou divisão nas faixas.");
    let teams = await tx.dreemycompetitions_participants.findMany({ where: { editionId: e.uuid }, orderBy: { seed: "asc" } });
    if (teams.length < 2 || teams.length > 20) throw new Error("Adicione de 2 a 20 clubes.");
    if (
        e.format === "groups" &&
        (teams.filter((t) => t.entryStage === 0).length % config.groups !== 0 ||
            teams.filter((t) => t.entryStage === 0).length / config.groups < 2 ||
            config.advancePerGroup > teams.filter((t) => t.entryStage === 0).length / config.groups ||
            config.groups * config.advancePerGroup < 2)
    )
        throw new Error("Grupos devem ter igual tamanho, mínimo 2 clubes e vagas válidas (mínimo 2 classificados totais).");
    if (await tx.dreemycompetitions_fixtures.count({ where: { editionId: e.uuid } })) return teams;
    teams = shuffled(teams);
    let groupSeed = 0;
    for (let seed = 0; seed < teams.length; seed++)
        teams[seed] = await tx.dreemycompetitions_participants.update({
            where: { uuid: teams[seed].uuid },
            data: { seed, group: e.format === "groups" && teams[seed].entryStage === 0 ? groupSeed++ % config.groups : 0 },
        });
    const starters = teams.filter((t) => t.entryStage === 0);
    const tableSize = e.format === "groups" ? starters.length / config.groups : starters.length;
    if (config.zones.some((z) => z.to > tableSize)) throw new Error("Uma faixa aponta para posição inexistente na tabela/grupo.");
    if (e.format === "league" && config.prizes.some((p) => p.position > starters.length))
        throw new Error("Prêmio aponta para posição inexistente.");
    if (starters.length < 2) throw new Error("São necessários pelo menos 2 participantes na fase inicial.");
    const games = e.format === "knockout" ? knockout(starters, config.legs) : roundRobin(starters, config.turns);
    await insertSchedule(tx, e, 0, games, false);
    return teams;
}
export async function preview(db: PrismaClient, actor: StaffActor, id: string) {
    requireStaff(actor);
    await financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        if (e.status === "draft") await prepareDraft(tx, e);
    });
    return snapshot(db, id, actor.guildId);
}
export async function publish(db: PrismaClient, actor: StaffActor, id: string) {
    requireStaff(actor);
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        draft(e);
        if (workflowOf(e.workflow).version === 1) {
            const teams = await tx.dreemycompetitions_participants.findMany({ where: { editionId: id } });
            const problems = publicationProblems(e, teams);
            if (problems.length) throw new Error(problems.join("\n"));
        }
        if (!(await tx.dreemycompetitions_fixtures.count({ where: { editionId: id } })))
            throw new Error("Abra a prévia antes de publicar.");
        await tx.dreemycompetitions_fixtures.updateMany({ where: { editionId: id, status: "draft" }, data: { status: "scheduled" } });
        await tx.dreemycompetitions_editions.update({ where: { uuid: id }, data: { status: "open", publishedAt: new Date() } });
        await log(tx, actor, e, "publish");
        await queue(tx, `competition:publish:${id}`, e.channelId, {
            ...(isPreseason(e) ? { type: "preseason-round", editionId: id, actorId: actor.id, round: 1, results: false } : {}),
            content: `**${e.name} · ${e.season}** publicada. Abra /competicao para acompanhar a classificação e o calendário. Capitães confirmam a prontidão na opção Escalação.`,
        });
        await queue(tx, `table:publish:${id}`, e.channelId, { type: "table", editionId: id });
    });
}
export async function snapshot(db: PrismaClient, id: string, guildId: string) {
    const e = await db.dreemycompetitions_editions.findUnique({ where: { uuid: id } });
    if (!e || e.guildId !== guildId) throw new Error("Competição não encontrada neste servidor.");
    const [teams, games] = await Promise.all([
        db.dreemycompetitions_participants.findMany({ where: { editionId: id }, orderBy: { seed: "asc" } }),
        db.dreemycompetitions_fixtures.findMany({
            where: { editionId: id },
            orderBy: [{ stage: "asc" }, { round: "asc" }, { tieId: "asc" }, { leg: "asc" }],
        }),
    ]);
    return { edition: e, config: configOf(e.config), teams, games };
}
export function qualifyingTeams(e: Edition, teams: Participant[], games: Awaited<ReturnType<typeof snapshot>>["games"]): Participant[] {
    const config = configOf(e.config),
        current = games.filter((f) => f.stage === e.stage);
    if (!current.length || current.some((f) => !completed(f) && f.status !== "cancelled"))
        throw new Error("Conclua todos os jogos da fase primeiro.");
    if (e.format === "league") throw new Error("Liga não tem próxima fase interna. Encerre para aplicar destinos.");
    if (e.format === "groups" && e.stage === 0) {
        const groups = tableGroups(
            teams.filter((t) => t.entryStage === 0),
            current,
            config,
        );
        const phaseZones = config.zones.filter((z) => z.destination?.kind === "phase");
        const qualified = groups.map((rows) => {
            if (rows.some((r) => r.unresolved))
                throw new Error("Há empate completo nos critérios; staff deve configurar tieBreakOrder com IDs dos participantes.");
            return rows.filter((r) =>
                phaseZones.length
                    ? phaseZones.some((z) => r.position >= z.from && r.position <= z.to)
                    : r.position <= config.advancePerGroup,
            );
        });
        if (qualified.flat().length < 2) throw new Error("Configure pelo menos 2 classificados para o mata-mata.");
        const result: Participant[] = [];
        for (let position = 0; position < Math.max(...qualified.map((g) => g.length)); position++)
            for (const group of qualified) if (group[position]) result.push(group[position].team);
        return result;
    }
    const winners: string[] = [];
    for (const tieId of new Set(current.map((f) => f.tieId))) {
        const legs = current.filter((f) => f.tieId === tieId).sort((a, b) => a.leg - b.leg),
            last = legs.at(-1)!;
        if (!last.winnerId) throw new Error("Confronto decisivo ainda sem vencedor.");
        winners.push(last.winnerId);
    }
    return winners.map((id) => teams.find((t) => t.uuid === id)!);
}
export async function nextPhase(db: PrismaClient, actor: StaffActor, id: string, confirm: boolean, allowRematch = false) {
    requireStaff(actor);
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        if (!["open", "review"].includes(e.status)) throw new Error("Competição não está aberta para disputa/revisão.");
        const teams = await tx.dreemycompetitions_participants.findMany({ where: { editionId: id }, orderBy: { seed: "asc" } }),
            games = await tx.dreemycompetitions_fixtures.findMany({
                where: { editionId: id },
                orderBy: [{ stage: "asc" }, { tieId: "asc" }, { leg: "asc" }],
            });
        const qualified = [
            ...qualifyingTeams(e, teams, games),
            ...teams.filter(
                (t) => t.entryStage > 0 && !games.some((f) => f.status !== "cancelled" && (f.homeId === t.uuid || f.awayId === t.uuid)),
            ),
        ];
        if (qualified.length < 2) throw new Error("Campeão definido. Encerre a competição.");
        const config = configOf(e.config);
        // The guided panel tracks rounds across the whole preseason, including later stages.
        const offset = config.preset === "preseason" ? Math.max(0, ...games.map((game) => game.round)) : 0;
        const schedule = knockout(qualified, config.legs, e.format === "groups" && e.stage === 0 && !allowRematch).map((game) => ({
            ...game,
            round: game.round + offset,
        }));
        const nextStage = Math.max(e.stage, ...games.map((f) => f.stage)) + 1;
        await requirePreview(
            tx,
            actor,
            e,
            "phase",
            { stage: e.stage, schedule, allowRematch, versions: games.map((f) => [f.uuid, f.revision, f.status]) },
            confirm,
        );
        if (confirm) {
            await insertSchedule(tx, e, nextStage, schedule, true);
            await tx.dreemycompetitions_editions.update({ where: { uuid: id }, data: { stage: nextStage } });
            await log(tx, actor, e, "phase.open", { stage: nextStage, allowRematch });
            await queue(tx, `phase:${id}:${nextStage}`, e.channelId, {
                content: `Nova fase de **${e.name}** confirmada pela staff. Abra /competicao → Calendário.`,
            });
        }
        return schedule.map((f) => ({
            ...f,
            home: teams.find((t) => t.uuid === f.homeId)?.name,
            away: teams.find((t) => t.uuid === f.awayId)?.name,
        }));
    });
}
export async function scheduleDate(db: PrismaClient, actor: StaffActor, fixtureId: string, date: Date) {
    requireStaff(actor);
    if (!Number.isFinite(date.getTime())) throw new Error("Data ISO inválida.");
    return financialTransaction(db, async (tx) => {
        const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fixtureId } }),
            e = await edition(tx, f.editionId, actor.guildId);
        if (e.status !== "open" || !["scheduled", "lobby"].includes(f.status)) throw new Error("Data só pode mudar antes do jogo iniciar.");
        await tx.dreemycompetitions_fixtures.update({ where: { uuid: fixtureId }, data: { scheduledAt: date } });
        await log(tx, actor, e, "schedule", { fixtureId, date: date.toISOString() });
        await queue(tx, `schedule:${fixtureId}:${date.toISOString()}`, e.channelId, {
            content: `Jogo \`${fixtureId}\` de **${e.name}** marcado para <t:${Math.floor(date.getTime() / 1000)}:F>.`,
        });
    });
}
export async function cancelLater(db: PrismaClient, actor: StaffActor, id: string, stage: number, reason: string) {
    requireStaff(actor);
    if (!reason.trim()) throw new Error("Informe motivo.");
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        if (!["open", "closed", "review"].includes(e.status) || stage < 0 || stage >= e.stage)
            throw new Error("Informe a fase anterior a preservar numa edição aberta.");
        const affected = await tx.dreemycompetitions_fixtures.findMany({
            where: { editionId: id, stage: { gt: stage }, status: { not: "cancelled" } },
        });
        for (const f of affected) {
            await tx.dreemyrp_street_matches.updateMany({ where: { competitionFixtureId: f.uuid }, data: { status: "cancelled" } });
        }
        await tx.dreemycompetitions_fixtures.updateMany({ where: { editionId: id, stage: { gt: stage } }, data: { status: "cancelled" } });
        await tx.dreemycompetitions_editions.update({
            where: { uuid: id },
            data: { stage, ...(e.prizesPaidAt ? { status: "review" } : {}) },
        });
        await log(tx, actor, e, "phase.cancel", { stage, reason, fixtures: affected.map((f) => f.uuid) });
        await queue(tx, `phase.cancel:${id}:${Date.now()}`, e.channelId, {
            content: `Fases posteriores de **${e.name}** canceladas pela staff: ${reason}. Efeitos de partidas já disputadas ficam no histórico; prêmios não foram pagos novamente.`,
        });
    });
}
export function finalPositions(e: Edition, teams: Participant[], games: Awaited<ReturnType<typeof snapshot>>["games"]): Participant[] {
    if (e.format === "league") {
        const rows = standings(teams, games, configOf(e.config));
        if (rows.some((r) => r.unresolved)) throw new Error("Resolva empates finais em tieBreakOrder antes de encerrar.");
        return rows.map((r) => r.team);
    }
    const final = games.filter((f) => f.stage === e.stage && f.status !== "cancelled");
    if (e.format === "groups" && e.stage === 0) throw new Error("Abra e conclua o mata-mata após os grupos.");
    const ties = [...new Set(final.map((f) => f.tieId))];
    if (ties.length !== 1) throw new Error("Ainda não existe final concluída.");
    const last = final.sort((a, b) => a.leg - b.leg).at(-1)!;
    if (!last.winnerId) throw new Error("Final sem vencedor.");
    const runner = last.homeId === last.winnerId ? last.awayId : last.homeId;
    const finalists = [teams.find((t) => t.uuid === last.winnerId)!, teams.find((t) => t.uuid === runner)!];
    const order = new Map(configOf(e.config).tieBreakOrder.map((id, i) => [id, i]));
    const eliminated = teams
        .filter((t) => !finalists.some((f) => f.uuid === t.uuid))
        .sort((a, b) => {
            const stage = (id: string) =>
                Math.max(-1, ...games.filter((f) => f.status !== "cancelled" && (f.homeId === id || f.awayId === id)).map((f) => f.stage));
            return stage(b.uuid) - stage(a.uuid) || (order.get(a.uuid) ?? 999) - (order.get(b.uuid) ?? 999) || a.seed - b.seed;
        });
    if (configOf(e.config).prizes.some((p) => p.position > 2) && eliminated.some((t) => !order.has(t.uuid)))
        throw new Error("Para premiar posições abaixo de vice no mata-mata, staff deve confirmar a ordem dos eliminados em desempate.");
    return [...finalists, ...eliminated];
}
export async function closeEdition(db: PrismaClient, actor: StaffActor, id: string, confirm: boolean) {
    requireStaff(actor);
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        if (!["open", "review"].includes(e.status)) throw new Error("Competição não está aberta para disputa/revisão.");
        const teams = await tx.dreemycompetitions_participants.findMany({ where: { editionId: id } }),
            games = await tx.dreemycompetitions_fixtures.findMany({
                where: { editionId: id },
                orderBy: [{ stage: "asc" }, { tieId: "asc" }, { leg: "asc" }],
            });
        if (
            teams.some(
                (t) => t.entryStage > 0 && !games.some((f) => f.status !== "cancelled" && (f.homeId === t.uuid || f.awayId === t.uuid)),
            )
        )
            throw new Error("Há participantes aguardando entrada na fase seguinte.");
        if (games.some((f) => !["cancelled", "done", "wo"].includes(f.status))) throw new Error("Ainda há jogos pendentes.");
        if (
            e.status === "review" &&
            confirm &&
            (await tx.dreemycompetitions_entitlements.count({ where: { editionId: id, status: "review" } }))
        )
            throw new Error("Revise as vagas antigas em vaga-revisar antes de confirmar o novo encerramento.");
        const ordered = finalPositions(e, teams, games),
            config = configOf(e.config);

        const payments = [];
        for (const p of config.prizes) {
            const team = ordered[p.position - 1];
            if (!team) throw new Error("Prêmio aponta para posição inexistente.");
            const club = team.clubId ? await tx.dreemyrp_clubs.findUnique({ where: { uuid: team.clubId } }) : null;
            const clubName = club?.name ?? canonSerieAClub(team.name);
            payments.push({
                team: team.name,
                position: p.position,
                amount: clubName && !e.prizesPaidAt ? p.amount : "0",
                salary: clubName && !e.prizesPaidAt ? (p.salary ?? "0") : "0",
                eligible: Boolean(clubName),
            });
            if (confirm && clubName && !e.prizesPaidAt) {
                await ensureClubBudget(tx, clubName);
                const key = `competition.prize:${id}:${p.position}`;
                if (!(await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey: key } }))) {
                    await tx.dreemyeconomy_clubs.update({
                        where: { clubName: clubName },
                        data: { transferBalance: { increment: BigInt(p.amount) } },
                    });
                    await ledger(
                        tx,
                        "competition.prize",
                        `club:${clubName}`,
                        BigInt(p.amount),
                        actor.id,
                        { editionId: id, position: p.position, participantId: team.uuid },
                        key,
                    );
                }
                const salary = BigInt(p.salary ?? "0");
                if (salary > 0n) {
                    await tx.dreemyeconomy_salary_awards.upsert({
                        where: { sourceKey: `competition.salary:${id}:${team.uuid}` },
                        create: {
                            sourceKey: `competition.salary:${id}:${team.uuid}`,
                            editionId: id,
                            participantId: team.uuid,
                            clubName: clubName,
                            amount: salary,
                        },
                        update: {},
                    });
                }
            }
        }
        const destinations = [];
        const tables =
            e.format === "groups"
                ? tableGroups(
                      teams.filter((t) => t.entryStage === 0),
                      games.filter((f) => f.stage === 0),
                      config,
                  )
                : [ordered.map((team, i) => ({ team, position: i + 1 }))];
        for (const table of tables)
            for (const row of table)
                for (const z of config.zones) {
                    if (!z.destination || z.destination.kind === "phase" || row.position < z.from || row.position > z.to) continue;
                    destinations.push({ team: row.team.name, destination: z.destination });
                    if (confirm) {
                        let right = await tx.dreemycompetitions_entitlements.upsert({
                            where: { editionId_participantId_zoneId: { editionId: id, participantId: row.team.uuid, zoneId: z.id } },
                            create: {
                                editionId: id,
                                participantId: row.team.uuid,
                                zoneId: z.id,
                                destination: json(z.destination),
                                targetEditionId: z.destination.editionId,
                            },
                            update: {},
                        });
                        if (right.status === "cancelled")
                            right = await tx.dreemycompetitions_entitlements.update({
                                where: { uuid: right.uuid },
                                data: { status: "pending", destination: json(z.destination), targetEditionId: z.destination.editionId },
                            });
                        if (right.status === "pending" && z.destination.kind === "competition" && z.destination.editionId) {
                            const target = await tx.dreemycompetitions_editions.findUnique({ where: { uuid: z.destination.editionId } });
                            if (target?.guildId === actor.guildId && target.status === "draft") {
                                await attachEntitlement(tx, actor, right.uuid, target.uuid, z.destination.phase);
                            }
                        }
                    }
                }
        await requirePreview(
            tx,
            actor,
            e,
            "close",
            { payments, destinations, versions: games.map((f) => [f.uuid, f.revision, f.status]) },
            confirm,
        );
        if (confirm) {
            await tx.dreemycompetitions_editions.update({
                where: { uuid: id },
                data: { status: "closed", closedAt: new Date(), prizesPaidAt: e.prizesPaidAt ?? new Date() },
            });
            await log(tx, actor, e, "close", { payments, destinations });
            await queue(tx, `close:${id}`, e.channelId, {
                content: `**${e.name}** encerrada. Campeão: **${ordered[0].name}**. Premiação e destinos registrados. Vagas futuras podem ser consultadas em /competicao → Vagas.`,
            });
            await queue(tx, `table:close:${id}`, e.channelId, { type: "table", editionId: id });
        }
        const previousPayments = await tx.dreemyeconomy_ledger.findMany({
            where: { sourceKey: { startsWith: `competition.prize:${id}:` } },
            select: { account: true, amount: true },
        });
        return { payments, destinations, previousPayments, ranking: ordered.map((t) => t.name) };
    });
}
export async function bindEntitlement(db: PrismaClient, actor: StaffActor, entitlementId: string, targetId: string, phase?: string) {
    requireStaff(actor);
    return financialTransaction(db, (tx) => attachEntitlement(tx, actor, entitlementId, targetId, phase));
}
async function attachEntitlement(tx: Tx, actor: StaffActor, entitlementId: string, targetId: string, phase?: string) {
    const right = await tx.dreemycompetitions_entitlements.findUniqueOrThrow({ where: { uuid: entitlementId } });
    await edition(tx, right.editionId, actor.guildId);
    const target = await edition(tx, targetId, actor.guildId);
    draft(target);
    const entryStage = phase ? Number(phase) : 0;
    if (!Number.isInteger(entryStage) || entryStage < 0 || entryStage > 1 || (target.format === "league" && entryStage !== 0))
        throw new Error("Fase de destino: 0 (início) ou 1 (após a fase inicial), apenas fase 0 para liga.");
    if (right.status !== "pending") throw new Error("Vaga já vinculada.");
    const team = await tx.dreemycompetitions_participants.findUniqueOrThrow({ where: { uuid: right.participantId } });
    const count = await tx.dreemycompetitions_participants.count({ where: { editionId: targetId } });
    const existing = await tx.dreemycompetitions_participants.findUnique({
        where: { editionId_teamKey: { editionId: targetId, teamKey: team.teamKey } },
    });
    if (existing && existing.entryStage !== entryStage)
        throw new Error("O clube já está inscrito em outra fase. Ajuste o rascunho de destino antes de vincular esta vaga.");
    if (!existing && count >= 20) throw new Error("Destino já tem 20 participantes.");
    const destination = right.destination as { kind?: string };
    if (destination.kind === "division")
        throw new Error("Rebaixamento fica registrado; divisão inferior administrável ainda não foi cadastrada nesta versão.");
    await tx.dreemycompetitions_participants.upsert({
        where: { editionId_teamKey: { editionId: targetId, teamKey: team.teamKey } },
        create: {
            editionId: targetId,
            teamKey: team.teamKey,
            clubId: team.clubId,
            npcId: team.npcId,
            name: team.name,
            crestUrl: team.crestUrl,
            npcConst: team.npcConst,
            seed: count,
            entryStage,
            originRightId: entitlementId,
        },
        update: {},
    });
    await tx.dreemycompetitions_entitlements.update({
        where: { uuid: entitlementId },
        data: { targetEditionId: targetId, status: "assigned", destination: json({ ...(right.destination as object), phase }) },
    });
    await invalidateDraft(tx, target);
    await log(tx, actor, target, "entitlement.bind", { entitlementId, phase });
}

export async function reviewEntitlement(db: PrismaClient, actor: StaffActor, rightId: string, keep: boolean, reason: string) {
    requireStaff(actor);
    if (!reason.trim()) throw new Error("Informe motivo da revisão da vaga.");
    return financialTransaction(db, async (tx) => {
        const right = await tx.dreemycompetitions_entitlements.findUniqueOrThrow({ where: { uuid: rightId } }),
            e = await edition(tx, right.editionId, actor.guildId);
        if (right.status !== "review") throw new Error("Vaga não está aguardando revisão.");
        let note = "";
        const target = right.targetEditionId
            ? await tx.dreemycompetitions_editions.findUnique({ where: { uuid: right.targetEditionId } })
            : null;
        const localTarget = target?.guildId === actor.guildId ? target : null;
        const sourceTeam = await tx.dreemycompetitions_participants.findUniqueOrThrow({ where: { uuid: right.participantId } });
        const assigned =
            keep && localTarget
                ? await tx.dreemycompetitions_participants.findUnique({
                      where: { editionId_teamKey: { editionId: localTarget.uuid, teamKey: sourceTeam.teamKey } },
                  })
                : null;
        if (!keep && right.targetEditionId) {
            if (localTarget?.status === "draft") {
                await tx.dreemycompetitions_participants.deleteMany({ where: { editionId: localTarget.uuid, originRightId: right.uuid } });
                await invalidateDraft(tx, localTarget);
            } else
                note = localTarget
                    ? " O destino já foi publicado: sua participação/histórico foi preservado; staff deve decidir consequências nos jogos futuros."
                    : " Destino indisponível; nenhum participante foi alterado.";
        }
        await tx.dreemycompetitions_entitlements.update({
            where: { uuid: rightId },
            data: { status: keep ? (assigned ? "assigned" : "pending") : "cancelled" },
        });
        await log(tx, actor, e, "entitlement.review", { rightId, keep, reason });
        await queue(tx, `right.review:${rightId}:${Date.now()}`, e.channelId, {
            content: `Vaga ${rightId} ${keep ? "mantida" : "cancelada"} pela staff. ${reason}.${note}`,
        });
        return `Vaga ${keep ? "mantida" : "cancelada"}.${note}`;
    });
}

export async function restartFixture(db: PrismaClient, actor: StaffActor, fixtureId: string, reason: string) {
    requireStaff(actor);
    if (!reason.trim()) throw new Error("Informe motivo para cancelar e reiniciar o jogo.");
    return financialTransaction(db, async (tx) => {
        const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fixtureId } }),
            e = await edition(tx, f.editionId, actor.guildId);
        if (e.status === "draft" || e.status === "cancelled" || f.homeId === f.awayId)
            throw new Error("Este jogo não pode ser reiniciado.");
        if (
            e.stage > f.stage &&
            (await tx.dreemycompetitions_fixtures.count({
                where: { editionId: e.uuid, stage: { gt: f.stage }, status: { not: "cancelled" } },
            }))
        )
            throw new Error("Cancele as fases posteriores primeiro.");
        if (
            f.leg === 1 &&
            (e.format === "knockout" || (e.format === "groups" && f.stage > 0)) &&
            (await tx.dreemycompetitions_fixtures.count({
                where: { editionId: e.uuid, stage: f.stage, tieId: f.tieId, leg: 2, status: { in: ["lobby", "live", "done", "wo"] } },
            }))
        )
            throw new Error("Reinicie a volta primeiro para não alterar agregado de partida iniciada.");
        await tx.dreemyrp_street_matches.updateMany({
            where: { competitionFixtureId: fixtureId },
            data: { status: "cancelled", competitionFixtureId: null },
        });
        const revision = f.revision + 1;
        await tx.dreemycompetitions_results.create({
            data: {
                fixtureId,
                revision,
                actorId: actor.id,
                reason,
                result: json({
                    cancelled: true,
                    restart: true,
                    previous: { homeGoals: f.homeGoals, awayGoals: f.awayGoals, winnerId: f.winnerId },
                    preserveEffects: true,
                }),
            },
        });
        await tx.dreemycompetitions_fixtures.update({
            where: { uuid: fixtureId },
            data: {
                status: "scheduled",
                lineup: json({}),
                readyDeadline: null,
                homeGoals: null,
                awayGoals: null,
                homePenalties: null,
                awayPenalties: null,
                winnerId: null,
                settledAt: null,
                staleNotifiedAt: null,
                revision,
            },
        });
        if (e.prizesPaidAt) {
            await tx.dreemycompetitions_editions.update({ where: { uuid: e.uuid }, data: { status: "review" } });
            await tx.dreemycompetitions_entitlements.updateMany({
                where: { editionId: e.uuid, status: { in: ["pending", "assigned"] } },
                data: { status: "review" },
            });
        }
        await log(tx, actor, e, "fixture.restart", { fixtureId, reason, revision });
        await queue(tx, `restart:${fixtureId}:${revision}`, e.channelId, {
            content: `Jogo ${fixtureId} cancelado e reaberto pela staff: ${reason}. Histórico e efeitos já concedidos foram preservados; capitães precisam confirmar escalações novamente.`,
        });
        await queue(tx, `table:restart:${fixtureId}:${revision}`, e.channelId, { type: "table", editionId: e.uuid });
    });
}
