import { rpActionEmbed } from "../rp/actionUi";
import { actionRandom } from "../rp/rollRandom";
import type { PrismaClient } from "@prisma/client";
import { MINIMA } from "../config/rp";
import { financialTransaction } from "../economy/wallet";
import { dieFor, onNaturalPosition, skillBonus, totalRoll } from "../rp/dice";
import { emptyDice, type SheetView, type StreetMatchState, type StreetSide } from "../rp/types";
import { json } from "./config";
import { edition, queue } from "./service";

const other = (side: StreetSide): StreetSide => (side === "home" ? "away" : "home");
function sheetFor(state: StreetMatchState, id: string): SheetView {
    if (state.competition!.sheets[id]) return state.competition!.sheets[id];
    const parts = id.split(":"),
        side = parts[1] as StreetSide;
    return {
        id,
        discordId: id,
        position: Number(parts[2]) === 0 ? "gk" : "ca",
        dice: emptyDice(12 + state.competition!.npcConst[side]),
        fintas: 3,
        skillId: null,
        trained: [],
    };
}
export function keeper(state: StreetMatchState, side: StreetSide): SheetView {
    const ids = side === "home" ? state.homePlayers : state.awayPlayers;
    return ids.map((id) => state.competition!.sheets[id]).find((s) => s.position === "gk") ?? sheetFor(state, `npc:${side}:0`);
}
function finishKick(state: StreetMatchState, random = actionRandom): void {
    const shootout = state.competition!.shootout!,
        pending = shootout.pending!;
    const gk = keeper(state, other(pending.side)),
        save = totalRoll(
            dieFor(gk.dice, "defesaPenalti", onNaturalPosition(gk.position, "defesaPenalti")),
            skillBonus(gk.skillId, "defesaPenalti"),
            random,
        ).total;
    shootout.kicks.push({
        side: pending.side,
        kicker: pending.kicker,
        shot: pending.shot,
        save,
        scored: pending.shot >= MINIMA.penalti && pending.shot > save,
    });
    shootout.pending = null;
    shootout.since = Date.now();
    const home = shootout.kicks.filter((k) => k.side === "home"),
        away = shootout.kicks.filter((k) => k.side === "away"),
        h = home.filter((k) => k.scored).length,
        a = away.filter((k) => k.scored).length;
    if (home.length <= 5 && away.length <= 5) {
        if (h > a + Math.max(0, 5 - away.length)) shootout.winner = "home";
        if (a > h + Math.max(0, 5 - home.length)) shootout.winner = "away";
    }
    if (home.length >= 5 && home.length === away.length && h !== a) shootout.winner = h > a ? "home" : "away";
    if (shootout.winner) {
        state.phase = "ended";
        state.endedReason = "fulltime";
    }
}
function beginKick(state: StreetMatchState, random = actionRandom): void {
    const shootout = state.competition!.shootout!,
        side: StreetSide = shootout.kicks.length % 2 === 0 ? "home" : "away",
        previous = shootout.kicks.filter((k) => k.side === side).length,
        kicker = shootout.orders[side][previous % shootout.orders[side].length],
        sheet = sheetFor(state, kicker);
    const shot = totalRoll(
        dieFor(sheet.dice, "penalti", onNaturalPosition(sheet.position, "penalti")),
        skillBonus(sheet.skillId, "penalti"),
        random,
    ).total;
    shootout.pending = { side, kicker, shot, since: Date.now() };
    if (keeper(state, other(side)).discordId.startsWith("npc:")) finishKick(state, random);
}
export function progressShootout(state: StreetMatchState, random = actionRandom): boolean {
    const shootout = state.competition?.shootout;
    if (!shootout || !shootout.ready.home || !shootout.ready.away || shootout.winner) return false;
    if (shootout.pending) {
        if (!keeper(state, other(shootout.pending.side)).discordId.startsWith("npc:")) return false;
        finishKick(state, random);
        return true;
    }
    const side: StreetSide = shootout.kicks.length % 2 === 0 ? "home" : "away",
        taken = shootout.kicks.filter((k) => k.side === side).length,
        kicker = shootout.orders[side][taken % shootout.orders[side].length];
    if (!kicker.startsWith("npc:")) return false;
    beginKick(state, random);
    return true;
}
export async function penaltyOrder(db: PrismaClient, guildId: string, actorId: string, fixtureId: string, order: string[]) {
    return financialTransaction(db, async (tx) => {
        const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fixtureId } });
        await edition(tx, f.editionId, guildId);
        const row = await tx.dreemyrp_street_matches.findUniqueOrThrow({ where: { competitionFixtureId: fixtureId } }),
            state = row.state as StreetMatchState,
            shootout = state.competition?.shootout;
        if (state.phase !== "penalties" || !shootout || shootout.kicks.length || shootout.pending)
            throw new Error("Ordem só pode mudar antes da primeira cobrança.");
        const side: StreetSide | null = state.homeCaptain === actorId ? "home" : state.awayCaptain === actorId ? "away" : null;
        if (!side) throw new Error("Só o capitão congelado na escalação confirma a ordem.");
        const players = side === "home" ? state.homePlayers : state.awayPlayers;
        if (order.length !== players.length || new Set(order).size !== order.length || order.some((id) => !players.includes(id)))
            throw new Error("Liste todos os humanos escalados exatamente uma vez; NPC completam a ordem.");
        shootout.orders[side] = [...order, ...Array.from({ length: 7 - order.length }, (_, i) => `npc:${side}:${i}`)];
        shootout.ready[side] = true;
        shootout.since = Date.now();
        await tx.dreemyrp_street_matches.update({ where: { uuid: row.uuid }, data: { state: json(state) } });
        await queue(tx, `penalty.order:${fixtureId}:${side}`, row.channelId!, {
            content: `Ordem de pênaltis de ${side === "home" ? state.competition!.homeName : state.competition!.awayName} confirmada. /campeonato penalti para cobrar/defender; cobradores e goleiros humanos devem clicar em Rolar; NPC respondem automaticamente.`,
        });
        return "Ordem confirmada.";
    });
}
export async function takePenalty(db: PrismaClient, guildId: string, actorId: string, fixtureId: string, defend: boolean) {
    return financialTransaction(db, async (tx) => {
        const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fixtureId } });
        await edition(tx, f.editionId, guildId);
        const row = await tx.dreemyrp_street_matches.findUniqueOrThrow({ where: { competitionFixtureId: fixtureId } }),
            state = row.state as StreetMatchState,
            shootout = state.competition?.shootout;
        if (state.phase !== "penalties" || !shootout || !shootout.ready.home || !shootout.ready.away)
            throw new Error("Aguarde ambos os capitães confirmarem a ordem.");
        if (defend) {
            if (!shootout.pending) throw new Error("Não há cobrança aguardando goleiro.");
            const gk = keeper(state, other(shootout.pending.side));
            if (gk.discordId !== actorId) throw new Error("A defesa pertence ao goleiro escalado.");
            finishKick(state);
        } else {
            if (shootout.pending) throw new Error("Aguardando a defesa da cobrança anterior.");
            const side: StreetSide = shootout.kicks.length % 2 === 0 ? "home" : "away",
                index = shootout.kicks.filter((k) => k.side === side).length,
                kicker = shootout.orders[side][index % shootout.orders[side].length];
            if (kicker !== actorId) throw new Error(`A vez é de ${kicker.startsWith("npc:") ? "NPC" : `<@${kicker}>`}.`);
            beginKick(state);
        }
        await tx.dreemyrp_street_matches.update({
            where: { uuid: row.uuid },
            data: { state: json(state), status: String(state.phase) === "ended" ? "done" : "live" },
        });
        const text = `Pênaltis: ${shootout.kicks.filter((k) => k.side === "home" && k.scored).length}–${shootout.kicks.filter((k) => k.side === "away" && k.scored).length}. ${shootout.winner ? "Disputa encerrada." : shootout.pending ? "Aguardando goleiro." : "Próximo cobrador."}`;
        await queue(tx, `penalty:${fixtureId}:${shootout.kicks.length}:${Boolean(shootout.pending)}`, row.channelId!, {
            embeds: [rpActionEmbed(`> *${text}*`).toJSON()],
        });
        return text;
    });
}
