import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { financialTransaction, ledger, type Tx } from "../economy/wallet";
import { configOf, isPreseason, json, requireStaff, validateConfig, type CompetitionConfig, type StaffActor } from "./config";
import { snapshot, preview, publish, closeEdition, finalPositions, queue, configure } from "./service";
import { staffResult, validateResult, type FixtureResult } from "./settlement";
import { simulateScore } from "./simulation";
import { standings } from "./standings";
import { SETUP_STEPS, isComplete, publicationProblems, roundBlockers, signature, workflowOf, type SetupStep } from "./workflowState";
import { ensureClubBudget } from "../economy/clubs";
import { validContractInSeason } from "../economy/contractTerms";
import { readStreetRecord } from "../rp/stateJson";

export type WizardAction =
    | { type: "adopt" | "publish" | "open" | "finish" | "close" | "reconcile" }
    | { type: "simulate"; fixtureId: string; reason: string; interrupt: boolean }
    | { type: "batch" }
    | { type: "result"; fixtureId: string; reason: string; result: FixtureResult; special: boolean; interrupt: boolean };
type StoredAction = WizardAction & { scores?: { fixtureId: string; homeGoals: number; awayGoals: number }[] };
export async function wizardData(db: PrismaClient | Tx, actor: StaffActor, id: string) {
    requireStaff(actor);
    const data = await snapshot(db as PrismaClient, id, actor.guildId);
    const workflow = workflowOf(data.edition.workflow);
    const games = data.games.filter((g) => g.status !== "cancelled");
    const lastRound = Math.max(0, ...games.map((g) => g.round));
    const [clubs, lives, awards, payments, budgets] = await Promise.all([
        db.dreemyrp_clubs.findMany({ where: { uuid: { in: data.teams.flatMap((t) => (t.clubId ? [t.clubId] : [])) } } }),
        db.dreemyrp_street_matches.findMany({
            where: { competitionFixtureId: { in: games.filter((g) => g.status === "live").map((g) => g.uuid) } },
            select: { uuid: true, state: true, competitionFixtureId: true },
            orderBy: { uuid: "asc" },
        }),
        db.dreemyeconomy_salary_awards.findMany({ where: { editionId: id }, orderBy: { sourceKey: "asc" } }),
        db.dreemyeconomy_ledger.findMany({
            where: {
                account: { in: data.teams.map((t) => `club:${t.name}`) },
                kind: { in: ["competition.prize", "competition.prize.reconcile", "competition.prize.adjust"] },
            },
            orderBy: { sourceKey: "asc" },
        }),
        db.dreemyeconomy_clubs.findMany({ where: { clubName: { in: data.teams.map((t) => t.name) } }, orderBy: { clubName: "asc" } }),
    ]);
    const members = await db.dreemyrp_members.findMany({ where: { clubId: { in: clubs.map((c) => c.uuid) }, leftAt: null } });
    const humanTeams = new Set(
        data.teams
            .filter((t) => clubs.some((c) => c.uuid === t.clubId && (Boolean(c.ownerId) || members.some((m) => m.clubId === c.uuid))))
            .map((t) => t.uuid),
    );
    const fingerprint = signature({
        edition: data.edition,
        teams: data.teams,
        games: games.map((g) => [g.uuid, g.status, g.revision, g.lineup, g.scheduledAt]),
        humanTeams: [...humanTeams].sort(),
        awards,
        payments,
        budgets,
    });
    return { ...data, games, workflow, humanTeams, lastRound, fingerprint, awards, payments, budgets, lives };
}
export type WizardData = Awaited<ReturnType<typeof wizardData>>;
export function gameName(data: WizardData, id: string) {
    const g = data.games.find((f) => f.uuid === id);
    return g
        ? `${data.teams.find((t) => t.uuid === g.homeId)?.name} × ${data.teams.find((t) => t.uuid === g.awayId)?.name} · R${g.round}`
        : "Jogo não encontrado";
}
function stale(data: WizardData, expected: string) {
    if (data.fingerprint !== expected)
        throw new Error("O campeonato mudou desde esta tela. Atualize e confira novamente; nada foi sobrescrito.");
}
export async function saveSetup(
    db: PrismaClient,
    actor: StaffActor,
    id: string,
    expected: string,
    step: SetupStep,
    patch?: Partial<CompetitionConfig>,
    strength?: { id: string; value: number },
    confirm = false,
) {
    return financialTransaction(db, async (tx) => {
        const data = await wizardData(tx, actor, id);
        stale(data, expected);
        if (data.edition.status !== "draft") throw new Error("A configuração foi fixada na publicação.");
        const index = SETUP_STEPS.indexOf(step);
        if (index < 0 || SETUP_STEPS.slice(0, index).some((s) => !data.workflow.confirmed.includes(s)))
            throw new Error("Conclua as etapas anteriores primeiro.");
        if (patch) await configure(tx as PrismaClient, actor, id, patch);
        if (strength) {
            if (
                step !== "clubes" ||
                !data.teams.some((t) => t.uuid === strength.id) ||
                !Number.isInteger(strength.value) ||
                strength.value < 0 ||
                strength.value > 5
            )
                throw new Error("Escolha um clube e uma força de 0 a 5.");
            await tx.dreemycompetitions_participants.update({ where: { uuid: strength.id }, data: { npcConst: strength.value } });
        }
        const confirmed = data.workflow.confirmed.filter((s) => s !== step);
        if (confirm) {
            validateConfig({ ...configOf(data.edition.config), ...patch });
            confirmed.push(step);
        }
        await tx.dreemycompetitions_editions.update({
            where: { uuid: id },
            data: { workflow: json({ ...data.workflow, version: 1, confirmed, revision: data.workflow.revision + 1 }) },
        });
        await ledger(tx, "competition.setup", `competition:${id}`, 0n, actor.id, json({ step, patch, strength, confirm }));
    });
}
function validateAction(d: WizardData, action: WizardAction): string[] {
    const { edition: e, workflow: w } = d;
    if (action.type === "adopt") {
        if (w.version === 1) throw new Error("O gerenciamento guiado já está ativo.");
        return ["Ativar o gerenciamento por etapas, preservando placares, histórico e pagamentos existentes."];
    }
    if (w.version !== 1) throw new Error("Ative o gerenciamento guiado primeiro.");
    if (action.type === "publish") {
        if (e.status !== "draft") throw new Error("Esta competição já foi publicada.");
        const problems = publicationProblems(e, d.teams);
        if (problems.length) throw new Error(problems.join("\n"));
        return ["Publicar com configuração fixa. A primeira rodada ainda precisará ser liberada pela staff."];
    }
    if (action.type === "reconcile") {
        if (!e.prizesPaidAt || e.status !== "review") throw new Error("Abra uma revisão excepcional antes de ajustar os prêmios.");
        return ["Conciliar somente diferenças de premiação. Nenhum prêmio inteiro será pago novamente."];
    }
    if (action.type === "close") {
        if (e.status !== "open" || e.prizesPaidAt || w.closedRound !== d.lastRound || d.games.some((g) => !isComplete(g)))
            throw new Error("Conclua todas as rodadas e pendências antes de encerrar.");
        return [
            "Encerrar campeonato, registrar vagas e pagar transferências; bônus salariais ficam reservados para a próxima temporada financeira.",
        ];
    }
    if (action.type === "result" && action.special) {
        if (!e.prizesPaidAt || !["closed", "review"].includes(e.status))
            throw new Error("Revisão excepcional é exclusiva do pós-encerramento.");
    } else if (e.status !== "open") throw new Error("A competição precisa estar em andamento.");
    if (action.type === "open") {
        if (w.activeRound !== w.closedRound || w.activeRound >= d.lastRound)
            throw new Error("Conclua a rodada atual antes de liberar a seguinte.");
        const expired = d.games.filter((g) => !isComplete(g) && g.round < w.activeRound);
        if (expired.length) throw new Error(`Prazo extra esgotado: ${expired.map((g) => gameName(d, g.uuid)).join("; ")}`);
        return [
            `Liberar rodada ${w.activeRound + 1}.`,
            ...d.games
                .filter((g) => !isComplete(g) && g.round === w.activeRound)
                .map((g) => `Atrasado até o fim da próxima rodada: ${gameName(d, g.uuid)}`),
        ];
    }
    if (action.type === "finish") {
        if (!w.activeRound || w.activeRound === w.closedRound) throw new Error("Não há rodada aberta para concluir.");
        const blockers = roundBlockers(d.games, w.activeRound, d.lastRound, d.humanTeams);
        if (blockers.length) throw new Error(`Resolva antes de avançar:\n${blockers.map((g) => gameName(d, g.uuid)).join("\n")}`);
        return [
            `Concluir rodada ${w.activeRound}.`,
            ...d.games
                .filter((g) => !isComplete(g) && g.round === w.activeRound)
                .map((g) => `Prazo extra até o fim da ${w.activeRound + 1}: ${gameName(d, g.uuid)}`),
        ];
    }
    if (action.type === "batch") {
        const games = batchGames(d);
        if (!games.length) throw new Error("Não há confrontos entre bots disponíveis para simular.");
        return games.map((g) => gameName(d, g.uuid));
    }
    if (action.type === "simulate" || action.type === "result") {
        const f = d.games.find((g) => g.uuid === action.fixtureId);
        if (!f) throw new Error("Partida não encontrada nesta edição.");
        if (!action.reason.trim()) throw new Error("Informe o motivo.");
        if (action.type === "simulate" && isComplete(f)) throw new Error("Partida já concluída; use correção de resultado.");
        if (f.status === "live" && !action.interrupt) throw new Error("Use Interromper e substituir para uma partida em andamento.");
        if (!action.interrupt && !["scheduled", "lobby", "done", "wo"].includes(f.status)) throw new Error("Jogo indisponível.");
        if (!(action.type === "result" && action.special) && f.round > w.activeRound)
            throw new Error("Essa rodada ainda não foi liberada.");
        const liveScore = readStreetRecord(d.lives.find((l) => l.competitionFixtureId === f.uuid)?.state, `fixture:${f.uuid}`);
        return [
            gameName(d, f.uuid),
            `Placar anterior: ${f.status === "live" ? (liveScore?.humanGoals ?? "—") : (f.homeGoals ?? "—")}–${f.status === "live" ? (liveScore?.npcGoals ?? "—") : (f.awayGoals ?? "—")}.`,
            ...(action.type === "result"
                ? [`Novo placar: ${action.result.homeGoals}–${action.result.awayGoals}${action.result.wo ? " · W.O." : ""}.`]
                : []),
            ...(f.status === "live" ? ["A partida em andamento será interrompida e substituída."] : []),
            `Motivo (histórico da staff): ${action.reason}`,
        ];
    }
    throw new Error("Ação inválida.");
}
export function batchGames(d: WizardData) {
    return d.games.filter(
        (g) =>
            g.round <= d.workflow.activeRound &&
            ["scheduled", "lobby"].includes(g.status) &&
            !d.humanTeams.has(g.homeId) &&
            !d.humanTeams.has(g.awayId),
    );
}
async function financialReview(tx: Tx, data: WizardData) {
    const ordered = finalPositions(data.edition, data.teams, data.games),
        config = configOf(data.edition.config);
    return Promise.all(
        data.teams
            .filter((t) => t.clubId)
            .map(async (team) => {
                const p = config.prizes.find((p) => ordered[p.position - 1]?.uuid === team.uuid);
                const oldTransfer = data.payments
                    .filter(
                        (l) => (l.details as { editionId?: string }).editionId === data.edition.uuid && l.account === `club:${team.name}`,
                    )
                    .reduce((n, l) => n + l.amount, 0n);
                const award = data.awards.find((a) => a.participantId === team.uuid);
                const transfer = BigInt(p?.amount ?? "0") - oldTransfer;
                const salary = BigInt(p?.salary ?? "0");
                const historicalSalaryDelta = salary - (award?.amount ?? 0n);
                const salaryExpired = data.awards.some((a) => a.status === "expired") && !data.awards.some((a) => a.status === "active");
                const salaryDelta = salaryExpired ? 0n : historicalSalaryDelta;
                const budget = data.budgets.find((b) => b.clubName === team.name);
                if (transfer < 0n && (!budget || budget.transferBalance + transfer < 0n))
                    throw new Error(`Saldo de ${team.name} insuficiente para retirar ${-transfer}. A revisão permanece aberta.`);
                if (award?.status === "active" && salaryDelta < 0n && budget) {
                    const contracts = await tx.dreemyeconomy_contracts.findMany({
                        where: { clubId: team.clubId!, endedAt: null, ...validContractInSeason(award.seasonId!, new Date()) },
                    });
                    const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: team.clubId! } });
                    const cap = budget.weeklyWageCap + salaryDelta;
                    if (
                        contracts.reduce((n, c) => n + c.weeklySalary, 0n) > cap ||
                        contracts.some((c) => c.discordId === club.ownerId && c.weeklySalary * 100n > cap * 40n)
                    )
                        throw new Error(
                            `A redução salarial de ${team.name} ultrapassaria contratos ativos. Ajuste os contratos antes de confirmar.`,
                        );
                }
                return { team, transfer, salary, salaryDelta, award, salaryExpired, historicalSalaryDelta };
            }),
    );
}
export async function prepareWizardAction(db: PrismaClient, actor: StaffActor, id: string, expected: string, requested: WizardAction) {
    return financialTransaction(
        db,
        async (tx) => {
            let data = await wizardData(tx, actor, id);
            stale(data, expected);
            const summary = validateAction(data, requested);
            if (requested.type === "result") validateResult(requested.result);
            if (requested.type === "publish") {
                await preview(tx as PrismaClient, actor, id);
                data = await wizardData(tx, actor, id);
                if (configOf(data.edition.config).preset === "preseason") {
                    const games = data.games.filter((game) => game.homeId !== game.awayId);
                    summary.push("", `Calendário inicial · ${games.length} jogos`, ...games.map((game) => gameName(data, game.uuid)));
                }
            }
            const action: StoredAction = { ...requested };
            if (requested.type === "simulate" || requested.type === "batch") {
                action.scores = [];
                const games = requested.type === "batch" ? batchGames(data) : data.games.filter((g) => g.uuid === requested.fixtureId);
                for (const f of games) {
                    const home = data.teams.find((t) => t.uuid === f.homeId)!,
                        away = data.teams.find((t) => t.uuid === f.awayId)!;
                    const key = `competition.sim.draw:${f.uuid}:${f.revision}`;
                    const previous = await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey: key } });
                    const score = previous
                        ? (previous.details as { homeGoals: number; awayGoals: number })
                        : simulateScore(home.npcConst, away.npcConst);
                    if (!previous) await ledger(tx, "competition.sim.draw", `competition:${id}`, 0n, actor.id, json(score), key);
                    action.scores.push({ fixtureId: f.uuid, ...score });
                    summary.push(
                        `${home.name} (força ${home.npcConst}) ${score.homeGoals}–${score.awayGoals} ${away.name} (força ${away.npcConst}).`,
                    );
                }
            }
            if (requested.type === "close") {
                const result = await closeEdition(tx as PrismaClient, actor, id, false);
                summary.push(
                    `Campeão: ${result.ranking[0]}.`,
                    ...result.payments.map(
                        (p) => `${p.position}º ${p.team}: R$${p.amount} em transferências; +R$${p.salary}/semana na próxima temporada.`,
                    ),
                );
            }
            if (requested.type === "reconcile") {
                const changes = await financialReview(tx, data);
                summary.push(
                    ...changes
                        .filter((c) => c.transfer !== 0n || c.salaryDelta !== 0n)
                        .map(
                            (c) =>
                                `${c.team.name}: diferença de R$${c.transfer} em transferências e R$${c.salaryDelta}/semana no bônus salarial (${c.award?.status ?? "pendente"}).`,
                        ),
                );
            }
            if (requested.type === "result" && requested.special) {
                const changed = data.games.map((f) =>
                    f.uuid === requested.fixtureId ? { ...f, ...requested.result, status: requested.result.wo ? "wo" : "done" } : f,
                );
                const positions = standings(data.teams, changed, configOf(data.edition.config));
                summary.push(
                    "Classificação após correção:",
                    ...positions.map((r) => `${r.position}º ${r.team.name}${r.unresolved ? " (desempate pendente)" : ""}`),
                    "Os valores pagos ficam preservados até confirmar a conciliação financeira separadamente.",
                );
            }
            if (requested.type === "reconcile") {
                const changes = await financialReview(tx, data);
                summary.push(
                    ...changes
                        .filter((c) => c.salaryExpired && c.historicalSalaryDelta !== 0n)
                        .map(
                            (c) =>
                                `${c.team.name}: diferença nominal salarial de R$${c.historicalSalaryDelta}/semana em temporada já encerrada. Histórico salarial preservado; nenhum bônus será reativado nem salário passado alterado.`,
                        ),
                );
            }
            const interruptedFixture =
                (requested.type === "simulate" || requested.type === "result") && requested.interrupt ? requested.fixtureId : null;
            const liveSignature = interruptedFixture
                ? signature(data.lives.filter((l) => l.competitionFixtureId === interruptedFixture))
                : null;
            const token = randomUUID();
            await ledger(
                tx,
                "competition.wizard.confirm",
                `competition:${id}`,
                0n,
                actor.id,
                json({ editionId: id, action, fingerprint: data.fingerprint, summary, liveSignature, expiresAt: Date.now() + 10 * 60_000 }),
                `wizard.confirm:${token}`,
            );
            return { token, summary };
        },
        120_000,
    );
}
export async function confirmWizardAction(db: PrismaClient, actor: StaffActor, token: string) {
    requireStaff(actor);
    return financialTransaction(
        db,
        async (tx) => {
            const record = await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey: `wizard.confirm:${token}` } });
            if (!record || record.actorId !== actor.id) throw new Error("Confirmação inválida para este usuário.");
            const pending = record.details as unknown as {
                editionId: string;
                action: StoredAction;
                fingerprint: string;
                expiresAt: number;
                liveSignature?: string | null;
            };
            const data = await wizardData(tx, actor, pending.editionId);
            if (await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey: `wizard.used:${token}` } })) return data.edition.uuid;
            if (Date.now() > pending.expiresAt) throw new Error("Confirmação expirada. Abra uma nova prévia.");
            const action = pending.action;
            stale(data, pending.fingerprint);
            validateAction(data, action);
            if (
                pending.liveSignature &&
                (action.type === "simulate" || action.type === "result") &&
                pending.liveSignature !== signature(data.lives.filter((l) => l.competitionFixtureId === action.fixtureId))
            )
                throw new Error("A partida avançou desde a prévia de interrupção. Confira o placar novamente.");
            const id = data.edition.uuid;
            await ledger(tx, "competition.wizard.used", `competition:${id}`, 0n, actor.id, json({ token, action }), `wizard.used:${token}`);
            if (action.type === "publish") await publish(tx as PrismaClient, actor, id);
            if (action.type === "adopt") {
                const active = Math.max(0, ...data.games.filter((g) => g.status === "live" || isComplete(g)).map((g) => g.round));
                await tx.dreemycompetitions_editions.update({
                    where: { uuid: id },
                    data: {
                        workflow: json({
                            version: 1,
                            confirmed: data.edition.status === "draft" ? [] : [...SETUP_STEPS],
                            activeRound: active,
                            closedRound: Math.max(0, active - 1),
                            revision: 1,
                        }),
                    },
                });
            }
            if (action.type === "open" || action.type === "finish") {
                const round = action.type === "open" ? data.workflow.activeRound + 1 : data.workflow.activeRound;
                const workflow = {
                    ...data.workflow,
                    ...(action.type === "open" ? { activeRound: round } : { closedRound: round }),
                    revision: data.workflow.revision + 1,
                };
                await tx.dreemycompetitions_editions.update({ where: { uuid: id }, data: { workflow: json(workflow) } });
                const games = data.games.filter((g) => g.round === round);
                const delayed = data.games.filter((g) => !isComplete(g) && g.round <= round);
                await queue(tx, `wizard.table:${id}:${workflow.revision}`, data.edition.channelId, { type: "table", editionId: id });
                await queue(tx, `wizard.round:${id}:${workflow.revision}`, data.edition.channelId, {
                    ...(isPreseason(data.edition)
                        ? { type: "preseason-round", editionId: id, actorId: actor.id, round, results: action.type === "finish" }
                        : {}),
                    content: `**${data.edition.name} · rodada ${round} ${action.type === "open" ? "liberada" : "concluída"}**\n${(action.type === "open" ? games : delayed).map((g) => `${gameName(data, g.uuid)}${g.round < round || action.type === "finish" ? ` · atrasado até o fim da R${g.round + 1}` : ""}`).join("\n")}\nCapitães acompanham e escalam pelo /competicao.`,
                });
            }
            if (action.type === "simulate" || action.type === "batch") {
                for (const score of action.scores ?? []) {
                    await staffResult(
                        tx as PrismaClient,
                        actor,
                        score.fixtureId,
                        score,
                        action.type === "simulate" ? action.reason : "Simulação em lote entre bots",
                        false,
                        true,
                    );
                    await queue(tx, `simulation:${score.fixtureId}`, data.edition.channelId, {
                        content: `**Simulação da staff** · ${gameName(data, score.fixtureId)} · ${score.homeGoals}–${score.awayGoals} · forças ${data.teams.find((t) => t.uuid === data.games.find((g) => g.uuid === score.fixtureId)!.homeId)!.npcConst} × ${data.teams.find((t) => t.uuid === data.games.find((g) => g.uuid === score.fixtureId)!.awayId)!.npcConst} · responsável <@${actor.id}>.`,
                    });
                }
            }
            if (action.type === "result")
                await staffResult(tx as PrismaClient, actor, action.fixtureId, action.result, action.reason, action.special, true);
            if (action.type === "close") await closeEdition(tx as PrismaClient, actor, id, true);
            if (action.type === "reconcile") {
                const changes = await financialReview(tx, data);
                for (const c of changes) {
                    await ensureClubBudget(tx, c.team.name);
                    if (c.transfer !== 0n) {
                        await tx.dreemyeconomy_clubs.update({
                            where: { clubName: c.team.name },
                            data: { transferBalance: { increment: c.transfer } },
                        });
                        await ledger(
                            tx,
                            "competition.prize.reconcile",
                            `club:${c.team.name}`,
                            c.transfer,
                            actor.id,
                            { editionId: id, participantId: c.team.uuid },
                            `prize.reconcile:${token}:${c.team.uuid}`,
                        );
                    }
                    if (c.salaryDelta !== 0n) {
                        if (c.award) {
                            if (c.award.status === "active")
                                await tx.dreemyeconomy_clubs.update({
                                    where: { clubName: c.team.name },
                                    data: { weeklyWageCap: { increment: c.salaryDelta } },
                                });
                            await tx.dreemyeconomy_salary_awards.update({ where: { uuid: c.award.uuid }, data: { amount: c.salary } });
                        } else if (c.salary > 0n) {
                            const related = data.awards.find((a) => a.seasonId);
                            if (related?.status === "expired") throw new Error("Temporada salarial da premiação já encerrada.");
                            await tx.dreemyeconomy_salary_awards.create({
                                data: {
                                    sourceKey: `competition.salary:${id}:${c.team.uuid}`,
                                    editionId: id,
                                    participantId: c.team.uuid,
                                    clubName: c.team.name,
                                    amount: c.salary,
                                    seasonId: related?.seasonId,
                                    status: related?.status === "active" ? "active" : "pending",
                                },
                            });
                            if (related?.status === "active")
                                await tx.dreemyeconomy_clubs.update({
                                    where: { clubName: c.team.name },
                                    data: { weeklyWageCap: { increment: c.salary } },
                                });
                        }
                        await ledger(
                            tx,
                            "competition.salary.reconcile",
                            `club:${c.team.name}`,
                            c.salaryDelta,
                            actor.id,
                            { editionId: id },
                            `salary.reconcile:${token}:${c.team.uuid}`,
                        );
                    }
                }
                const rights = await tx.dreemycompetitions_entitlements.findMany({ where: { editionId: id, status: "review" } });
                if (rights.some((r) => r.targetEditionId))
                    throw new Error("Há vagas já vinculadas a outra edição. Revise os destinos antes de concluir a conciliação.");
                await tx.dreemycompetitions_entitlements.updateMany({
                    where: { editionId: id, status: "review" },
                    data: { status: "cancelled" },
                });
                await closeEdition(tx as PrismaClient, actor, id, false);
                await closeEdition(tx as PrismaClient, actor, id, true);
            }
            return id;
        },
        120_000,
    );
}
export async function setFinalOrder(db: PrismaClient, actor: StaffActor, id: string, expected: string, teamId?: string) {
    return financialTransaction(db, async (tx) => {
        const d = await wizardData(tx, actor, id);
        stale(d, expected);
        if (!["open", "review"].includes(d.edition.status) || d.games.some((g) => !isComplete(g)))
            throw new Error("Conclua todos os jogos antes de resolver o desempate final.");
        const order = teamId ? [...(d.workflow.finalOrder ?? []), teamId] : [];
        if (new Set(order).size !== order.length || order.some((id) => !d.teams.some((t) => t.uuid === id)))
            throw new Error("Clube repetido ou inválido.");
        await tx.dreemycompetitions_editions.update({
            where: { uuid: id },
            data: {
                config: json({ ...configOf(d.edition.config), tieBreakOrder: order }),
                workflow: json({ ...d.workflow, finalOrder: order, revision: d.workflow.revision + 1 }),
            },
        });
        await ledger(tx, "competition.final.order", `competition:${id}`, 0n, actor.id, { order });
    });
}
