// Revisor 2 — achado 4, variante: accept (cliente B) começa antes/depois do reset (cliente A), com e sem respec simultâneo.
import { acceptOffer, claimClub, openSeason, proposeContract } from "../../../src/economy/clubs";
import { resetCharacter, respecSheet } from "../../../src/rp/sheetService";
import { walletBalance } from "../../../src/economy/wallet";
import { PLAYER_ROLE_GUILD as G } from "../../../src/config/playerRoles";
import { isolatedSchema } from "../lib";
let n = 0;
const id = () => String(830000000000000000n + BigInt(++n));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cls = (e: unknown) => {
    const x = e as Error & { code?: string; meta?: unknown };
    const m = String(x.message);
    return `${x.constructor?.name} code=${x.code ?? "—"}${/40P01|deadlock/i.test(m + JSON.stringify(x.meta ?? "")) ? " [40P01 deadlock]" : ""} :: ${m.split("\n").filter(Boolean).pop()!.slice(0, 100)}`;
};
async function main() {
    const env = await isolatedSchema("r2dm", 2);
    const [a, b] = env.dbs;
    try {
        await openSeason(a, "staff", "R2");
        const mk = async () => { const d = id(); await a.dreemyrp_sheets.create({ data: { discordId: d, position: "mc", dice: {}, fintas: 3, trained: [], skillId: "r2", respecs: 1 } }); return d; };
        const owner = await mk();
        const club = await claimClub(a, owner, "Flamengo", G);
        for (const [label, delay, withRespec] of [["accept primeiro (reset +0..6ms)", true, false], ["simultâneo + respec", false, true]] as const) {
            const tally = new Map<string, number>();
            let rounds = 0, dl = 0, resetOk = 0, acceptOk = 0;
            const t0 = Date.now();
            for (let r = 0; r < 40 && Date.now() - t0 < 40_000; r++, rounds++) {
                const p = await mk();
                const s = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: p } });
                await walletBalance(a, p);
                const o = await proposeContract(a, owner, p, 100n, undefined, { shirtNumber: 2 + (r % 90), guildId: G, channelId: "777000000000000004", clubId: club.uuid } as never);
                const acc = acceptOffer(b, p, o.uuid, G, undefined, o.revision);
                if (delay) await sleep(r % 7);
                const ops = [resetCharacter(a, { discordId: p, expectedSheetId: s.uuid, actorId: p, guildId: G, mode: "delete" }), acc, ...(withRespec ? [respecSheet(a, p, undefined, s.uuid)] : [])];
                const res = await Promise.allSettled(ops);
                let hit = false;
                res.forEach((x, i) => { if (x.status === "rejected") { const c = `${["reset", "accept", "respec"][i]}: ${cls(x.reason)}`; tally.set(c, (tally.get(c) ?? 0) + 1); if (c.includes("deadlock")) hit = true; } });
                if (hit) dl++;
                if (res[0].status === "fulfilled" && res[0].value) resetOk++;
                if (res[1].status === "fulfilled") acceptOk++;
                const left = await a.dreemyrp_sheets.findUnique({ where: { discordId: p } });
                if (left) await resetCharacter(a, { discordId: p, expectedSheetId: left.uuid, actorId: "staff", guildId: G, mode: "delete" }).catch(() => undefined);
            }
            console.log(`[${label}] rodadas=${rounds} reset concluído=${resetOk} accept concluído=${acceptOk} rodadas com deadlock=${dl}`);
            for (const [k, v] of tally) console.log(`   ${v}× ${k}`);
        }
        const S = `"${env.schema}"`;
        const o = await a.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM ${S}.dreemyeconomy_contracts c WHERE c."endedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM ${S}.dreemyrp_sheets s WHERE s."discordId"=c."discordId")`);
        const m = await a.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM ${S}.dreemyrp_members m WHERE m."leftAt" IS NULL AND NOT EXISTS (SELECT 1 FROM ${S}.dreemyrp_sheets s WHERE s.uuid=m."sheetId")`);
        console.log(`integridade (SQL): contratos ativos sem ficha=${o[0].n} · vínculos ativos sem ficha=${m[0].n}`);
    } finally { await env.drop(); }
}
main().catch((e) => { console.error("FALHA", e); process.exitCode = 1; });
