import type { PrismaClient } from "@prisma/client";
import {
    POSITIONS,
    POSITION_NAMES,
    VAGA_VAZIA,
    autoLineup,
    createEmptyJogadores,
    getSlot,
    isFilled,
    lineupHasPlayer,
    setSlot,
    type Jogadores,
    type PositionDef,
} from "../controllers/formationController";
import { findPlayer, ownedPlayers, searchPlayers } from "../controllers/playersManager";
import { financialTransaction } from "../economy/wallet";
import type { Catalog, Player } from "../types/player";
import { MESSAGES } from "../ui/theme";

export type LineupChange = { mode: "auto" } | { mode: "reset"; position: string } | { mode: "set"; position: string; player: string };
type Saved = { ok: true; lineup: Jogadores; owned: Player[] };
type Result =
    | { ok: false; error: string }
    | (Saved & { mode: "auto" })
    | (Saved & { mode: "reset"; position: PositionDef })
    | (Saved & { mode: "set"; position: PositionDef; player: Player });

function record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** O JSON fornece apenas IDs; cartas e posse vêm do catálogo e do elenco atual. */
function ownedLineup(raw: unknown, owned: Player[]): Jogadores {
    let lineup = createEmptyJogadores();
    if (!record(raw)) return lineup;
    const cards = new Map(owned.map((player) => [player.id, player]));
    for (const position of POSITIONS) {
        const field = raw[position.key];
        const slots: unknown[] = Array.isArray(field) ? field : [];
        const slot: unknown = position.index === null ? field : slots[position.index];
        const player = record(slot) && typeof slot.id === "string" ? cards.get(slot.id) : undefined;
        if (player && player.pos === position.pos && !lineupHasPlayer(lineup, player.id)) lineup = setSlot(lineup, position, player);
    }
    return lineup;
}

/** Leitura, validação e escrita compartilham o mesmo snapshot serializável em cada tentativa. */
export function changeLineup(db: PrismaClient, catalog: Catalog, userId: string, change: LineupChange): Promise<Result> {
    return financialTransaction<Result>(db, async (tx) => {
        const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
        if (!user) return { ok: false, error: MESSAGES.notRegistered };
        const owned = ownedPlayers(catalog, user.elenco);
        const lineup = ownedLineup(user.jogadores, owned);
        const save = async (next: Jogadores) => {
            await tx.dreemycards_users.update({ where: { id: userId }, data: { jogadores: next } });
            return next;
        };
        if (change.mode === "auto") return { ok: true, mode: "auto", lineup: await save(autoLineup(owned)), owned };
        const position = POSITIONS.find((def) => def.choice === change.position);
        if (!position) return { ok: false, error: "Posição inválida." };
        if (change.mode === "reset") {
            return { ok: true, mode: "reset", position, lineup: await save(setSlot(lineup, position, VAGA_VAZIA)), owned };
        }
        const player = findPlayer(catalog, change.player);
        if (!player) return { ok: false, error: "Este jogador não existe no catálogo do DreemyCards." };
        if (!user.elenco.includes(player.id)) return { ok: false, error: "Este jogador não está mais no seu elenco." };
        if (player.pos !== position.pos) {
            return { ok: false, error: `${player.nome} é ${POSITION_NAMES[player.pos]}; não pode jogar como ${position.label}.` };
        }
        const current = getSlot(lineup, position);
        if (isFilled(current) && current.id === player.id) return { ok: false, error: `${player.nome} já está nesta posição.` };
        if (lineupHasPlayer(lineup, player.id)) return { ok: false, error: `${player.nome} já está escalado em outra posição.` };
        return { ok: true, mode: "set", position, player, lineup: await save(setSlot(lineup, position, player)), owned };
    });
}

export async function loadLineup(db: PrismaClient, catalog: Catalog, userId: string) {
    const user = await db.dreemycards_users.findUnique({ where: { id: userId } });
    if (!user) return null;
    const owned = ownedPlayers(catalog, user.elenco);
    return { user, owned, lineup: ownedLineup(user.jogadores, owned) };
}

export async function lineupSuggestions(db: PrismaClient, catalog: Catalog, userId: string, position: string | null, query: string) {
    const user = await db.dreemycards_users.findUnique({ where: { id: userId }, select: { elenco: true } });
    const def = POSITIONS.find((entry) => entry.choice === position);
    const pool = ownedPlayers(catalog, user?.elenco ?? []).filter((player) => !def || player.pos === def.pos);
    return searchPlayers(pool, query);
}
