/**
 * Fachada de domínio: criação, configuração e status de edições.
 * Reexporta as operações de `service.ts` e concentra as regras que antes ficavam no comando de staff.
 */
import type { PrismaClient } from "@prisma/client";
import type { Destination, StaffActor, Zone } from "./config";
import { configure, confirmZones, snapshot } from "./service";

export {
    addParticipant,
    bindEntitlement,
    configure,
    confirmZones,
    createEdition,
    preview,
    publish,
    registerNpc,
    removeParticipant,
    reviewEntitlement,
    snapshot,
} from "./service";

/** NPCs cadastrados (até 30, por nome). */
export async function listNpcs(db: PrismaClient, take = 30) {
    return db.dreemycompetitions_npcs.findMany({ take, orderBy: { name: "asc" } });
}

export type ZoneInput = {
    name: string;
    color: string;
    from: number;
    to: number;
    /** Campos informados pela staff; são combinados com o destino anterior da faixa. */
    destination?: ZoneDestinationInput;
    /** Remove o destino mesmo que haja um anterior (opção "sem-destino"). */
    clearDestination?: boolean;
};

export type ZoneDestinationInput = {
    name?: string;
    kind?: string;
    editionId?: string;
    phase?: string;
};

/** Monta o destino final de uma faixa combinando o pedido com o destino anterior. */
export function resolveZoneDestination(
    input: ZoneDestinationInput | undefined,
    old: Destination | undefined,
    clear = false,
): Destination | undefined {
    const dest = input?.name ?? "";
    const kind = input?.kind || old?.kind;
    if (dest && !kind) throw new Error("Escolha o tipo do destino.");
    if (clear) return undefined;
    if (!dest && !old) return undefined;
    return {
        name: dest || old!.name,
        kind: kind as Destination["kind"],
        editionId: input?.editionId || old?.editionId,
        phase: input?.phase === undefined ? old?.phase : input.phase,
    };
}

/**
 * Salva a lista de faixas (criar/atualizar uma, ou remover quando `zone` é só o id).
 * Em edição publicada exige `confirmed` + motivo (`confirmZones`); em rascunho usa `configure`.
 */
export async function saveZone(
    db: PrismaClient,
    actor: StaffActor,
    id: string,
    zoneId: string,
    zone: ZoneInput | null,
    options: { confirmed: boolean; reason: string },
) {
    const data = await snapshot(db, id, actor.guildId);
    const zones = data.config.zones.filter((z) => z.id !== zoneId);
    if (zone) {
        const old = data.config.zones.find((z) => z.id === zoneId)?.destination;
        const destination = resolveZoneDestination(zone.destination, old, zone.clearDestination === true);
        const z: Zone = {
            id: zoneId,
            name: zone.name,
            color: zone.color,
            from: zone.from,
            to: zone.to,
            ...(destination ? { destination } : {}),
        };
        zones.push(z);
    }
    zones.sort((a, b) => a.from - b.from);
    if (data.edition.status !== "draft" && options.confirmed) await confirmZones(db, actor, id, zones, options.reason);
    else await configure(db, actor, id, { zones });
}

/** Define (ou substitui) o prêmio de uma posição. */
export async function setPrize(db: PrismaClient, actor: StaffActor, id: string, position: number, amount: string) {
    const data = await snapshot(db, id, actor.guildId);
    await configure(db, actor, id, {
        prizes: [...data.config.prizes.filter((p) => p.position !== position), { position, amount }].sort(
            (a, b) => a.position - b.position,
        ),
    });
}

/** Ordem manual da staff para igualdade total de critérios; exige IDs de participantes da edição. */
export async function setTieBreakOrder(db: PrismaClient, actor: StaffActor, id: string, order: string[]) {
    const data = await snapshot(db, id, actor.guildId);
    if (order.some((teamId) => !data.teams.some((t) => t.uuid === teamId))) throw new Error("Use IDs dos participantes desta edição.");
    await configure(db, actor, id, { tieBreakOrder: order });
}
