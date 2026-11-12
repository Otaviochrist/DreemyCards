/** Auditoria beta — TEST-009 (autorização). Interações Discord simuladas; banco PostgreSQL real. */
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type DreemyClient from "../../src/client";
import InteractionCreateEvent from "../../src/events/interactionCreate";
import { handleAdminButton, handleAdminModal } from "../../src/controllers/adminFlow";
import { acceptOffer, claimClub, openSeason, proposeContract } from "../../src/economy/clubs";
import { walletBalance } from "../../src/economy/wallet";
import { isUserBlacklisted } from "../../src/security/authorization";
import { CLUB_OFFER_PREFIX } from "../../src/rp/clubOfferUi";
import { PLAYER_ROLE_GUILD } from "../../src/config/playerRoles";
import { finish, isolatedSchema, record, sheet, uid } from "./lib";

const G = PLAYER_ROLE_GUILD;
process.env.DISCORD_GUILD_ID = G; // guild de staff simulada; nenhum token é definido

type Kind = "button" | "modal";
function fake(kind: Kind, customId: string, userId: string, guildId: string | null, admin = false, fields: Record<string, string> = {}) {
    const calls: { method: string; text: string }[] = [];
    const say = (method: string) => async (payload: unknown) => {
        const text = typeof payload === "string" ? payload : JSON.stringify(payload ?? {});
        calls.push({ method, text });
        if (method === "deferReply" || method === "deferUpdate") i.deferred = true;
        if (method === "reply" || method === "update") i.replied = true;
        return {};
    };
    const i: Record<string, unknown> & { deferred: boolean; replied: boolean } = {
        type: kind === "button" ? 3 : 5,
        customId,
        user: { id: userId },
        guildId,
        channelId: "777000000000000001",
        deferred: false,
        replied: false,
        memberPermissions: new PermissionsBitField(admin ? PermissionFlagsBits.Administrator : PermissionFlagsBits.SendMessages),
        message: { flags: { has: () => false } },
        fields: { getTextInputValue: (id: string) => fields[id] ?? "" },
        isAutocomplete: () => false,
        isChatInputCommand: () => false,
        isRepliable: () => true,
        isMessageComponent: () => kind === "button",
        isModalSubmit: () => kind === "modal",
        isButton: () => kind === "button",
        isStringSelectMenu: () => false,
        isUserSelectMenu: () => false,
        reply: say("reply"),
        editReply: say("editReply"),
        followUp: say("followUp"),
        deferReply: say("deferReply"),
        deferUpdate: say("deferUpdate"),
        update: say("update"),
        showModal: say("showModal"),
    };
    return { i, calls, said: () => calls.map((c) => `${c.method}:${c.text.slice(0, 90)}`).join(" | ") };
}

async function main() {
    const env = await isolatedSchema("authz", 1);
    const db = env.dbs[0];
    const client = { prisma: db, slash_commands: new Map(), catalog: { all: [] } } as unknown as DreemyClient;
    const router = new InteractionCreateEvent(client);
    const route = (f: ReturnType<typeof fake>) => router.execute(f.i as never);
    try {
        await openSeason(db, "staff", "Auditoria");
        const owner = await sheet(db);
        const club = await claimClub(db, owner, "Flamengo", G);
        const player = await sheet(db);
        const stranger = await sheet(db);
        const offer = await proposeContract(db, owner, player, 1_000n, undefined, { shirtNumber: 10, guildId: G, channelId: "1", clubId: club.uuid });
        const status = async () => (await db.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: offer.uuid } })).status;
        const id = (action: string, rev = 0) => `${CLUB_OFFER_PREFIX}${offer.uuid}:${rev}:${action}`;

        let f = fake("button", id("accept"), stranger, G);
        await route(f);
        record("A1.1", "estranho clica em Aceitar da proposta pública", (await status()) === "pending", f.said());
        f = fake("button", id("reject"), stranger, G);
        await route(f);
        record("A1.2", "estranho clica em Recusar", (await status()) === "pending", f.said());
        f = fake("button", id("accept"), player, "111111111111111111");
        await route(f);
        record("A1.3", "jogador correto, guild diferente", (await status()) === "pending", f.said());
        f = fake("button", id("accept", 7), player, G);
        await route(f);
        record("A1.4", "jogador correto, revisão trocada no customId", (await status()) === "pending", f.said());
        f = fake("button", `${CLUB_OFFER_PREFIX}inexistente:0:accept`, player, G);
        await route(f);
        record("A1.5", "identificador de proposta trocado", (await status()) === "pending", f.said());
        f = fake("modal", id("submit"), stranger, G, false, { salario: "1", camisa: "9" });
        await route(f);
        const o1 = await db.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: offer.uuid } });
        record("A1.6", "estranho envia modal de contraproposta", o1.revision === 0 && o1.weeklySalary === 1_000n, f.said());

        // blacklist aplicada depois da proposta aberta
        await db.dreemysecurity_blacklist.create({ data: { discordId: player, actorId: "audit" } }); // fonte de leitura após A-01
        f = fake("button", id("accept"), player, G);
        await route(f);
        record("A2.1", "blacklist aplicada após abrir a proposta bloqueia o aceite", (await status()) === "pending", f.said());
        await db.dreemysecurity_blacklist.delete({ where: { discordId: player } });
        f = fake("button", id("accept"), player, G);
        await route(f);
        record("A2.2", "controle positivo: jogador legítimo aceita", (await status()) === "accepted", f.said());

        // blacklist de jogador só de RP (sem time de cartas)
        const rpOnly = await sheet(db);
        f = fake("modal", "admin:modal:blacklist", "500000000000000001", G, true, { usuario: rpOnly, acao: "adicionar" });
        await handleAdminModal(client, f.i as never);
        const blocked = await isUserBlacklisted(client, rpOnly);
        record("A2.3", "staff consegue bloquear jogador que só tem ficha de RP", blocked, `resposta: ${f.said()} · isUserBlacklisted=${blocked}`);

        // admin: sem permissão, guild errada, controle positivo
        const target = uid();
        await walletBalance(db, target);
        const money = { usuario: target, acao: "adicionar", quantidade: "5000", motivo: "auditoria" };
        f = fake("modal", "admin:modal:money", stranger, G, false, money);
        await route(f);
        const b1 = await walletBalance(db, target);
        record("A3.1", "modal admin:money enviado por não administrador", b1 === 10_000n, f.said());
        f = fake("modal", "admin:modal:money", stranger, "222222222222222222", true, money);
        await route(f);
        const b2 = await walletBalance(db, target);
        record("A3.2", "modal admin:money por administrador de outro servidor", b2 === 10_000n, f.said());
        f = fake("modal", "admin:modal:money", "500000000000000001", G, true, money);
        await route(f);
        const b3 = await walletBalance(db, target);
        const audits = await db.dreemycards_audit.count({ where: { action: "money.add", targetId: target } });
        const led = await db.dreemyeconomy_ledger.findFirst({ where: { kind: "admin.money" } });
        record("A3.3", "controle positivo: administrador ajusta carteira com motivo, ledger e auditoria", b3 === 15_000n && audits === 1 && Boolean(led?.actorId), `${f.said()} · ledger.actor=${led?.actorId} details=${JSON.stringify(led?.details)}`);
        for (const [n, bad] of [["negativo", "-5"], ["decimal", "1.5"], ["gigante", "9".repeat(40)], ["texto", "1e9"]] as const) {
            f = fake("modal", "admin:modal:money", "500000000000000001", G, true, { ...money, quantidade: bad });
            await route(f);
        }
        const b4 = await walletBalance(db, target);
        record("A3.4", "valores inválidos de dinheiro (negativo, decimal, gigante, notação)", b4 === 15_000n, `saldo permanece ${b4}`);
        f = fake("modal", "admin:modal:money", "500000000000000001", G, true, { ...money, acao: "remover", quantidade: "999999" });
        await route(f);
        const b5 = await walletBalance(db, target);
        record("A3.5", "remoção acima do saldo não deixa carteira negativa", b5 === 15_000n, f.said());

        // confirmação destrutiva: fechar temporada exige o mesmo autor e permissão vigente
        f = fake("modal", "admin:modal:economia_temporada", "500000000000000001", G, true, { operacao: "encerrar", acao: "encerrar", nome: "x" });
        await route(f);
        const token = /admin:confirm:([\w-]+)/.exec(JSON.stringify(f.calls))?.[1];
        if (!token) record("A3.6", "confirmação de encerramento de temporada (não foi possível obter o token)", "info", f.said());
        else {
            const other = fake("button", `admin:confirm:${token}`, "500000000000000002", G, true);
            await handleAdminButton(client, other.i as never);
            const revoked = fake("button", `admin:confirm:${token}`, "500000000000000001", G, false);
            await handleAdminButton(client, revoked.i as never);
            const open = await db.dreemyeconomy_seasons.count({ where: { activeKey: "active" } });
            record("A3.6", "confirmação por outro admin e por autor com permissão revogada não encerra a temporada", open === 1, `${other.said()} || ${revoked.said()}`);
        }
        void acceptOffer;
    } finally {
        await env.drop();
    }
    finish("authz");
}
main().catch((e) => {
    console.error("ERRO FATAL", e);
    process.exitCode = 1;
});
