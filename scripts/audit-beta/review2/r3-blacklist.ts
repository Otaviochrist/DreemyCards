// Revisor 2 — achado 3: /admin → Blacklist contra jogador só de RP. Interação de modal falsa, sem Discord.
process.env.DISCORD_GUILD_ID = "555000000000000005";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type DreemyClient from "../../../src/client";
import { handleAdminModal } from "../../../src/controllers/adminFlow";
import { ADMIN_MODAL_PREFIX } from "../../../src/controllers/adminUi";
import { isUserBlacklisted } from "../../../src/security/authorization";
import { claimClub } from "../../../src/economy/clubs";
import { walletBalance } from "../../../src/economy/wallet";
import { isolatedSchema } from "../lib";

async function main() {
    const env = await isolatedSchema("r2bl", 1);
    const db = env.dbs[0];
    const S = `"${env.schema}"`;
    const client = { prisma: db } as unknown as DreemyClient;
    try {
        const rpOnly = "810000000000000001", cardUser = "810000000000000002";
        await db.dreemyrp_sheets.create({ data: { discordId: rpOnly, position: "mc", dice: {}, fintas: 3, trained: [], skillId: "r2" } });
        await db.dreemycards_users.create({ data: { id: cardUser, timeName: "T", timeSigla: "TTT", money: 0n, elenco: [], vantages: {}, functionalities: {} } });
        const submit = async (usuario: string, acao: string) => {
            const replies: string[] = [];
            const interaction = {
                guildId: process.env.DISCORD_GUILD_ID,
                memberPermissions: new PermissionsBitField(PermissionFlagsBits.Administrator),
                customId: `${ADMIN_MODAL_PREFIX}blacklist`,
                user: { id: "990000000000000009" },
                fields: { getTextInputValue: (k: string) => ({ usuario, acao })[k] ?? "" },
                deferred: false, replied: false,
                deferReply: async () => { (interaction as { deferred: boolean }).deferred = true; },
                editReply: async (p: { content?: string }) => void replies.push(String(p.content)),
                reply: async (p: { content?: string }) => void replies.push(String(p.content)),
                followUp: async (p: { content?: string }) => void replies.push(String(p.content)),
            };
            await handleAdminModal(client, interaction as never);
            return replies.join(" / ");
        };
        const row = async (id: string) => JSON.stringify(await db.$queryRawUnsafe(`SELECT id, blacklist FROM ${S}.dreemycards_users WHERE id='${id}'`));
        console.log("RP-only  · resposta do painel:", await submit(rpOnly, "adicionar"));
        console.log("RP-only  · linha em dreemycards_users (SQL):", await row(rpOnly), "· isUserBlacklisted =", await isUserBlacklisted(client, rpOnly));
        console.log("controle · resposta do painel:", await submit(cardUser, "adicionar"));
        console.log("controle · linha (SQL):", await row(cardUser), "· isUserBlacklisted =", await isUserBlacklisted(client, cardUser));
        console.log("auditoria (SQL):", JSON.stringify(await db.$queryRawUnsafe(`SELECT action, "targetId" FROM ${S}.dreemycards_audit`)));
        // O RP funciona sem time de cartas? Ações de serviço usadas por /clube e /money:
        const club = await claimClub(db, rpOnly, "Flamengo", null);
        console.log("RP-only  · assumiu clube sem /registrar:", club.name, "· carteira:", String(await walletBalance(db, rpOnly)));
        console.log("RP-only  · continua sem linha de cartas:", await row(rpOnly), "· isUserBlacklisted =", await isUserBlacklisted(client, rpOnly));
    } finally {
        await env.drop();
    }
}
main().catch((e) => { console.error("FALHA", e); process.exitCode = 1; });
