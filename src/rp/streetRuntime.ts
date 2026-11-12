import { randomUUID } from "node:crypto";
import { publishBotDelivery } from "./botDelivery";
import { recoverMatchEffects } from "./settlement";
import { activeHumans } from "./streetRoster";
import { sideInPossession } from "./streetEngine";
import type DreemyClient from "../client";
import type { Prisma } from "@prisma/client";
import { loadSheetView } from "./play";
import { advanceBotAction, BOT_ACTION_MS } from "./streetBots";
import { mutateStreetMatch, streetStateOf } from "./streetMatch";
import { settleIfOverdue } from "./streetPlay";
import type { SheetView, StreetMatchState } from "./types";

const started = new WeakSet<DreemyClient>();
export async function advanceFriendlyBots(client: DreemyClient, uuid: string): Promise<void> {
    const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid } });
    if (!row || !["live", "done"].includes(row.status) || row.competitionFixtureId) return;
    if (row.status === "live" && (await settleIfOverdue(client, row))) return;
    const pendingDelivery = streetStateOf(row)?.botDelivery;
    if (pendingDelivery?.status === "pending") {
        await publishBotDelivery(client, uuid);
        return;
    }
    if (row.status !== "live") return;
    const state = streetStateOf(row);
    if (
        !state ||
        state.pendingAction ||
        activeHumans(state, sideInPossession(state)).length ||
        Date.now() - (state.lastBotActionAt ?? 0) < BOT_ACTION_MS
    )
        return;
    const sheets = state.playerSheets
        ? Object.values(state.playerSheets)
        : (await Promise.all([...state.homePlayers, ...state.awayPlayers].map((id) => loadSheetView(client, id)))).filter(
              (s): s is SheetView => s !== null,
          );
    const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
        const latest = streetStateOf(current);
        if (!latest) return "Partida indisponível.";
        const result = advanceBotAction(latest, sheets);
        if (!result) return "Nenhuma ação automática pendente.";
        const next: StreetMatchState = {
            ...result.state,
            botDelivery: {
                id: randomUUID(),
                text: result.text,
                status: "pending",
                createdAt: Date.now(),
                attempts: 0,
                nextAt: 0,
                ...(result.state.pendingAction && result.state.pendingSince !== null ? { pendingSince: result.state.pendingSince } : {}),
            },
        };
        return { state: next as unknown as Prisma.InputJsonValue, status: next.phase === "ended" ? "done" : "live" };
    });
    if (!saved.ok) return;
    await publishBotDelivery(client, uuid);
}
export function startStreetBots(client: DreemyClient): void {
    if (started.has(client)) return;
    started.add(client);
    let busy = false;
    const tick = async () => {
        if (busy) return;
        busy = true;
        try {
            await recoverMatchEffects(client);
            const rows = await client.prisma.dreemyrp_street_matches.findMany({
                where: {
                    competitionFixtureId: null,
                    OR: [{ status: "live" }, { status: "done", state: { path: ["botDelivery", "status"], equals: "pending" } }],
                },
            });
            for (const row of rows) {
                try {
                    await advanceFriendlyBots(client, row.uuid);
                } catch (error) {
                    console.error("[amistoso] Falha no ciclo dos bots:", error instanceof Error ? error.message : error);
                }
            }
        } finally {
            busy = false;
        }
    };
    const run = () =>
        void tick().catch((error) =>
            console.error("[amistoso] Não foi possível consultar partidas:", error instanceof Error ? error.message : error),
        );
    run();
    setInterval(run, BOT_ACTION_MS).unref();
}
