/** Auditoria beta — TASK-015 (fila de avisos e cargos). Discord simulado; PostgreSQL real. */
import type DreemyClient from "../../src/client";
import { startCompetitions } from "../../src/competitions/runtime";
import { syncPlayerRoles, queuePlayerRoles } from "../../src/rp/playerRoles";
import { PLAYER_ROLE_GUILD } from "../../src/config/playerRoles";
import { finish, isolatedSchema, record, sheet } from "./lib";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const env = await isolatedSchema("delivery", 1);
    const db = env.dbs[0];
    const sent: { channel: string; nonce?: string }[] = [];
    let mode: "ok" | "crashAfterSend" = "ok";
    const makeClient = () =>
        ({
            prisma: db,
            channels: {
                fetch: async (id: string) => {
                    if (id.startsWith("404")) throw Object.assign(new Error("Unknown Channel"), { code: 10003, status: 404 });
                    if (id.startsWith("403")) return { isSendable: () => true, send: async () => { throw Object.assign(new Error("Missing Permissions"), { code: 50013, status: 403 }); } };
                    return {
                        isSendable: () => true,
                        send: async (p: { nonce?: string }) => {
                            sent.push({ channel: id, nonce: p.nonce });
                            if (mode === "crashAfterSend") throw new Error("processo morreu depois do envio (simulado)");
                            return { id: `m${sent.length}` };
                        },
                    };
                },
            },
        }) as unknown as DreemyClient;
    const tick = async () => {
        startCompetitions(makeClient()); // cada cliente novo dispara um ciclo imediato
        await sleep(Number(process.env.AUDIT_TICK_MS ?? 700)); // banco remoto precisa de janela maior
    };
    const add = (key: string, channelId: string, at: number) =>
        db.dreemycompetitions_outbox.create({ data: { sourceKey: key, channelId, payload: { content: key }, createdAt: new Date(at) } });
    try {
        const t = Date.now() - 60_000;
        await add("ok-1", "100", t);
        await tick();
        record("D1.1", "controle: aviso pendente é entregue e marcado como enviado", sent.length === 1 && (await db.dreemycompetitions_outbox.count({ where: { status: "sent" } })) === 1, `enviados=${sent.length}`);

        // falha entre envio e confirmação: reentrega usa o mesmo nonce
        mode = "crashAfterSend";
        await add("crash-1", "100", t + 1);
        await tick();
        mode = "ok";
        // A falha agenda a nova tentativa com espera crescente: o ciclo seguinte não reenvia na hora.
        const waiting = await db.dreemycompetitions_outbox.findFirst({ where: { sourceKey: "crash-1" } });
        const scheduled = Boolean(waiting) && waiting!.status === "pending" && waiting!.attempts === 1 && waiting!.nextAttemptAt.getTime() > Date.now();
        await tick();
        const early = sent.filter((s) => s.channel === "100").length - 1; // envios do aviso, sem contar o ok-1
        // Passada a espera, o reenvio acontece e repete o mesmo nonce.
        await db.dreemycompetitions_outbox.updateMany({ where: { sourceKey: "crash-1" }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
        await tick();
        const crash = sent.filter((s) => s.channel === "100").slice(1);
        record(
            "D1.2",
            "falha entre envio e confirmação: reenvio só depois da espera e com o mesmo nonce",
            scheduled && early === 1 && crash.length === 2 && crash[0].nonce === crash[1].nonce,
            `reagendado=${scheduled} envios antes da espera=${early} envios depois=${crash.length} nonces iguais=${crash[0]?.nonce === crash[1]?.nonce}`,
        );

        // 12 avisos mais antigos para canal apagado + 1 aviso válido depois
        for (let n = 0; n < 12; n++) await add(`dead-${n}`, n % 2 ? "404-canal-apagado" : "403-sem-permissao", t + 10 + n);
        await add("ok-after-dead", "200", t + 100);
        const before = sent.length;
        for (let n = 0; n < 4; n++) await tick();
        const delivered = sent.slice(before).some((s) => s.channel === "200");
        const stuck = await db.dreemycompetitions_outbox.count({ where: { status: "pending" } });
        record("D1.3", "12 avisos com canal apagado/sem permissão não deveriam impedir os avisos seguintes", delivered, `após 4 ciclos: aviso válido entregue=${delivered} · pendentes=${stuck} (sem contador de tentativas, sem descarte)`);
        await db.dreemycompetitions_outbox.deleteMany({ where: { sourceKey: { startsWith: "dead-" } } });
        await tick();
        record("D1.3b", "removidos os avisos mortos, a fila volta a andar", sent.some((s) => s.channel === "200"), `entregue=${sent.some((s) => s.channel === "200")}`);

        // partida de competição com estado corrompido antes da fila no mesmo ciclo
        const edition = await db.dreemycompetitions_editions.create({ data: { guildId: PLAYER_ROLE_GUILD, name: "E", season: "2026", format: "league", status: "open", channelId: "300", createdBy: "audit" } });
        const fx = await db.dreemycompetitions_fixtures.create({ data: { editionId: edition.uuid, stage: 0, round: 1, tieId: "t1", homeId: "h", awayId: "a", status: "live" } });
        await db.dreemyrp_street_matches.create({ data: { challengerId: "1", homeCaptain: "1", homePlayers: ["1"], awayPlayers: [], status: "live", competitionFixtureId: fx.uuid, state: { lixo: true } } });
        await add("ok-after-broken-fixture", "400", Date.now());
        for (let n = 0; n < 2; n++) await tick();
        const afterBroken = sent.some((s) => s.channel === "400");
        record("D1.4", "partida de competição com estado corrompido não impede a entrega de avisos no ciclo", afterBroken, `aviso entregue=${afterBroken}`);

        // cargos: API 403/404/timeout mantém pendência; atualização mais nova durante retry não é apagada
        const p = await sheet(db);
        await queuePlayerRoles(db as never, PLAYER_ROLE_GUILD, p);
        const rest = (behaviour: "403" | "ok" | "newer") => ({
            get: async () => {
                if (behaviour === "403") throw Object.assign(new Error("Missing Permissions"), { status: 403 });
                if (behaviour === "newer") await queuePlayerRoles(db as never, PLAYER_ROLE_GUILD, p); // versão nova chega durante a sincronização
                return { roles: [] };
            },
            put: async () => ({}),
            delete: async () => ({}),
        });
        const c = (b: "403" | "ok" | "newer") => ({ prisma: db, rest: rest(b) }) as unknown as DreemyClient;
        const r403 = await syncPlayerRoles(c("403"), PLAYER_ROLE_GUILD, p);
        const job1 = await db.dreemyrp_role_sync.findUnique({ where: { discordId: p } });
        record("D2.1", "falha 403 ao entregar cargos preserva a pendência com nova tentativa agendada", r403 === false && Boolean(job1) && job1!.retryAt > new Date(), `retorno=${r403} retryAt em ${(job1 ? Math.round((job1.retryAt.getTime() - Date.now()) / 1000) : "-")}s`);
        const rNewer = await Promise.race([syncPlayerRoles(c("newer"), PLAYER_ROLE_GUILD, p), sleep(40_000).then(() => "timeout" as const)]);
        const job2 = await db.dreemyrp_role_sync.findUnique({ where: { discordId: p } });
        record("D2.2", "atualização mais nova durante a sincronização não é removida", Boolean(job2), `retorno=${String(rNewer)} pendência preservada=${Boolean(job2)}`);
        const rOk = await syncPlayerRoles(c("ok"), PLAYER_ROLE_GUILD, p);
        record("D2.3", "entrega bem-sucedida remove a pendência", rOk === true && !(await db.dreemyrp_role_sync.findUnique({ where: { discordId: p } })), `retorno=${rOk}`);
    } finally {
        await env.drop();
    }
    finish("delivery");
    process.exit(process.exitCode ?? 0);
}
main().catch((e) => {
    console.error("ERRO FATAL", e);
    process.exit(1);
});
