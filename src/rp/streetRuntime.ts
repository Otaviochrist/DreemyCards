import { safeRpMentions } from "../security/rpMentions";
import { recoverMatchEffects } from "./settlement";
import { activeHumans } from "./streetRoster";
import { sideInPossession } from "./streetEngine";
import type DreemyClient from "../client";
import type { Prisma } from "@prisma/client";
import { rpActionMessage } from "./actionUi";
import { loadSheetView } from "./play";
import { advanceBotAction, BOT_ACTION_MS } from "./streetBots";
import { mutateStreetMatch, streetStateOf } from "./streetMatch";
import { oppositionAttr } from "./streetEngine";
import { defenseButtons, settleIfOverdue } from "./streetPlay";
import type { SheetView } from "./types";

const started = new WeakSet<DreemyClient>();
export async function advanceFriendlyBots(client: DreemyClient, uuid: string): Promise<void> {
    const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid } });
    if (!row || row.status !== "live" || row.competitionFixtureId) return;
    await settleIfOverdue(client, row);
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
    let text = "";
    const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
        const latest = streetStateOf(current);
        if (!latest) return "Partida indisponível.";
        const result = advanceBotAction(latest, sheets);
        if (!result) return "Nenhuma ação automática pendente.";
        text = result.text;
        return { state: result.state as unknown as Prisma.InputJsonValue, status: result.state.phase === "ended" ? "done" : "live" };
    });
    if (!saved.ok) return;
    const after = streetStateOf(saved.row)!;
    const channel = row.channelId ? await client.channels.fetch(row.channelId).catch(() => null) : null;
    if (channel?.isSendable()) {
        const message = await channel.send({
            ...rpActionMessage(text),
            components: after.pendingAction
                ? [
                      defenseButtons(
                          uuid,
                          oppositionAttr(after.pendingAction.action) ?? undefined,
                          after.pendingAction.action.kind === "shot",
                      ),
                  ]
                : [],
            allowedMentions: safeRpMentions(after.pendingControllerId),
        });
        if (after.pendingAction)
            await mutateStreetMatch(client, uuid, "live", (current) => {
                const latest = streetStateOf(current);
                if (!latest?.pendingAction || latest.pendingSince !== after.pendingSince) return "Lance já resolvido.";
                return {
                    state: {
                        ...latest,
                        pendingAction: { ...latest.pendingAction, messageId: message.id, channelId: row.channelId! },
                    } as unknown as Prisma.InputJsonValue,
                };
            });
    }
    await settleIfOverdue(client, saved.row);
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
            const rows = await client.prisma.dreemyrp_street_matches.findMany({ where: { status: "live", competitionFixtureId: null } });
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
