import { formatRpAction, sampledActionTotal, rpActionEmbed } from "../rp/actionUi";
import type DreemyClient from "../client";
import type { PrismaClient } from "@prisma/client";
import { WO_MS, type RpSkillId } from "../config/rp";
import { financialTransaction, type Tx } from "../economy/wallet";
import { applyFitness } from "../rp/engine";
import { parseDice, parseTrained } from "../rp/store";
import {
    fromSideView,
    oppositionAttr,
    runStreetAction,
    sideInPossession,
    streetDefenderFor,
    toSideView,
    withPending,
    streetText,
    engineLine,
} from "../rp/streetEngine";
import { emptyDice, streetKickoffState, type SheetView, type StreetAction, type StreetMatchState, type StreetSide } from "../rp/types";
import { configOf, json } from "./config";
import { edition, queue } from "./service";
import { settleFixture, type FixtureLineup, type LineupSide } from "./settlement";
import { progressShootout } from "./penalties";

export function npcSheet(side: StreetSide, index: number, strength: number): SheetView {
    return {
        id: `npc:${side}:${index}`,
        discordId: `npc:${side}:${index}`,
        position: index === 0 ? "gk" : "ca",
        dice: emptyDice(12 + strength),
        fintas: 3,
        skillId: null,
        trained: [],
    };
}
export function matchSheet(state: StreetMatchState, id: string): SheetView | null {
    const frozen = state.competition?.sheets[id];
    if (frozen) return frozen;
    const match = /^npc:(home|away):(\d+)$/.exec(id);
    return match && state.competition
        ? npcSheet(match[1] as StreetSide, Number(match[2]), state.competition.npcConst[match[1] as StreetSide])
        : null;
}
async function buildSide(tx: Tx, participantId: string, players: string[], ready: boolean): Promise<LineupSide> {
    const participant = await tx.dreemycompetitions_participants.findUniqueOrThrow({ where: { uuid: participantId } });
    const club = participant.clubId ? await tx.dreemyrp_clubs.findUnique({ where: { uuid: participant.clubId } }) : null;
    if (!club?.ownerId) return { captain: "", players: [], sheets: [], resting: [], ready: true, clubId: participant.clubId };
    if (players.length < 1 || players.length > 7 || new Set(players).size !== players.length)
        throw new Error("Escale de 1 a 7 humanos distintos; NPC completam as vagas.");
    const members = await tx.dreemyrp_members.findMany({ where: { clubId: club.uuid, leftAt: null } }),
        ids = new Set(members.map((m) => m.discordId));
    if (players.some((id) => !ids.has(id))) throw new Error("Todos os escalados devem pertencer ao clube agora.");
    const sheets = await tx.dreemyrp_sheets.findMany({ where: { discordId: { in: [...ids] } } });
    if (players.some((id) => !sheets.find((s) => s.discordId === id) || sheets.find((s) => s.discordId === id)!.injuryGames > 0))
        throw new Error("Escalação inclui jogador sem ficha ou lesionado.");
    const views: SheetView[] = players.map((id) => {
        const s = sheets.find((sheet) => sheet.discordId === id)!;
        return {
            id: s.uuid,
            discordId: id,
            position: s.position as SheetView["position"],
            dice: parseDice(s.dice),
            fintas: s.fintas,
            skillId: s.skillId as RpSkillId | null,
            trained: parseTrained(s.trained),
        };
    });
    return {
        captain: club.ownerId,
        players,
        sheets: views,
        resting: sheets
            .filter((s) => s.injuryGames > 0 && !players.includes(s.discordId))
            .map((s) => ({ sheetId: s.uuid, games: s.injuryGames })),
        ready,
        clubId: club.uuid,
    };
}
export async function setLineup(
    db: PrismaClient,
    guildId: string,
    actorId: string,
    fixtureId: string,
    players: string[],
    confirm: boolean,
) {
    return financialTransaction(
        db,
        async (tx) => {
            const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fixtureId } }),
                e = await edition(tx, f.editionId, guildId);
            if (!["open", "review"].includes(e.status) || !["scheduled", "lobby"].includes(f.status) || e.stage !== f.stage)
                throw new Error("Jogo não está disponível para escalação.");
            if (f.scheduledAt && f.scheduledAt > new Date()) throw new Error("O jogo só pode iniciar na data marcada pela staff.");
            if (
                f.leg === 2 &&
                (e.format === "knockout" || (e.format === "groups" && f.stage > 0)) &&
                !(await tx.dreemycompetitions_fixtures.findFirst({
                    where: { editionId: e.uuid, stage: f.stage, tieId: f.tieId, leg: 1, status: { in: ["done", "wo"] } },
                }))
            )
                throw new Error("Conclua a ida primeiro.");
            const participants = await tx.dreemycompetitions_participants.findMany({ where: { uuid: { in: [f.homeId, f.awayId] } } });
            const clubs = await tx.dreemyrp_clubs.findMany({
                where: { uuid: { in: participants.flatMap((p) => (p.clubId ? [p.clubId] : [])) } },
            });
            const side: StreetSide | null =
                participants.find((p) => p.uuid === f.homeId)?.clubId === clubs.find((c) => c.ownerId === actorId)?.uuid
                    ? "home"
                    : participants.find((p) => p.uuid === f.awayId)?.clubId === clubs.find((c) => c.ownerId === actorId)?.uuid
                      ? "away"
                      : null;
            if (!side) throw new Error("Só o capitão atual de um dos clubes pode escalar.");
            const lineup = f.lineup as FixtureLineup;
            if (f.readyDeadline && f.readyDeadline < new Date()) {
                if (lineup.home) lineup.home.ready = false;
                if (lineup.away) lineup.away.ready = false;
            }
            lineup[side] = await buildSide(tx, side === "home" ? f.homeId : f.awayId, players, confirm);
            for (const name of ["home", "away"] as const) {
                const team = participants.find((p) => p.uuid === (name === "home" ? f.homeId : f.awayId))!;
                if (!clubs.find((c) => c.uuid === team.clubId)?.ownerId) lineup[name] = await buildSide(tx, team.uuid, [], true);
            }
            if (!lineup.home?.ready || !lineup.away?.ready) {
                await tx.dreemycompetitions_fixtures.update({
                    where: { uuid: fixtureId },
                    data: {
                        lineup: json(lineup),
                        status: "lobby",
                        readyDeadline:
                            f.readyDeadline && f.readyDeadline > new Date() ? f.readyDeadline : new Date(Date.now() + 10 * 60_000),
                    },
                });
                return "Escalação salva. Ambos os capitães devem confirmar em até 10 minutos com /campeonato escalar confirmar:true.";
            }
            for (const name of ["home", "away"] as const) {
                const original = lineup[name]!;
                const rebuilt = await buildSide(tx, name === "home" ? f.homeId : f.awayId, original.players, true);
                if (rebuilt.captain !== original.captain) throw new Error("O capitão mudou; confirme novamente a escalação.");
                lineup[name] = rebuilt;
            }
            const ids = [...lineup.home!.players, ...lineup.away!.players];
            if (new Set(ids).size !== ids.length) throw new Error("Um jogador não pode defender os dois clubes.");
            if (
                await tx.dreemyrp_street_matches.count({
                    where: {
                        status: { in: ["live", "lobby"] },
                        OR: [{ homePlayers: { hasSome: ids } }, { awayPlayers: { hasSome: ids } }],
                        AND: [{ OR: [{ status: "live" }, { createdAt: { gt: new Date(Date.now() - 10 * 60_000) } }] }],
                    },
                })
            )
                throw new Error("Um dos escalados já está em outra partida/amistoso.");
            if (
                await tx.dreemyrp_fixtures.count({
                    where: {
                        clubId: { in: [lineup.home!.clubId, lineup.away!.clubId].filter((v): v is string => Boolean(v)) },
                        status: "live",
                    },
                })
            )
                throw new Error("Um clube tem outro jogo oficial ativo.");
            for (const view of [...lineup.home!.sheets, ...lineup.away!.sheets]) {
                const row = await tx.dreemyrp_sheets.findUniqueOrThrow({ where: { uuid: view.id } });
                view.dice = applyFitness(view.dice, row.officialStreak);
                await tx.dreemyrp_sheets.update({ where: { uuid: view.id }, data: { dice: json(view.dice) } });
            }
            const c = configOf(e.config),
                first =
                    f.leg === 2
                        ? await tx.dreemycompetitions_fixtures.findFirst({
                              where: { editionId: e.uuid, stage: f.stage, tieId: f.tieId, leg: 1 },
                          })
                        : null;
            const home = participants.find((p) => p.uuid === f.homeId)!,
                away = participants.find((p) => p.uuid === f.awayId)!;
            const state = streetKickoffState(
                f.uuid,
                lineup.home!.captain,
                lineup.away!.captain,
                lineup.home!.players,
                lineup.away!.players,
                away.npcConst,
            );
            state.competition = {
                fixtureId: f.uuid,
                guildId: e.guildId,
                homeName: home.name,
                awayName: away.name,
                npcConst: { home: home.npcConst, away: away.npcConst },
                sheets: Object.fromEntries([...lineup.home!.sheets, ...lineup.away!.sheets].map((s) => [s.discordId, s])),
                decisive: !(e.format === "league" || (e.format === "groups" && f.stage === 0)) && (c.legs === 1 || f.leg === 2),
                extraTime: c.extraTime,
                baseline: { home: first?.awayGoals ?? 0, away: first?.homeGoals ?? 0 },
            };
            await tx.dreemyrp_street_matches.create({
                data: {
                    challengerId: actorId,
                    homeCaptain: state.homeCaptain,
                    awayCaptain: state.awayCaptain,
                    homePlayers: state.homePlayers,
                    awayPlayers: state.awayPlayers,
                    npcConst: away.npcConst,
                    competitionFixtureId: f.uuid,
                    state: json(state),
                    status: "live",
                    channelId: e.channelId,
                },
            });
            await tx.dreemycompetitions_fixtures.update({
                where: { uuid: f.uuid },
                data: { status: "live", lineup: json(lineup), readyDeadline: null },
            });
            await queue(tx, `kickoff:${f.uuid}`, e.channelId, {
                content: streetText(state, "Escalações confirmadas. Use os comandos de bola e /partida status."),
            });
            return "Partida oficial iniciada. Escalações congeladas; NPC completam as vagas.";
        },
        120_000,
    );
}
function npcAction(state: StreetMatchState): StreetAction {
    if (state.phase === "await_dribble") return { kind: "dribble", dribble: "avancar" };
    if (state.needsControl) return state.aerial ? { kind: "header", header: "dominio" } : { kind: "control" };
    if (state.deadBall === "pen" || state.deadBall === "fk") return { kind: "setPiece", piece: state.deadBall };
    if (state.deadBall === "corner") return { kind: "setPiece", piece: "corner" };
    if (state.deadBall === "throwin") return { kind: "setPiece", piece: "throwin" };
    if (state.deadBall === "goalkick") return { kind: "setPiece", piece: "gkLaunch" };
    return state.sector >= 6 ? { kind: "shot", placed: false } : { kind: "pass", pass: "short" };
}
export async function advanceCompetition(client: DreemyClient, streetId: string): Promise<void> {
    await financialTransaction(
        client.prisma,
        async (tx) => {
            const row = await tx.dreemyrp_street_matches.findUnique({ where: { uuid: streetId } });
            if (!row?.competitionFixtureId || row.status === "cancelled") return;
            const f = await tx.dreemycompetitions_fixtures.findUnique({ where: { uuid: row.competitionFixtureId } }),
                state = row.state as StreetMatchState;
            if (!f || ["done", "wo", "cancelled"].includes(f.status) || !state.competition) return;
            let changed = false;
            const messages: string[] = [];
            const meta = state.competition;
            if (state.phase === "ended" && state.endedReason === "fulltime") {
                const tied = state.humanGoals + meta.baseline.home === state.npcGoals + meta.baseline.away;
                if (meta.decisive && tied && !meta.shootout?.winner) {
                    if (meta.extraTime && state.half <= 2) {
                        Object.assign(state, {
                            half: 3,
                            actionsPerHalf: 7,
                            offensiveThisHalf: 0,
                            phase: "open",
                            endedReason: null,
                            sector: 4,
                            possession: "human",
                            ballHolder: null,
                            lastActorKey: null,
                            needsControl: false,
                            aerial: false,
                            gkOut: false,
                            consecutiveLongPass: false,
                            avancarStreak: 0,
                            lastDribble: null,
                            deadBall: "kickoff",
                            lastActionAt: Date.now(),
                        });
                        delete meta.gkOutSide;
                        messages.push("Prorrogação: dois tempos de 7 ações.");
                    } else {
                        state.phase = "penalties";
                        state.endedReason = null;
                        const makeOrder = (side: StreetSide) => {
                            const humans = side === "home" ? state.homePlayers : state.awayPlayers;
                            return [...humans, ...Array.from({ length: 7 - humans.length }, (_, i) => `npc:${side}:${i}`)];
                        };
                        meta.shootout = {
                            orders: { home: makeOrder("home"), away: makeOrder("away") },
                            ready: { home: state.homePlayers.length === 0, away: state.awayPlayers.length === 0 },
                            kicks: [],
                            since: Date.now(),
                            pending: null,
                            winner: null,
                        };
                        messages.push("Empate decisivo: pênaltis. Capitães confirmam ordem em /campeonato ordem-penaltis.");
                    }
                    changed = true;
                }
            }
            if (state.phase === "penalties" && meta.shootout) {
                if (progressShootout(state)) {
                    changed = true;
                    messages.push("Disputa de pênaltis atualizada. Consulte /campeonato jogo.");
                }
            }
            for (let steps = 0; steps < 1 && state.phase !== "ended" && state.phase !== "penalties" && !state.pendingAction; steps++) {
                const side = sideInPossession(state),
                    humans = side === "home" ? state.homePlayers : state.awayPlayers;
                if (humans.length) break;
                const sheet = npcSheet(side, 1, meta.npcConst[side]),
                    action = npcAction(state),
                    view = {
                        ...toSideView(state, side),
                        lastActorKey: null,
                        ballHolder: state.ballHolder ? { kind: "sheet" as const, sheetId: sheet.id, controllerId: sheet.discordId } : null,
                    };
                const defenderAttr = oppositionAttr(action),
                    defender = defenderAttr ? streetDefenderFor(state, Object.values(meta.sheets), defenderAttr) : null;
                const check = runStreetAction(view, sheet, action, () => 0.5);
                if (!check.ok) break;
                if (defender) {
                    const pending = withPending(state, defender, sheet.discordId, action);
                    pending.pendingAction!.attackSample = Math.random();
                    Object.assign(state, pending);
                    messages.push(
                        formatRpAction(action, sheet, view, view, "", {
                            pendingId: defender.sheet.discordId,
                            rolled: sampledActionTotal(action, sheet, view, pending.pendingAction!.attackSample) ?? undefined,
                            scoreboard: streetText(state, "").trim(),
                        }),
                    );
                    changed = true;
                    break;
                }
                const result = runStreetAction(view, sheet, action);
                if (!result.ok) break;
                Object.assign(state, fromSideView(result.state, side, state));
                changed = true;
                messages.push(
                    formatRpAction(action, sheet, view, result.state, engineLine(result.text), {
                        scoreboard: streetText(state, "").trim(),
                    }),
                );
            }
            if (state.phase === "ended" && state.endedReason === "fulltime") {
                const tied = state.humanGoals + meta.baseline.home === state.npcGoals + meta.baseline.away;
                if (!meta.decisive || !tied || meta.shootout?.winner) {
                    const homePens = meta.shootout ? meta.shootout.kicks.filter((k) => k.side === "home" && k.scored).length : undefined,
                        awayPens = meta.shootout ? meta.shootout.kicks.filter((k) => k.side === "away" && k.scored).length : undefined;
                    await settleFixture(
                        tx,
                        f,
                        { homeGoals: state.humanGoals, awayGoals: state.npcGoals, homePenalties: homePens, awayPenalties: awayPens },
                        "system",
                        "Partida oficial disputada.",
                        true,
                    );
                    changed = true;
                }
            }
            if (changed) {
                await tx.dreemyrp_street_matches.update({
                    where: { uuid: streetId },
                    data: { state: json(state), status: state.phase === "ended" ? "done" : "live" },
                });
                if (messages.length)
                    await queue(tx, `live:${f.uuid}:${Date.now()}`, row.channelId!, {
                        embeds: [rpActionEmbed(messages.join("\n")).toJSON()],
                    });
            }
            if (state.phase !== "ended" && Date.now() - state.lastActionAt >= WO_MS && !f.staleNotifiedAt) {
                await tx.dreemycompetitions_fixtures.update({ where: { uuid: f.uuid }, data: { staleNotifiedAt: new Date() } });
                await queue(tx, `stale:${f.uuid}`, row.channelId!, {
                    content: `Jogo \`${f.uuid}\` sem ação ofensiva há 24h. Staff deve remarcar, orientar retomada ou confirmar W.O.; jogo continua pendente.`,
                });
            }
        },
        120_000,
    );
}
export async function recoverCompetitionDefense(client: DreemyClient, streetId: string): Promise<void> {
    const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: streetId } });
    if (row?.competitionFixtureId) {
        const { settleIfOverdue } = await import("../rp/streetPlay");
        await settleIfOverdue(client, row);
    }
}
