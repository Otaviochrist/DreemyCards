/** Auditoria beta — TEST-007 (nacionalidade). Guild do Discord simulada com latência; PostgreSQL real. */
import type { Guild } from "discord.js";
import type DreemyClient from "../../src/client";
import { createNationalSheet, pendingNationalityRoles, retryNationalityRole } from "../../src/rp/nationality";
import { NATIONALITIES, NATIONALITY_LIMIT } from "../../src/config/nationalities";
import { RP_SKILLS } from "../../src/config/rp";
import { finish, isolatedSchema, record, uid } from "./lib";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const country = NATIONALITIES[0];
const skillId = Object.keys(RP_SKILLS)[0];

function fakeGuild(holders: Set<string>, latency: number, addBehaviour: "ok" | "403" | "timeout" = "ok") {
    let listCalls = 0;
    const guild = {
        id: "999000000000000001",
        roles: { fetch: async () => (await sleep(latency), { has: () => true }) },
        members: {
            list: async () => {
                listCalls++;
                await sleep(latency);
                return new Map([...holders].map((id) => [id, { id, roles: { cache: { has: (r: string) => r === country.roleId } } }]));
            },
            fetch: async ({ user }: { user: string }) => ({
                roles: {
                    cache: { has: () => false },
                    add: async () => {
                        await sleep(latency);
                        if (addBehaviour === "403") throw Object.assign(new Error("Missing Permissions"), { status: 403 });
                        if (addBehaviour === "timeout") throw new Error("socket hang up");
                        holders.add(user);
                    },
                    remove: async () => undefined,
                },
            }),
        },
    };
    return { guild: guild as unknown as Guild, calls: () => listCalls };
}
const input = (discordId: string) => ({ discordId, name: "Jogador Teste", gender: "homem" as const, position: "mc" as const, skillId, promiseFaces: ["passe", "passe", "passe"] });

async function main() {
    const env = await isolatedSchema("nat", 2);
    const [a, b] = env.dbs;
    try {
        // surto de criação: 10 pessoas concluem a ficha ao mesmo tempo
        {
            const holders = new Set<string>();
            const g = fakeGuild(holders, 200);
            const t = Date.now();
            const res = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => createNationalSheet(i % 2 ? a : b, g.guild, country, input(uid()))));
            const ok = res.filter((r) => r.status === "fulfilled").length;
            const msgs = [...new Set(res.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => (r.reason as Error).message.slice(0, 90)))];
            record("N1.1", "10 fichas com nacionalidade concluídas ao mesmo tempo (API do Discord a 200 ms)", ok === 10, `concluídas=${ok}/10 em ${Date.now() - t} ms · recusas: ${msgs.join(" | ") || "-"}`);
            const sheets = await a.dreemyrp_sheets.count();
            record("N1.2", "recusas do surto não deixam ficha parcial nem vaga consumida", sheets === ok && holders.size === ok, `fichas=${sheets} cargos entregues=${holders.size}`);
        }
        // última vaga
        {
            await env.truncate();
            const holders = new Set(Array.from({ length: NATIONALITY_LIMIT - 1 }, (_, i) => `7000000000000000${String(i).padStart(2, "0")}`));
            const g = fakeGuild(holders, 50);
            const ids = [uid(), uid(), uid()];
            const attempt = async (id: string, db = a) => {
                for (let n = 0; n < 20; n++) {
                    try {
                        await createNationalSheet(db, g.guild, country, input(id));
                        return "ok";
                    } catch (e) {
                        const m = (e as Error).message;
                        if (!m.startsWith("Outra ficha")) return m.slice(0, 70);
                        await sleep(30);
                    }
                }
                return "desistiu";
            };
            const out = await Promise.all([attempt(ids[0], a), attempt(ids[1], b), attempt(ids[2], a)]);
            const got = out.filter((x) => x === "ok").length;
            record("N2.1", "três pessoas disputam a última vaga da seleção (com novas tentativas)", got === 1 && holders.size === NATIONALITY_LIMIT, `resultados=${JSON.stringify(out)} · titulares=${holders.size}/${NATIONALITY_LIMIT}`);
        }
        // falha definitiva e falha ambígua na entrega do cargo
        {
            await env.truncate();
            const holders = new Set(Array.from({ length: NATIONALITY_LIMIT - 1 }, (_, i) => `7000000000000000${String(i).padStart(2, "0")}`));
            const u1 = uid();
            const r1 = await createNationalSheet(a, fakeGuild(holders, 10, "403").guild, country, input(u1));
            const s1 = (await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: u1 } })).stats as Record<string, unknown>;
            record("N3.1", "403 ao entregar o cargo: ficha preservada, pendência registrada, vaga não fica presa", r1.rolePending === true && s1.nationalityRoleDeliveryState === "failed" && s1.nationalityRolePending === true, `rolePending=${r1.rolePending} estado=${String(s1.nationalityRoleDeliveryState)}`);
            const u2 = uid();
            const r2 = await createNationalSheet(a, fakeGuild(holders, 10, "timeout").guild, country, input(u2));
            const s2 = (await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: u2 } })).stats as Record<string, unknown>;
            const u3 = uid();
            const third = await createNationalSheet(a, fakeGuild(holders, 10).guild, country, input(u3)).then(() => "criou", (e: Error) => e.message.slice(0, 80));
            // u1 falhou de forma definitiva (não reserva); u2 ficou incerto (reserva a última vaga)
            record("N3.2", "falha ambígua (timeout) mantém a última vaga reservada até a staff resolver", r2.rolePending === true && s2.nationalityRoleDeliveryState === "uncertain" && third !== "criou", `estado=${String(s2.nationalityRoleDeliveryState)} · próxima tentativa: "${third}"`);

            // A-10: nova tentativa automática. u1 (falha definitiva) não tem reserva; u2 (incerto) tem a última vaga.
            const working = fakeGuild(holders, 10).guild;
            const client = { prisma: a, guilds: { cache: new Map([[working.id, working]]) } } as unknown as DreemyClient;
            const notYet = await pendingNationalityRoles(a);
            const due = await pendingNationalityRoles(a, 10, Date.now() + 5 * 60_000);
            const outcomes: Record<string, string | null> = {};
            for (const row of due) outcomes[row.discordId] = await retryNationalityRole(client, row);
            const after1 = (await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: u1 } })).stats as Record<string, unknown>;
            const after2 = (await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: u2 } })).stats as Record<string, unknown>;
            record("N3.3", "pendência só entra na fila depois do prazo; o cargo incerto chega no ciclo seguinte", notYet.length === 0 && due.length === 2 && outcomes[u2] === "done" && holders.has(u2) && after2.nationalityRolePending === false, `antes do prazo=${notYet.length} vencidas=${due.length} u2=${outcomes[u2]} pendente=${String(after2.nationalityRolePending)}`);
            record("N3.4", "a falha definitiva não fura o limite: sem vaga, continua pendente com nova data", outcomes[u1] === "failed" && !holders.has(u1) && holders.size === NATIONALITY_LIMIT && after1.nationalityRoleAttempts === 2, `u1=${outcomes[u1]} titulares=${holders.size}/${NATIONALITY_LIMIT} tentativas=${String(after1.nationalityRoleAttempts)}`);
            // abre uma vaga: a nova tentativa seguinte reserva e entrega
            holders.delete([...holders][0]);
            await sleep(10_500); // o retrato das vagas vale 10 s
            const again = await pendingNationalityRoles(a, 10, Date.now() + 60 * 60_000);
            const final = again.length === 1 ? await retryNationalityRole(client, again[0]) : null;
            record("N3.5", "aberta uma vaga, a falha definitiva é reservada e entregue", final === "done" && holders.has(u1) && holders.size === NATIONALITY_LIMIT, `fila=${again.length} u1=${String(final)} titulares=${holders.size}/${NATIONALITY_LIMIT}`);
        }
    } finally {
        await env.drop();
    }
    finish("nationality");
    process.exit(process.exitCode ?? 0);
}
main().catch((e) => {
    console.error("ERRO FATAL", e);
    process.exit(1);
});
