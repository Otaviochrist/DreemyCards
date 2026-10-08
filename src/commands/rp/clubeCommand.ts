import { AutocompleteInteraction, ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MAX } from "../../config/rp";
import { canonSerieAClub, suggestSerieA } from "../../config/serieA";
import { activeClubFor, clubRoster, getSheet } from "../../rp/store";
import { COLORS, brandFooter, replyError, replySuccess } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("clube", "Clube do RP.");
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((sub) => sub.setName("ver").setDescription("Ver seu clube"))
            .addSubcommand((sub) =>
                sub
                    .setName("assumir")
                    .setDescription("Assumir um clube da Série A (você vira dono)")
                    .addStringOption((op) =>
                        op.setName("nome").setDescription("Clube da Série A").setRequired(true).setAutocomplete(true).setMaxLength(40),
                    ),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("convidar")
                    .setDescription("Convidar um jogador")
                    .addUserOption((op) => op.setName("usuario").setDescription("Jogador").setRequired(true)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("aceitar")
                    .setDescription("Aceitar convite")
                    .addStringOption((op) => op.setName("id").setDescription("ID do convite").setRequired(true)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("liberar")
                    .setDescription("Permitir que um jogador saia do clube")
                    .addUserOption((op) => op.setName("usuario").setDescription("Jogador").setRequired(true)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("passar-dono")
                    .setDescription("Passar o cargo de dono")
                    .addUserOption((op) => op.setName("usuario").setDescription("Novo dono").setRequired(true)),
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sub = interaction.options.getSubcommand();
        if (sub === "assumir") return this.claim(client, interaction);
        if (sub === "convidar") return this.invite(client, interaction);
        if (sub === "aceitar") return this.accept(client, interaction);
        if (sub === "passar-dono") return this.transfer(client, interaction);
        if (sub === "liberar") return this.release(client, interaction);
        return this.view(client, interaction);
    }

    override async handleAutocomplete(client: DreemyClient, interaction: AutocompleteInteraction) {
        const focused = interaction.options.getFocused();
        const existing = await client.prisma.dreemyrp_clubs.findMany({ select: { name: true } });
        const taken = new Set(existing.map((row) => row.name));
        await interaction.respond(suggestSerieA(focused, taken));
    }

    private async view(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack) return replyError(interaction, "Você não está num clube. Use `/clube assumir` ou aceite um convite.");
        const roster = await clubRoster(client, pack.club.uuid);
        const embed = new EmbedBuilder()
            .setTitle(pack.club.name)
            .setColor(COLORS.brand)
            .setDescription(
                `Dono: <@${pack.club.ownerId}>\nConstante NPC (quando vocês são o adversário): \`${pack.club.npcConst}\`\nElenco (${roster.length}/${CLUB_HUMANS_MAX}):\n${roster.map((row) => `· <@${row.discordId}> (${row.role})`).join("\n")}`,
            )
            .setFooter(brandFooter(client));
        return interaction.reply({ embeds: [embed] });
    }

    private async claim(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) return replyError(interaction, "Crie sua ficha no menu de `/ficha`.");
        if (await activeClubFor(client, interaction.user.id))
            return replyError(interaction, "Saia do clube atual antes (peça o dono para liberar).");
        const name = canonSerieAClub(interaction.options.getString("nome", true));
        if (!name) return replyError(interaction, "Só clubes da Série A brasileira. Digite no autocomplete.");
        const taken = await client.prisma.dreemyrp_clubs.findUnique({ where: { name } });
        if (taken) return replyError(interaction, "Esse nome já existe.");
        const club = await client.prisma.dreemyrp_clubs.create({ data: { name, ownerId: interaction.user.id } });
        await client.prisma.dreemyrp_members.create({
            data: { clubId: club.uuid, sheetId: sheet.uuid, discordId: interaction.user.id, role: "owner" },
        });
        return replySuccess(interaction, `Você assumiu **${name}**.`);
    }

    private async invite(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack || pack.club.ownerId !== interaction.user.id) return replyError(interaction, "Só o dono convida.");
        const roster = await clubRoster(client, pack.club.uuid);
        if (roster.length >= CLUB_HUMANS_MAX) return replyError(interaction, `Máximo de ${CLUB_HUMANS_MAX} pessoas.`);
        const user = interaction.options.getUser("usuario", true);
        const invite = await client.prisma.dreemyrp_invites.create({
            data: { clubId: pack.club.uuid, fromId: interaction.user.id, toDiscordId: user.id, kind: "join" },
        });
        return replySuccess(interaction, `Convite enviado a <@${user.id}>. ID: \`${invite.uuid}\` — eles usam \`/clube aceitar\`.`);
    }

    private async accept(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) return replyError(interaction, "Crie sua ficha no menu de `/ficha`.");
        const id = interaction.options.getString("id", true);
        const invite = await client.prisma.dreemyrp_invites.findUnique({ where: { uuid: id } });
        if (!invite || invite.toDiscordId !== interaction.user.id || invite.status !== "pending") {
            return replyError(interaction, "Convite inválido.");
        }
        const current = await activeClubFor(client, interaction.user.id);
        if (invite.kind === "join") {
            if (current) {
                const otherOwner = current.club.ownerId;
                const release = await client.prisma.dreemyrp_invites.findFirst({
                    where: { kind: "release", clubId: current.club.uuid, toDiscordId: interaction.user.id, status: "accepted" },
                });
                if (otherOwner !== interaction.user.id && !release) {
                    return replyError(interaction, "O dono do seu clube atual precisa aceitar sua saída (convite de liberação).");
                }
                await client.prisma.dreemyrp_members.updateMany({
                    where: { discordId: interaction.user.id, leftAt: null },
                    data: { leftAt: new Date() },
                });
            }
            await client.prisma.dreemyrp_members.create({
                data: { clubId: invite.clubId, sheetId: sheet.uuid, discordId: interaction.user.id, role: "player" },
            });
        }
        await client.prisma.dreemyrp_invites.update({ where: { uuid: invite.uuid }, data: { status: "accepted" } });
        return replySuccess(interaction, "Convite aceito.");
    }

    private async transfer(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack || pack.club.ownerId !== interaction.user.id) return replyError(interaction, "Só o dono transfere o cargo.");
        const user = interaction.options.getUser("usuario", true);
        const member = await client.prisma.dreemyrp_members.findFirst({
            where: { clubId: pack.club.uuid, discordId: user.id, leftAt: null },
        });
        if (!member) return replyError(interaction, "Essa pessoa não está no clube.");
        await client.prisma.dreemyrp_clubs.update({ where: { uuid: pack.club.uuid }, data: { ownerId: user.id } });
        await client.prisma.dreemyrp_members.update({ where: { uuid: pack.member.uuid }, data: { role: "player" } });
        await client.prisma.dreemyrp_members.update({ where: { uuid: member.uuid }, data: { role: "owner" } });
        return replySuccess(interaction, `Novo dono: <@${user.id}>.`);
    }

    private async release(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack || pack.club.ownerId !== interaction.user.id) return replyError(interaction, "Só o dono libera.");
        const user = interaction.options.getUser("usuario", true);
        const invite = await client.prisma.dreemyrp_invites.create({
            data: { clubId: pack.club.uuid, fromId: interaction.user.id, toDiscordId: user.id, kind: "release", status: "accepted" },
        });
        return replySuccess(interaction, `<@${user.id}> pode aceitar outro clube. Liberação \`${invite.uuid}\`.`);
    }
}
