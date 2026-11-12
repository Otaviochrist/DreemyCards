// Revisor 2 — achado 4: resetCharacter × acceptOffer do mesmo jogador, clientes Prisma separados.
import { Prisma } from "@prisma/client";
import { acceptOffer, claimClub, openSeason, proposeContract, setTransferWindow } from "../../../src/economy/clubs";
import { resetCharacter } from "../../../src/rp/sheetService";
import { PLAYER_ROLE_GUILD } from "../../../src/config/playerRoles";
import { SERIE_A_CLUBS } from "../../../src/config/serieA";
import { isolatedSchema } from "../lib";

const ROUNDS = Number(process.argv[2] ?? 40);
const GUILD = process.argv[3] === "noguild" ? null : PLAYER_ROLE_GUILD;
let n = 0;
const id = () => String(820000000000000000n + BigInt(++n));
function classify(e: unknown) {
    const err = e as Error & { code?: string; meta?: unknown };
    const cls = err?.constructor?.name ?? typeof e;
    const known = e instanceof Prisma.PrismaClientKnownRequestError;
    const msg = String(err?.message ?? e);
    const pg = /40P01|deadlock detected/i.test(msg + JSON.stringify(err?.meta ?? "")) ? "40P01/deadlock" : /40001|could not serialize/i.test(msg) ? "40001" : "";
    return `${cls}${known ? "" : ""} code=${err?.code ?? "—"} ${pg} :: ${msg.split("\n").filter(Boolean).pop()!.slice(0, 110)}`;
}
async function main() {
    const env = await isolatedSchema("r2dl", 2);
    const [a, b] = env.dbs;
    const S = `"${env.schema}"`;
    const tally = new Map<string, number>();
    const add = (k: string) => tally.set(k, (tally.get(k) ?? 0) + 1);
    let bothOk = 0, resetOnly = 0, acceptOnly = 0, deadlockRounds = 0;
    try {
        await openSeason(a, "staff", "R2");
        await setTransferWindow(a, "staff", true);
        const mk = async () => { const d = id(); await a.dreemyrp_sheets.create({ data: { discordId: d, position: "mc", dice: {}, fintas: 3, trained: [], skillId: "r2" } }); return d; };
        const clubs: { owner: string; uuid: string }[] = [];
        for (const name of SERIE_A_CLUBS.slice(0, 4)) { const owner = await mk(); clubs.push({ owner, uuid: (await claimClub(a, owner, name, GUILD)).uuid }); }
        const t0 = Date.now();
        for (let r = 0; r < ROUNDS && Date.now() - t0 < 75_000; r++) {
            const club = clubs[r % clubs.length];
            const p = await mk();
            const sheet = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: p } });
            const offer = await proposeContract(a, club.owner, p, 100n, undefined, { shirtNumber: (r % 90) + 2, guildId: GUILD, channelId: "777000000000000003", clubId: club.uuid } as never);
            const [reset, accept] = await Promise.allSettled([
                resetCharacter(a, { discordId: p, expectedSheetId: sheet.uuid, actorId: "staff", guildId: GUILD, mode: "delete" }),
                acceptOffer(b, p, offer.uuid, GUILD, undefined, offer.revision),
            ]);
            let dl = false;
            for (const [who, res] of [["reset", reset], ["accept", accept]] as const)
                if (res.status === "rejected") { const c = classify(res.reason); add(`${who}: ${c}`); if (c.includes("deadlock")) dl = true; }
            if (dl) deadlockRounds++;
            if (reset.status === "fulfilled" && accept.status === "fulfilled") bothOk++;
            else if (reset.status === "fulfilled") resetOnly++;
            else if (accept.status === "fulfilled") acceptOnly++;
            // limpa para a próxima rodada: se a ficha sobreviveu, apaga-a pelo fluxo normal
            const left = await a.dreemyrp_sheets.findUnique({ where: { discordId: p } });
            if (left) await resetCharacter(a, { discordId: p, expectedSheetId: left.uuid, actorId: "staff", guildId: GUILD, mode: "delete" }).catch(() => undefined);
            var done = r + 1;
        }
        console.log(`guild=${GUILD ?? "null"} rodadas=${done!} · ambos ok=${bothOk} · só reset=${resetOnly} · só accept=${acceptOnly} · rodadas com deadlock=${deadlockRounds}`);
        for (const [k, v] of [...tally].sort((x, y) => y[1] - x[1])) console.log(`  ${v}× ${k}`);
        // integridade por SQL: ninguém com contrato ativo sem ficha, nem vínculo ativo sem ficha
        const orphanC = await a.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM ${S}.dreemyeconomy_contracts c WHERE c."endedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM ${S}.dreemyrp_sheets s WHERE s."discordId"=c."discordId")`);
        const orphanM = await a.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM ${S}.dreemyrp_members m WHERE m."leftAt" IS NULL AND NOT EXISTS (SELECT 1 FROM ${S}.dreemyrp_sheets s WHERE s.uuid=m."sheetId")`);
        const bal = await a.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM ${S}.dreemyeconomy_wallets w WHERE w.balance <> COALESCE((SELECT sum(amount) FROM ${S}.dreemyeconomy_ledger l WHERE l.account='user:'||w."discordId"),0)`);
        console.log(`integridade (SQL): contratos ativos sem ficha=${orphanC[0].n} · vínculos ativos sem ficha=${orphanM[0].n} · carteiras ≠ ledger=${bal[0].n}`);
    } finally {
        await env.drop();
    }
}
main().catch((e) => { console.error("FALHA", e); process.exitCode = 1; });
