import * as rankings from "../src/competitions/playerRankings";
import * as playerActions from "../src/commands/rp/campeonatoCommand";
import {
    EmbedBuilder,
    type ChatInputCommandInteraction,
    type StringSelectMenuInteraction,
    type ButtonInteraction,
    type UserSelectMenuInteraction,
} from "discord.js";
import type DreemyClient from "../src/client";
import CompetitionCommand from "../src/commands/rp/competicaoCommand";
import { handlePlayerCompetitionPanel, PLAYER_PANEL_PREFIX, preseasonRoundNotice } from "../src/competitions/playerPanel";
import { snapshot } from "../src/competitions/service";
import { tablePayload } from "../src/competitions/ui";
import { setLineup } from "../src/competitions/live";
import { penaltyOrder } from "../src/competitions/penalties";
import { announceCompetitionPenaltyRoll } from "../src/rp/rollFlow";
import { preseasonPoster } from "../src/ui/roundPoster";
import { DEFAULT_CONFIG } from "../src/competitions/config";
import { streetKickoffState } from "../src/rp/types";

jest.mock("../src/ui/roundPoster", () => ({
    ...jest.requireActual("../src/ui/roundPoster"),
    preseasonPoster: jest.fn().mockResolvedValue(Buffer.from("preseason poster")),
}));
jest.mock("../src/competitions/service", () => ({ ...jest.requireActual("../src/competitions/service"), snapshot: jest.fn() }));
jest.mock("../src/competitions/ui", () => ({ ...jest.requireActual("../src/competitions/ui"), tablePayload: jest.fn() }));
jest.mock("../src/competitions/live", () => ({ ...jest.requireActual("../src/competitions/live"), setLineup: jest.fn() }));
jest.mock("../src/competitions/penalties", () => ({ ...jest.requireActual("../src/competitions/penalties"), penaltyOrder: jest.fn() }));
jest.mock("../src/rp/rollFlow", () => ({ ...jest.requireActual("../src/rp/rollFlow"), announceCompetitionPenaltyRoll: jest.fn() }));
jest.mock("../src/security/authorization", () => ({
    isUserBlacklisted: jest.fn(async () => false),
    isAdminInteraction: jest.fn(() => false),
}));
const captain = "111111111111111111",
    teammate = "222222222222222222",
    opponent = "333333333333333333";
function harness() {
    const data = {
        edition: { uuid: "e", guildId: "g", name: "Brasileirão", season: "2026", status: "open", format: "league" },
        config: DEFAULT_CONFIG,
        teams: [
            { uuid: "home", name: "Flamengo" },
            { uuid: "away", name: "Palmeiras" },
        ],
        games: [
            {
                uuid: "f",
                editionId: "e",
                homeId: "home",
                awayId: "away",
                round: 1,
                status: "scheduled",
                lineup: {},
                homeGoals: null,
                awayGoals: null,
            },
        ],
    };
    const state = {
        ...streetKickoffState("f", captain, opponent, [captain, teammate], [opponent], 0),
        phase: "penalties",
        competition: {
            fixtureId: "f",
            guildId: "g",
            homeName: "Flamengo",
            awayName: "Palmeiras",
            npcConst: { home: 0, away: 0 },
            sheets: {},
            decisive: true,
            extraTime: false,
            baseline: { home: 0, away: 0 },
            shootout: {
                orders: { home: [captain, teammate], away: [opponent] },
                ready: { home: false, away: false },
                kicks: [],
                pending: null,
                winner: null,
                since: 1,
            },
        },
    };
    const editions = jest.fn(async () => [data.edition]);
    const client = {
        prisma: {
            dreemycompetitions_editions: { findMany: editions },
            dreemyrp_street_matches: { findUnique: jest.fn(async () => ({ uuid: "live", state })) },
            dreemycompetitions_fixtures: { findUniqueOrThrow: jest.fn(async () => data.games[0]) },
            dreemycompetitions_entitlements: { findMany: jest.fn(async () => []) },
        },
    } as unknown as DreemyClient;
    jest.mocked(snapshot).mockImplementation(async (_db, id, guild) => {
        if (id !== "e" || guild !== "g") throw new Error("Competição de outro servidor.");
        return data as unknown as Awaited<ReturnType<typeof snapshot>>;
    });
    jest.mocked(tablePayload).mockResolvedValue({
        embeds: [new EmbedBuilder().setTitle("Tabela real do Brasileirão")],
        files: [],
        attachments: [],
        components: [],
    } as Awaited<ReturnType<typeof tablePayload>>);
    jest.mocked(setLineup).mockResolvedValue("Partida oficial iniciada. Escalações congeladas; NPC completam as vagas.");
    jest.mocked(penaltyOrder).mockResolvedValue("Ordem confirmada.");
    let latest: Record<string, unknown> = {};
    type WireRow = { components: Record<string, unknown>[] };
    function jsonRows() {
        return (latest.components as { toJSON(): WireRow }[]).map((r) => r.toJSON());
    }
    function custom(op: string) {
        const c = jsonRows()
            .flatMap((r) => r.components)
            .find((c) => String(c.custom_id).startsWith(`${PLAYER_PANEL_PREFIX}${op}:`));
        if (!c) throw new Error(`Missing control ${op}`);
        return String(c.custom_id);
    }
    async function open() {
        const i = {
            user: { id: captain },
            guildId: "g",
            reply: jest.fn(async (payload) => {
                latest = payload;
            }),
        };
        await new CompetitionCommand().handleExecution(client, i as unknown as ChatInputCommandInteraction);
        return i;
    }
    async function click(op: string, values?: string[], actor = captain, privateSource = false, rawId?: string) {
        const i = {
            customId: rawId ?? custom(op),
            user: { id: actor },
            guildId: "g",
            message: { flags: { has: () => privateSource } },
            deferred: false,
            replied: false,
            ...(values ? { values } : {}),
            deferUpdate: jest.fn(async () => {
                i.deferred = true;
            }),
            deferReply: jest.fn(async () => {
                i.deferred = true;
            }),
            reply: jest.fn(async (payload) => {
                latest = payload;
                i.replied = true;
            }),
            editReply: jest.fn(async (payload) => {
                latest = payload;
            }),
        };
        await handlePlayerCompetitionPanel(
            client,
            i as unknown as ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction,
        );
        return i;
    }
    return { client, data, state, editions, open, click, custom, latest: () => latest, jsonRows };
}
beforeEach(() => jest.clearAllMocks());
it("opens publicly, asks for a competition, then renders the real classification inside the panel", async () => {
    const h = harness();
    const initial = await h.open();
    expect(initial.reply.mock.calls[0][0].flags).toBeUndefined();
    expect(JSON.stringify(h.latest())).not.toContain("/campeonato");
    expect(
        h
            .jsonRows()
            .flatMap((r) => r.components)
            .some((c) => c.type === 3 && c.placeholder === "Selecione a competição"),
    ).toBe(true);
    await h.click("edition-first");
    expect(tablePayload).toHaveBeenCalledWith(h.client, "e", "g", 0);
    expect(JSON.stringify(h.latest())).toContain("Tabela real do Brasileirão");
    expect(h.latest().embeds).toHaveLength(1);
    expect(h.latest().files).toHaveLength(0);
});
it("shows the calendar without a fixture selector", async () => {
    const h = harness();
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["jogos"]);
    expect(h.latest().files).toHaveLength(1);
    expect(JSON.stringify(h.latest())).not.toContain("Escolha a partida");
});
it("selects humans using Discord controls and submits a lineup only on confirmation", async () => {
    const h = harness();
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["escalar"]);
    await h.click("fixture", ["f"]);
    expect(setLineup).not.toHaveBeenCalled();
    await h.click("players", [captain, teammate]);
    expect(setLineup).not.toHaveBeenCalled();
    await h.click("save");
    expect(setLineup).toHaveBeenLastCalledWith(h.client.prisma, "g", captain, "f", [captain, teammate], false);
    await h.click("confirm");
    expect(setLineup).toHaveBeenLastCalledWith(h.client.prisma, "g", captain, "f", [captain, teammate], true);
});
it("assembles penalty order one player at a time and preserves the chosen order", async () => {
    const h = harness();
    h.data.edition.format = "knockout";
    h.data.games[0].status = "live";
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["ordem-penaltis"]);
    await h.click("fixture", ["f"]);
    await h.click("order-player", [teammate]);
    await h.click("order-player", [captain]);
    expect(penaltyOrder).not.toHaveBeenCalled();
    await h.click("order-confirm");
    expect(penaltyOrder).toHaveBeenCalledWith(h.client.prisma, "g", captain, "f", [teammate, captain]);
});
it("shows the four public menu actions only after edition selection", async () => {
    const h = harness();
    const options = () => h.jsonRows()[0].components[0].options as { value: string }[];
    const visible = ["ver", "artilharia", "assistencias", "jogos"];
    await h.open();
    expect(JSON.stringify(h.latest())).not.toContain("Escolha uma ação da competição");
    expect(JSON.stringify(h.latest())).not.toMatch(/Escalação|Vagas e destinos|Ordem dos pênaltis|Disputa de pênaltis|Detalhes da partida/);
    await h.click("edition-first");
    expect(options().map((option) => option.value)).toEqual(visible);
    await h.click("change-edition");
    expect(h.custom("edition-first")).toBeDefined();
});
it("rejects a duplicate or opposing player in the penalty order", async () => {
    const h = harness();
    h.data.edition.format = "knockout";
    h.data.games[0].status = "live";
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["ordem-penaltis"]);
    await h.click("fixture", ["f"]);
    await h.click("order-player", [teammate]);
    await h.click("order-player", [teammate]);
    expect(JSON.stringify(h.latest())).toContain("já está na ordem");
    await h.click("order-player", [opponent]);
    expect(JSON.stringify(h.latest())).toContain("humano apto");
    expect(penaltyOrder).not.toHaveBeenCalled();
});
it("starts a shootout roll flow from the selected match rather than taking an automatic shot", async () => {
    const h = harness();
    h.data.edition.format = "knockout";
    h.data.games[0].status = "live";
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["penalti"]);
    await h.click("fixture", ["f"]);
    expect(announceCompetitionPenaltyRoll).not.toHaveBeenCalled();
    await h.click("kick");
    expect(announceCompetitionPenaltyRoll).toHaveBeenCalledWith(h.client, expect.anything(), "f", false, expect.any(Function));
});
it("converts an old private guide interaction into a fresh public interactive panel", async () => {
    const h = harness();
    const i = await h.click("", ["ver"], captain, true, "competicao:help:old");
    expect(i.deferReply).toHaveBeenCalledWith();
    expect(i.deferUpdate).not.toHaveBeenCalled();
    expect(h.latest().flags).toBeUndefined();
    expect(JSON.stringify(h.latest())).toContain("Selecione a competição");
});
it("lets another member open public navigation without reusing the captain's player selection", async () => {
    const h = harness();
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["escalar"]);
    await h.click("fixture", ["f"]);
    await h.click("players", [captain, teammate]);
    const i = await h.click("confirm", undefined, opponent);
    expect(i.deferReply).toHaveBeenCalledWith();
    expect(setLineup).not.toHaveBeenCalled();
    expect(JSON.stringify(h.latest())).toContain("seu próprio painel");
});
it("keeps drafts and cross-server selections out of the public panel", async () => {
    const h = harness();
    await h.open();
    h.data.edition.status = "draft";
    await h.click("edition", ["e"]);
    expect(JSON.stringify(h.latest())).toContain("ainda não foi publicada");
    expect(tablePayload).not.toHaveBeenCalled();
    await h.click("edition", ["foreign"]);
    expect(JSON.stringify(h.latest())).toContain("outro servidor");
});
it("navigates more than 25 competition choices without truncating the available editions", async () => {
    const h = harness();
    h.editions.mockResolvedValue(
        Array.from({ length: 26 }, (_, i) => ({ ...h.data.edition, name: `Edição ${i}`, uuid: i === 25 ? "e" : `e${i}` })),
    );
    await h.open();
    await h.click("next");
    expect(JSON.stringify(h.latest())).toContain("Edição 25");
    await h.click("edition-first");
    expect(tablePayload).toHaveBeenCalledWith(h.client, "e", "g", 0);
});

it("keeps a queued penalty bound to its original fixture while the parent panel navigates elsewhere", async () => {
    const h = harness();
    h.data.edition.format = "knockout";
    h.data.games[0].status = "live";
    h.data.games.push({ ...h.data.games[0], uuid: "f2" });
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["penalti"]);
    await h.click("fixture", ["f"]);
    await h.click("kick");
    const run = jest.mocked(announceCompetitionPenaltyRoll).mock.calls.at(-1)![4];
    await h.click("action", ["penalti"]);
    await h.click("fixture", ["f2"]);
    const execute = jest.spyOn(playerActions, "executeCompetitionPlayer").mockImplementation(async (_client, i) => {
        expect(i.options.getString("jogo", true)).toBe("f");
        await i.editReply("Resultado confirmado.");
    });
    try {
        await run();
        expect(execute).toHaveBeenCalledTimes(1);
    } finally {
        execute.mockRestore();
    }
});

it("shows goals and assists publicly inside the selected edition with paging and refresh", async () => {
    const spy = jest.spyOn(rankings, "competitionPlayerRankings").mockResolvedValue({
        players: Array.from({ length: 11 }, (_, i) => ({
            discordId: String(111111111111111110n + BigInt(i)),
            goals: 11 - i,
            assists: i + 1,
            clubs: ["Flamengo"],
            provisionalGoals: 0,
            provisionalAssists: 0,
        })),
        unavailable: 0,
        partial: 0,
        inProgress: 0,
    });
    try {
        const h = harness();
        await h.open();
        await h.click("edition-first");
        await h.click("action", ["artilharia"]);
        expect(spy).toHaveBeenCalledWith(h.client.prisma, "e", "g");
        expect(JSON.stringify(h.latest())).toContain("Artilharia · Brasileirão · 2026");
        expect(JSON.stringify(h.latest())).toContain("11 gol(s)");
        await h.click("next");
        expect(JSON.stringify(h.latest())).toContain("Página 2/2");
        await h.click("rank-refresh");
        expect(JSON.stringify(h.latest())).toContain("Página 2/2");
        await h.click("action", ["assistencias"]);
        expect(JSON.stringify(h.latest())).not.toContain("Selecione a competição");
        expect(JSON.stringify(h.latest())).toContain("11 assistência(s)");
        expect(JSON.stringify(h.latest())).not.toContain("/campeonato");
        expect(h.latest().flags).toBeUndefined();
    } finally {
        spy.mockRestore();
    }
});

it("paginates the preseason calendar and switches to finished results in the same panel", async () => {
    const h = harness();
    h.data.edition.name = "Pré-temporada Dreemy";
    const fixture = h.data.games[0];
    h.data.games = [
        ...Array.from({ length: 5 }, (_, index) => ({ ...fixture, uuid: `pending-${index}` })),
        { ...fixture, uuid: "finished", status: "done" },
    ];
    // The harness starts with null score fields; set the persisted score for the completed fixture.
    Object.assign(h.data.games[5], { homeGoals: 2, awayGoals: 1 });
    const matches = () => jest.mocked(preseasonPoster).mock.calls.at(-1)![1];
    await h.open();
    await h.click("edition-first");
    await h.click("action", ["jogos"]);
    expect(matches()).toHaveLength(4);
    expect(JSON.stringify(h.latest())).not.toContain("Escolha a partida");
    expect(h.latest().files).toHaveLength(1);
    const next = await h.click("poster-next");
    expect(next.editReply).toHaveBeenCalledTimes(1);
    expect(matches()).toHaveLength(1);
    expect(matches()[0].score).toBeUndefined();
    await h.click("poster-mode");
    expect(matches().map((match) => match.score)).toEqual([{ home: 2, away: 1 }]);
    expect(h.latest().files).toHaveLength(1);
    await h.click("poster-mode");
    expect(matches()).toHaveLength(4);
});

it("renders the public preseason notice for its requested round and view", async () => {
    const h = harness();
    const fixture = h.data.games[0];
    Object.assign(h.data.edition, { name: "Torneio de novembro", config: { preset: "preseason" } });
    h.data.games.push({ ...fixture, uuid: "result", round: 2, status: "done" });
    Object.assign(h.data.games[1], { homeGoals: 2, awayGoals: 1 });
    const notice = await preseasonRoundNotice(h.client, { uuid: "e", guildId: "g" }, captain, 2, true);
    expect(notice.files).toHaveLength(1);
    expect(notice.embeds?.[0]).toEqual(
        expect.objectContaining({ data: expect.objectContaining({ image: { url: "attachment://pre-temporada-resultados-2-1.png" } }) }),
    );
});

it("shows only the four preseason menu actions and still lets users change editions", async () => {
    const h = harness();
    h.data.edition.name = "Pré-temporada";
    await h.open();
    await h.click("edition-first");
    const actions = h
        .jsonRows()
        .flatMap((row) => row.components)
        .find((control) => String(control.custom_id).startsWith(`${PLAYER_PANEL_PREFIX}action:`))?.options as { value: string }[];
    expect(actions.map(({ value }) => value)).toEqual(["ver", "artilharia", "assistencias", "jogos"]);
    await h.click("change-edition");
    expect(h.custom("edition-first")).toBeDefined();
});
