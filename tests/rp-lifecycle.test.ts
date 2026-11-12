import Amistoso, { handleStreetComponent } from "../src/commands/rp/amistosoCommand";
import Partida from "../src/commands/rp/partidaCommand";
import Goleiro from "../src/commands/rp/goleiroCommand";
import { startScheduledMatch } from "../src/rp/scheduledMatch";
import { blockingParticipation } from "../src/rp/participation";
import { liveForUser } from "../src/rp/live";
import { streetAct, resolvePending } from "../src/rp/streetPlay";
import { botAction } from "../src/rp/streetBots";
import { advanceFriendlyBots } from "../src/rp/streetRuntime";
import { activeBots, characterSheet } from "../src/rp/streetRoster";
import { withSelectedActor } from "../src/rp/actorContext";
import { withActionRoll } from "../src/rp/rollRandom";
import { sideInPossession } from "../src/rp/streetEngine";
import { setLineup, advanceCompetition } from "../src/competitions/live";
import { DEFAULT_CONFIG } from "../src/competitions/config";
import { penaltyOrder, takePenalty, keeper } from "../src/competitions/penalties";
import { playerCareer } from "../src/competitions/career";
import { staffResult } from "../src/competitions/settlement";
import { WO_MS } from "../src/config/rp";
import { publishOverview } from "../src/rp/overviewPublisher";
import { STREET_REACTION_MS } from "../src/rp/streetEngine";
import { STREET_LOBBY_MS } from "../src/rp/streetMatch";
import type { dreemyrp_fixtures } from "@prisma/client";
import { lifecycleHarness } from "./helpers/rpLifecycleHarness";

type Harness = ReturnType<typeof lifecycleHarness>;
beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-09T12:00:00Z"));
    jest.spyOn(Math, "random").mockReturnValue(0.65);
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
});

async function startFriendly(h: Harness, opponent?: string) {
    const interaction = h.interaction();
    interaction.options.getUser = () => (opponent ? ({ id: opponent, bot: false } as never) : null);
    await new Amistoso().handleExecution(h.client(), interaction as never);
    const id = h.rows("dreemyrp_street_matches").at(-1)!.uuid as string;
    if (opponent) await handleStreetComponent(h.client(), h.interaction(opponent, `street:accept:${id}`) as never);
    await handleStreetComponent(h.client(), h.interaction("a", `street:ready:${id}:home`) as never);
    if (opponent) await handleStreetComponent(h.client(), h.interaction(opponent, `street:ready:${id}:away`) as never);
    expect(h.rows("dreemyrp_street_matches").find((row) => row.uuid === id)?.status).toBe("live");
    return id;
}

function assignNarrators(h: Harness, id: string) {
    const state = h.street(id);
    for (const side of ["home", "away"] as const) {
        const captain = side === "home" ? state.homeCaptain : state.awayCaptain;
        if (state.narration?.modes[side] === "manual")
            for (const npc of activeBots(state, side)) state.narration.assignments[npc.discordId] = captain;
    }
    h.patch("dreemyrp_street_matches", id, { state });
}

/** Percorre as 42 ações reais e as respostas defensivas; não injeta estado encerrado. */
async function playFullMatch(h: Harness, id: string) {
    let defenses = 0;
    for (let step = 0; step < 240; step++) {
        const state = h.street(id);
        if (state.phase === "ended") return { defenses, state };
        jest.setSystemTime(Date.now() + 16_000);
        if (state.pendingAction) {
            const character = state.pendingDefenderId ?? state.pendingControllerId!;
            const userId = state.pendingControllerId!;
            const result = await withSelectedActor(
                { matchId: id, characterId: character, userId, revision: state.narration?.revision ?? 0 },
                () => withActionRoll(0.1, 0, () => resolvePending(h.client(), id, userId, "desarme")),
            );
            expect(result).toMatchObject({ ok: true });
            defenses++;
        } else {
            const side = sideInPossession(state);
            if (state.narration?.modes[side] === "automatic") {
                await advanceFriendlyBots(h.client(), id);
                continue;
            }
            const humans = side === "home" ? state.homePlayers : state.awayPlayers;
            const roster = [...humans.map((user) => characterSheet(state, user)!), ...activeBots(state, side)];
            const holderId = state.ballHolder?.kind === "sheet" ? state.ballHolder.sheetId : null;
            const holder = roster.find((sheet) => sheet.id === holderId);
            let action = botAction(state);
            if (
                holder &&
                state.phase !== "await_dribble" &&
                !state.needsControl &&
                !state.deadBall &&
                state.lastActorKey === `s:${holder.id}`
            )
                action = { kind: "pass", pass: "short" };
            const actor =
                (action.kind === "setPiece" && action.piece === "gkLaunch" ? roster.find((sheet) => sheet.position === "gk") : holder) ??
                roster.find((sheet) => `s:${sheet.id}` !== state.lastActorKey && sheet.position !== "gk") ??
                roster[0];
            const userId = actor.discordId.startsWith("npc:") ? state.narration!.assignments[actor.discordId] : actor.discordId;
            const target =
                roster.find((sheet) => sheet.id !== actor.id && sheet.position !== "gk") ?? roster.find((sheet) => sheet.id !== actor.id);
            const interaction = h.interaction(userId);
            await withSelectedActor(
                {
                    matchId: id,
                    characterId: actor.discordId,
                    userId,
                    revision: state.narration?.revision ?? 0,
                    targetId: target?.discordId,
                },
                () => withActionRoll(0.85, 0, () => streetAct(h.client(), interaction as never, `street:${id}`, action)),
            );
            if (JSON.stringify(h.street(id)) === JSON.stringify(state))
                throw new Error(`Ação sem progresso: ${JSON.stringify(interaction.editReply.mock.calls)}`);
        }
    }
    const last = h.street(id);
    throw new Error(`Partida não encerrou: tempo ${last.half}, ação ${last.offensiveThisHalf}, fase ${last.phase}.`);
}

function scheduled(h: Harness) {
    for (const id of ["a", "c", "rest"]) {
        h.player(id);
        h.seed("dreemyrp_members", { clubId: "club", discordId: id, leftAt: null });
    }
    h.patch("dreemyrp_sheets", "sheet-rest", { injuryGames: 2 });
    h.seed("dreemyrp_clubs", { uuid: "club", ownerId: "a", name: "Clube" });
    h.seed("dreemyrp_fixtures", {
        uuid: "fixture",
        clubId: "club",
        status: "open",
        competition: "Liga",
        round: "1",
        npcConst: 0,
        npcName: "NPC",
    });
    return h.rows("dreemyrp_fixtures")[0] as unknown as dreemyrp_fixtures;
}

async function competition(h: Harness, format = "league", extraTime = false) {
    for (const [club, owner, players] of [
        ["club-home", "a", ["a", "c"]],
        ["club-away", "b", ["b", "d"]],
    ] as const) {
        h.seed("dreemyrp_clubs", { uuid: club, ownerId: owner, name: club });
        for (const id of players) {
            h.player(id);
            h.seed("dreemyrp_members", { clubId: club, discordId: id, leftAt: null });
        }
    }
    h.seed("dreemycompetitions_editions", {
        uuid: "edition",
        guildId: "guild",
        channelId: "channel",
        status: "open",
        stage: 0,
        name: "Copa teste",
        season: "2026",
        format,
        workflow: {},
        config: { ...DEFAULT_CONFIG, extraTime },
    });
    for (const side of ["home", "away"])
        h.seed("dreemycompetitions_participants", { uuid: side, editionId: "edition", clubId: `club-${side}`, name: side, npcConst: 0 });
    h.seed("dreemycompetitions_fixtures", {
        uuid: "official",
        editionId: "edition",
        homeId: "home",
        awayId: "away",
        stage: 0,
        round: 1,
        leg: 1,
        status: "scheduled",
        lineup: {},
        revision: 0,
        effectsApplied: false,
    });
    await setLineup(h.client().prisma, "guild", "a", "official", ["a", "c"], true);
    expect(h.rows("dreemycompetitions_fixtures")[0].status).toBe("lobby");
    await setLineup(h.client().prisma, "guild", "b", "official", ["b", "d"], true);
    const id = h.rows("dreemyrp_street_matches")[0].uuid as string;
    assignNarrators(h, id);
    return id;
}

describe("ciclos conectados de partidas", () => {
    it("cadastro do amistoso → pronto → 42 ações/defesas → fim → jogador consegue iniciar outro", async () => {
        const h = lifecycleHarness();
        h.player("a");
        const id = await startFriendly(h);
        assignNarrators(h, id);
        expect(await blockingParticipation(h.client().prisma, ["a"])).toBe("a");
        const result = await playFullMatch(h, id);
        expect(result.state).toMatchObject({ phase: "ended", endedReason: "fulltime", half: 2, offensiveThisHalf: 21 });
        expect(result.defenses).toBeGreaterThan(0);
        expect(await blockingParticipation(h.client().prisma, ["a"])).toBeNull();
        expect(await liveForUser(h.client(), "a")).toBeNull();
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        h.send.mockRejectedValueOnce(new Error("Discord summary unavailable"));
        expect(await publishOverview(h.client(), "street", id)).toBe(false);
        expect(await blockingParticipation(h.client().prisma, ["a"])).toBeNull();
        jest.setSystemTime(h.street(id).overview!.publicationNextAt!);
        expect(await publishOverview(h.client(), "street", id)).toBe(true);
        expect(await publishOverview(h.client(), "street", id)).toBe(false);
        expect(h.street(id).overview?.publication).toBe("sent");
        expect(await startFriendly(h)).not.toBe(id);
    });

    it("fim oficial → falha nos efeitos → reinício → recuperação → XP único e clube liberado", async () => {
        const h = lifecycleHarness();
        const fixture = scheduled(h);
        const started = await startScheduledMatch(h.client(), fixture, "a", "guild", "channel");
        assignNarrators(h, started.uuid);
        h.failNext("dreemyrp_fixtures.update");
        await expect(playFullMatch(h, started.uuid)).rejects.toThrow("Injected failure");
        expect(h.rows("dreemyrp_street_matches")[0].status).toBe("done");
        expect(h.rows("dreemyrp_fixtures")[0].status).toBe("live");
        expect(h.rows("dreemyeconomy_ledger")).toHaveLength(0);
        jest.clearAllTimers();
        let recovery!: typeof import("../src/rp/settlement");
        jest.isolateModules(() => {
            recovery = jest.requireActual("../src/rp/settlement");
        });
        await recovery.recoverMatchEffects(h.client());
        await recovery.recoverMatchEffects(h.client());
        expect(h.rows("dreemyrp_fixtures")[0].status).toBe("done");
        expect(h.rows("dreemyrp_sheets").map((row) => [row.discordId, row.xp, row.injuryGames])).toEqual([
            ["a", 1, 0],
            ["c", 1, 0],
            ["rest", 0, 1],
        ]);
        expect(h.rows("dreemyeconomy_ledger")).toHaveLength(3);
        expect(await blockingParticipation(h.client().prisma, ["a", "c"])).toBeNull();
        expect(await liveForUser(h.client(), "a")).toBeNull();
        const status = h.interaction();
        await new Partida().handleExecution(h.client(), status as never);
        expect(JSON.stringify(status.reply.mock.calls)).toContain("Partida encerrada");
    });

    it("escalações de competição → jogo completo → falha no resultado → reinício → resultado/carreira/XP únicos", async () => {
        const h = lifecycleHarness();
        const id = await competition(h);
        h.failNext("dreemycompetitions_results.create");
        await expect(playFullMatch(h, id)).rejects.toThrow("Injected failure");
        expect(h.rows("dreemyrp_street_matches")[0].status).toBe("done");
        expect(h.rows("dreemycompetitions_fixtures")[0].status).toBe("live");
        let recovered!: typeof import("../src/competitions/live");
        jest.isolateModules(() => {
            recovered = jest.requireActual("../src/competitions/live");
        });
        await recovered.advanceCompetition(h.client(), id);
        await recovered.advanceCompetition(h.client(), id);
        expect(h.rows("dreemycompetitions_fixtures")[0]).toMatchObject({ status: "done", revision: 1 });
        expect(h.rows("dreemycompetitions_results")).toHaveLength(1);
        expect(h.rows("dreemyeconomy_ledger").filter((row) => row.kind === "competition.xp")).toHaveLength(4);
        expect(h.rows("dreemyrp_sheets").map((row) => row.xp)).toEqual([1, 1, 1, 1]);
        expect(await blockingParticipation(h.client().prisma, ["a", "b", "c", "d"])).toBeNull();
        expect((await playerCareer(h.client().prisma, "guild", "a")).total.games).toBe(1);
    });

    it("retoma empate decisivo → prorrogação → pênaltis → resultado e liberação", async () => {
        const h = lifecycleHarness();
        const id = await competition(h, "knockout", true);
        const atFulltime = { ...h.street(id), phase: "ended", endedReason: "fulltime", half: 2, offensiveThisHalf: 21 };
        h.patch("dreemyrp_street_matches", id, { status: "done", state: atFulltime });
        await advanceCompetition(h.client(), id);
        expect(h.street(id)).toMatchObject({ phase: "open", half: 3, actionsPerHalf: 7 });
        h.patch("dreemyrp_street_matches", id, {
            status: "done",
            state: { ...h.street(id), phase: "ended", endedReason: "fulltime", half: 4 },
        });
        await advanceCompetition(h.client(), id);
        expect(h.street(id).phase).toBe("penalties");
        for (const side of ["home", "away"] as const) {
            const state = h.street(id);
            const humans = side === "home" ? state.homePlayers : state.awayPlayers;
            await penaltyOrder(h.client().prisma, "guild", side === "home" ? "a" : "b", "official", humans);
        }
        for (let step = 0; step < 24 && h.street(id).phase !== "ended"; step++) {
            const state = h.street(id),
                shootout = state.competition!.shootout!;
            const side = shootout.pending
                ? shootout.pending.side === "home"
                    ? "away"
                    : "home"
                : shootout.kicks.length % 2 === 0
                  ? "home"
                  : "away";
            const character = shootout.pending
                ? keeper(state, side).discordId
                : shootout.orders[side][shootout.kicks.filter((kick) => kick.side === side).length % shootout.orders[side].length];
            const userId = character.startsWith("npc:") ? state.narration!.assignments[character] : character;
            const sample = shootout.pending ? (side === "home" ? 0.95 : 0) : side === "home" ? 0.95 : 0;
            await withSelectedActor({ matchId: id, characterId: character, userId, revision: 0 }, () =>
                withActionRoll(sample, 0, () => takePenalty(h.client().prisma, "guild", userId, "official", Boolean(shootout.pending))),
            );
            await advanceCompetition(h.client(), id);
        }
        expect(h.street(id)).toMatchObject({ phase: "ended", competition: { shootout: { winner: "home" } } });
        expect(h.rows("dreemycompetitions_fixtures")[0]).toMatchObject({ status: "done", homePenalties: 3, awayPenalties: 0, revision: 1 });
        expect(await blockingParticipation(h.client().prisma, ["a", "b"])).toBeNull();
    });

    it("competição após 24h → aviso único → W.O. da staff → liberação sem XP", async () => {
        const h = lifecycleHarness();
        const id = await competition(h);
        jest.setSystemTime(Date.now() + WO_MS + 1);
        await advanceFriendlyBots(h.client(), id);
        await advanceCompetition(h.client(), id);
        await advanceCompetition(h.client(), id);
        expect(h.rows("dreemycompetitions_fixtures")[0].status).toBe("live");
        expect(h.rows("dreemycompetitions_outbox").filter((row) => row.sourceKey === "stale:official")).toHaveLength(1);
        expect(await blockingParticipation(h.client().prisma, ["a"])).toBe("a");
        await staffResult(
            h.client().prisma,
            { id: "staff", guildId: "guild", staff: true },
            "official",
            { homeGoals: 3, awayGoals: 0, wo: true },
            "Ausência confirmada",
        );
        await advanceCompetition(h.client(), id);
        expect(h.rows("dreemycompetitions_fixtures")[0]).toMatchObject({ status: "wo", revision: 1 });
        expect(h.rows("dreemyrp_sheets").map((row) => row.xp)).toEqual([0, 0, 0, 0]);
        expect(await blockingParticipation(h.client().prisma, ["a", "b"])).toBeNull();
        expect(await liveForUser(h.client(), "a")).toBeNull();
    });

    it("falha ao gravar uma ação mantém o estado e permite repetir sem duplicação", async () => {
        const h = lifecycleHarness();
        h.player("a");
        const id = await startFriendly(h);
        const before = h.street(id);
        h.failNext("dreemyrp_street_matches.updateMany");
        await expect(
            withActionRoll(0.85, 0, () => streetAct(h.client(), h.interaction() as never, `street:${id}`, { kind: "pass", pass: "short" })),
        ).rejects.toThrow("Injected failure");
        expect(h.street(id)).toEqual(before);
        await withActionRoll(0.85, 0, () =>
            streetAct(h.client(), h.interaction() as never, `street:${id}`, { kind: "pass", pass: "short" }),
        );
        expect(h.street(id).offensiveThisHalf).toBe(1);
    });

    it("amistoso iniciado → 24h → recuperação após reinício → novo amistoso permitido", async () => {
        const h = lifecycleHarness();
        h.player("a");
        const id = await startFriendly(h);
        jest.clearAllTimers();
        const expiredAt = Date.now() + WO_MS + 1;
        let recovered!: typeof import("../src/rp/streetRuntime");
        jest.isolateModules(() => {
            recovered = jest.requireActual("../src/rp/streetRuntime");
        });
        jest.useFakeTimers();
        jest.setSystemTime(expiredAt);
        h.send.mockClear();
        h.send.mockRejectedValueOnce(new Error("Discord unavailable"));
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        await recovered.advanceFriendlyBots(h.client(), id);
        expect(h.rows("dreemyrp_street_matches")[0].status).toBe("done");
        expect(h.street(id)).toMatchObject({ phase: "ended", endedReason: "wo" });
        expect(await blockingParticipation(h.client().prisma, ["a"])).toBeNull();
        expect(h.street(id).botDelivery).toMatchObject({ kind: "wo", status: "pending", attempts: 1 });
        const nextAt = h.street(id).botDelivery!.nextAt;
        jest.isolateModules(() => {
            recovered = jest.requireActual("../src/rp/streetRuntime");
        });
        jest.useFakeTimers();
        jest.setSystemTime(nextAt);
        await recovered.advanceFriendlyBots(h.client(), id);
        await recovered.advanceFriendlyBots(h.client(), id);
        expect(h.street(id).botDelivery).toMatchObject({ status: "sent", attempts: 2 });
        expect(h.send).toHaveBeenCalledTimes(2);
        expect(await startFriendly(h)).not.toBe(id);
    });

    it.each(["atual", "legado"])("mantém a defesa aberta no prazo após um ataque %s perto do W.O.", async (version) => {
        const h = lifecycleHarness();
        h.player("a");
        h.player("b");
        const id = await startFriendly(h, "b");
        const state = h.street(id);
        h.patch("dreemyrp_street_matches", id, { state: { ...state, sector: 7, deadBall: null } });
        const attackAt = state.lastActionAt + WO_MS - 60_000;
        jest.setSystemTime(attackAt);
        await withActionRoll(0.95, 0, () =>
            streetAct(h.client(), h.interaction() as never, `street:${id}`, { kind: "shot", placed: false }),
        );
        const pending = h.street(id);
        expect(pending).toMatchObject({ lastActionAt: attackAt, pendingSince: attackAt, pendingControllerId: "b" });
        if (version === "legado") h.patch("dreemyrp_street_matches", id, { state: { ...pending, lastActionAt: state.lastActionAt } });
        jest.setSystemTime(state.lastActionAt + WO_MS + 1);
        await advanceFriendlyBots(h.client(), id);
        expect(h.rows("dreemyrp_street_matches")[0].status).toBe("live");
        expect(h.street(id).pendingControllerId).toBe("b");
        expect(await resolvePending(h.client(), id, "b", "desarme")).toMatchObject({ ok: true });
        expect(h.street(id).endedReason).toBeNull();
    });

    it("ação do goleiro expirada mantém estado, status e liberação consistentes", async () => {
        const h = lifecycleHarness();
        h.player("a");
        h.patch("dreemyrp_sheets", "sheet-a", { position: "gk" });
        const id = await startFriendly(h);
        h.patch("dreemyrp_street_matches", id, { state: { ...h.street(id), possession: "npc", sector: 6, deadBall: null } });
        jest.setSystemTime(Date.now() + WO_MS + 1);
        const interaction = { ...h.interaction(), options: { getString: () => "sair" } };
        await new Goleiro().handleExecution(h.client(), interaction as never);
        expect(h.street(id)).toMatchObject({ phase: "ended", endedReason: "wo" });
        expect(h.rows("dreemyrp_street_matches")[0].status).toBe("done");
        expect(await blockingParticipation(h.client().prisma, ["a"])).toBeNull();
    });

    it("falha da resposta Discord → ataque preservado → reinício sem timers → aviso de defesa → término", async () => {
        const h = lifecycleHarness();
        h.player("a");
        h.player("b");
        const id = await startFriendly(h, "b");
        h.patch("dreemyrp_street_matches", id, { state: { ...h.street(id), sector: 7, deadBall: null, half: 2, offensiveThisHalf: 20 } });
        const attack = h.interaction();
        attack.editReply.mockRejectedValueOnce(new Error("Discord unavailable"));
        await expect(
            withActionRoll(0.95, 0, () => streetAct(h.client(), attack as never, `street:${id}`, { kind: "shot", placed: false })),
        ).rejects.toThrow("Discord unavailable");
        const pending = h.street(id).pendingAction;
        expect(pending?.attackSample).toBe(0.95);
        const beforeRestart = Date.now();
        jest.clearAllTimers();
        let play!: typeof import("../src/rp/streetPlay");
        jest.isolateModules(() => {
            play = jest.requireActual("../src/rp/streetPlay");
        });
        jest.useFakeTimers();
        jest.setSystemTime(beforeRestart);
        const row = h.rows("dreemyrp_street_matches")[0];
        await play.settleIfOverdue(h.client(), row as never);
        await jest.advanceTimersByTimeAsync(STREET_REACTION_MS + 1);
        expect(h.street(id)).toMatchObject({ rolloverOffered: true, pendingAction: { attackSample: 0.95 } });
        expect(h.street(id).humanGoals).toBe(0);
        for (let step = 0; step < 3 && h.street(id).pendingAction; step++) await play.resolvePending(h.client(), id, "b", "desarme");
        expect(h.street(id).phase).toBe("ended");
        expect(await blockingParticipation(h.client().prisma, ["a", "b"])).toBeNull();
    });

    it.each(["reject", "expired"])("desafio %s libera os jogadores e permite outro desafio", async (mode) => {
        const h = lifecycleHarness();
        h.player("a");
        h.player("b");
        const challenge = h.interaction();
        challenge.options.getUser = () => ({ id: "b", bot: false }) as never;
        await new Amistoso().handleExecution(h.client(), challenge as never);
        const id = h.rows("dreemyrp_street_matches")[0].uuid as string;
        if (mode === "expired") {
            jest.clearAllTimers();
            jest.setSystemTime(Date.now() + STREET_LOBBY_MS + 1);
        }
        await handleStreetComponent(h.client(), h.interaction("b", `street:reject:${id}`) as never);
        expect(h.rows("dreemyrp_street_matches")[0].status).toBe("cancelled");
        expect(await blockingParticipation(h.client().prisma, ["a", "b"])).toBeNull();
        expect(await startFriendly(h, "b")).not.toBe(id);
    });

    it("status usa a partida legada mais recente em vez de um jogo histórico", async () => {
        const h = lifecycleHarness();
        scheduled(h);
        const { kickoffState } = jest.requireActual<typeof import("../src/rp/types")>("../src/rp/types");
        h.seed("dreemyrp_lives", {
            uuid: "old",
            clubId: "club",
            state: { ...kickoffState("old", 0), phase: "ended", endedReason: "fulltime" },
        });
        h.seed("dreemyrp_lives", { uuid: "current", clubId: "club", state: { ...kickoffState("current", 0), humanGoals: 4 } });
        // Publicar o resumo antigo pode atualizar updatedAt depois de a partida atual começar.
        h.patch("dreemyrp_lives", "old", {});
        const interaction = h.interaction();
        await new Partida().handleExecution(h.client(), interaction as never);
        expect(JSON.stringify(interaction.reply.mock.calls)).toContain("4–0");
    });
});
