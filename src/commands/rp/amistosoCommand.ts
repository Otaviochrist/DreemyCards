import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
    AutocompleteInteraction,
    User,
} from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons } from "../../controllers/collectorController";
import { CLUB_HUMANS_MAX, NPC_DEFAULT_CONST } from "../../config/rp";
import { canonSerieAClub, suggestSerieA } from "../../config/serieA";
import { activeClubFor, clubRoster, getSheet } from "../../rp/store";
import { replyError } from "../../ui/theme";

function collectUsers(interaction: ChatInputCommandInteraction, prefix: "casa" | "fora"): User[] {
    const out: User[] = [];
    const seen = new Set<string>();
    for (let index = 1; index <= CLUB_HUMANS_MAX; index++) {
        const user = interaction.options.getUser(`${prefix}${index}`, index === 1);
        if (!user || user.bot) continue;
        if (seen.has(user.id)) continue;
        seen.add(user.id);
        out.push(user);
    }
    return out;
}

export default class extends Command {
    constructor() {
        super("amistoso", "Marcar partida amistosa entre dois clubes da Série A.");
    }

    buildCommand() {
        const command = this.guildOnly();
        command.addStringOption((op) =>
            op.setName("adversario").setDescription("Clube da Série A (time de fora)").setRequired(true).setAutocomplete(true),
        );
        command.addUserOption((op) => op.setName("casa1").setDescription("Jogador 1 do seu clube").setRequired(true));
        command.addUserOption((op) => op.setName("fora1").setDescription("Jogador 1 do adversário").setRequired(true));
        for (let index = 2; index <= CLUB_HUMANS_MAX; index++) {
            command.addUserOption((op) =>
                op.setName(`casa${index}`).setDescription(`Jogador ${index} do seu clube`).setRequired(false),
            );
        }
        for (let index = 2; index <= CLUB_HUMANS_MAX; index++) {
            command.addUserOption((op) =>
                op.setName(`fora${index}`).setDescription(`Jogador ${index} do adversário`).setRequired(false),
            );
        }
    }

    override async handleAutocomplete(_client: DreemyClient, interaction: AutocompleteInteraction) {
        await interaction.respond(suggestSerieA(interaction.options.getFocused()));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) return replyError(interaction, "Crie a ficha com `/ficha criar`.");
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack || pack.club.ownerId !== interaction.user.id) {
            return replyError(interaction, "Só o dono do clube marca amistoso.");
        }
        const awayName = canonSerieAClub(interaction.options.getString("adversario", true));
        if (!awayName) return replyError(interaction, "Adversário tem que ser Série A.");
        if (awayName === pack.club.name) return replyError(interaction, "Escolha outro clube.");

        const homeUsers = collectUsers(interaction, "casa");
        const awayUsers = collectUsers(interaction, "fora");
        if (homeUsers.length < 1 || awayUsers.length < 1) {
            return replyError(interaction, "Cada time precisa de pelo menos 1 jogador.");
        }
        const overlap = homeUsers.filter((user) => awayUsers.some((other) => other.id === user.id));
        if (overlap.length > 0) return replyError(interaction, "A mesma pessoa não pode estar nos dois times.");

        const homeRoster = await clubRoster(client, pack.club.uuid);
        const homeIds = new Set(homeRoster.map((row) => row.discordId));
        for (const user of homeUsers) {
            if (!homeIds.has(user.id)) return replyError(interaction, `<@${user.id}> não está no **${pack.club.name}**.`);
            const playerSheet = await getSheet(client, user.id);
            if (!playerSheet) return replyError(interaction, `<@${user.id}> não tem ficha.`);
        }

        const awayClub = await client.prisma.dreemyrp_clubs.findUnique({ where: { name: awayName } });
        if (!awayClub) return replyError(interaction, `Ninguém assumiu **${awayName}** ainda.`);
        const awayRoster = await clubRoster(client, awayClub.uuid);
        const awayIds = new Set(awayRoster.map((row) => row.discordId));
        for (const user of awayUsers) {
            if (!awayIds.has(user.id)) return replyError(interaction, `<@${user.id}> não está no **${awayName}**.`);
            const playerSheet = await getSheet(client, user.id);
            if (!playerSheet) return replyError(interaction, `<@${user.id}> não tem ficha.`);
        }

        const pending = new Set([...homeUsers, ...awayUsers].map((user) => user.id));
        pending.delete(interaction.user.id);
        const acceptId = randomUUID();
        const denyId = randomUUID();
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(acceptId).setLabel("Aceitar").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(denyId).setLabel("Recusar").setStyle(ButtonStyle.Danger),
        );
        const list = (users: User[]) => users.map((user) => `<@${user.id}>`).join(" · ");
        await interaction.reply({
            content:
                `**Amistoso** ${pack.club.name} (${homeUsers.length}) vs ${awayName} (${awayUsers.length})\n` +
                `Casa: ${list(homeUsers)}\nFora: ${list(awayUsers)}\n` +
                (pending.size ? `Falta aceitar: ${[...pending].map((id) => `<@${id}>`).join(" ")}` : "Todos ok."),
            components: pending.size ? [row] : [],
        });
        const message = await interaction.fetchReply();

        const finish = async () => {
            const fixture = await client.prisma.dreemyrp_fixtures.create({
                data: {
                    competition: "Amistoso",
                    round: `casa:${homeUsers.map((user) => user.id).join(",")}|fora:${awayUsers.map((user) => user.id).join(",")}`,
                    clubId: pack.club.uuid,
                    npcName: awayName,
                    npcConst: awayClub.npcConst ?? NPC_DEFAULT_CONST,
                    createdBy: interaction.user.id,
                },
            });
            await interaction.editReply({
                content:
                    `Amistoso marcado \`${fixture.uuid}\`.\n` +
                    `Casa joga na bola vs **${awayName}** (NPC com constante ${awayClub.npcConst}).\n` +
                    `Dono da casa: \`/partida iniciar\`.`,
                components: [],
            });
        };

        if (pending.size === 0) return finish();

        collectButtons({
            client,
            message,
            allowedUserIds: [...pending],
            customIds: [acceptId, denyId],
            time: 10 * 60_000,
            multiple: true,
            onCollect: async (button) => {
                if (button.customId === denyId) {
                    pending.clear();
                    await interaction.editReply({ content: `<@${button.user.id}> recusou. Amistoso cancelado.`, components: [] });
                    return;
                }
                pending.delete(button.user.id);
                if (pending.size === 0) {
                    await finish();
                    return;
                }
                await interaction.editReply({
                    content:
                        `**Amistoso** ${pack.club.name} vs ${awayName}\n` +
                        `Falta aceitar: ${[...pending].map((id) => `<@${id}>`).join(" ")}`,
                    components: [row],
                });
            },
            onEnd: async (_collected, reason) => {
                if (reason === "time" && pending.size > 0) {
                    await interaction.editReply({ content: "Tempo esgotado. Amistoso cancelado.", components: [] }).catch(() => undefined);
                }
            },
        });
    }
}
