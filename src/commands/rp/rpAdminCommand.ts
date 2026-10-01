import { ChatInputCommandInteraction, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { NPC_DEFAULT_CONST, starsFromCreationRoll } from "../../config/rp";
import { rollDie } from "../../rp/dice";
import { sheetEmbed } from "../../rp/sheetUi";
import { fichaBannerAttachment } from "../../ui/fichaBanner";
import { emptyDice } from "../../rp/types";
import { audit } from "../../security/audit";
import { isAdminInteraction } from "../../security/authorization";
import { parseDice } from "../../rp/store";
import { COLORS, replyError, replySuccess } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("rp-admin", "Staff do RP.", [PermissionFlagsBits.Administrator]);
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((sub) =>
                sub
                    .setName("agendar")
                    .setDescription("Agendar jogo oficial vs clube NPC")
                    .addStringOption((op) => op.setName("clube").setDescription("Nome do clube humano").setRequired(true))
                    .addStringOption((op) => op.setName("campeonato").setDescription("Campeonato").setRequired(true))
                    .addStringOption((op) => op.setName("rodada").setDescription("Rodada").setRequired(true))
                    .addStringOption((op) => op.setName("adversario").setDescription("Nome do clube NPC").setRequired(true))
                    .addIntegerOption((op) => op.setName("constante").setDescription("Constante NPC").setRequired(false)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("wo")
                    .setDescription("Encerrar jogo ao vivo em W.O.")
                    .addStringOption((op) => op.setName("id").setDescription("ID do jogo ao vivo").setRequired(true)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("lesao")
                    .setDescription("Ajustar jogos de lesão")
                    .addUserOption((op) => op.setName("usuario").setDescription("Jogador").setRequired(true))
                    .addIntegerOption((op) =>
                        op.setName("jogos").setDescription("Jogos restantes").setRequired(true).setMinValue(0).setMaxValue(20),
                    ),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("ficha-resetar")
                    .setDescription("Zerar dados e treinos da ficha (mantém clube, posição e habilidade)")
                    .addUserOption((op) => op.setName("usuario").setDescription("Jogador").setRequired(true))
                    .addBooleanOption((op) => op.setName("confirmar").setDescription("Confirme o reset").setRequired(true)),
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        if (!isAdminInteraction(interaction)) return replyError(interaction, "Só a staff usa este comando.");
        const sub = interaction.options.getSubcommand();
        if (sub === "agendar") return this.schedule(client, interaction);
        if (sub === "wo") return this.wo(client, interaction);
        if (sub === "ficha-resetar") return this.resetSheet(client, interaction);
        return this.injury(client, interaction);
    }

    private async schedule(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const name = interaction.options.getString("clube", true);
        const club = await client.prisma.dreemyrp_clubs.findUnique({ where: { name } });
        if (!club) return replyError(interaction, "Clube não encontrado.");
        const fixture = await client.prisma.dreemyrp_fixtures.create({
            data: {
                competition: interaction.options.getString("campeonato", true),
                round: interaction.options.getString("rodada", true),
                clubId: club.uuid,
                npcName: interaction.options.getString("adversario", true),
                npcConst: interaction.options.getInteger("constante") ?? NPC_DEFAULT_CONST,
                createdBy: interaction.user.id,
            },
        });
        await audit(client, { actorId: interaction.user.id, action: "rp.schedule", details: { fixture: fixture.uuid } });
        return replySuccess(interaction, `Jogo agendado \`${fixture.uuid}\`. O clube inicia com \`/partida iniciar\`.`);
    }

    private async wo(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const id = interaction.options.getString("id", true);
        const live = await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
        if (!live) return replyError(interaction, "Jogo ao vivo não encontrado.");
        const state = live.state as Record<string, unknown>;
        state.phase = "ended";
        state.endedReason = "wo";
        await client.prisma.dreemyrp_lives.update({ where: { uuid: id }, data: { state: state as InputJsonValue } });
        await client.prisma.dreemyrp_fixtures.update({ where: { uuid: live.fixtureId }, data: { status: "wo" } });
        await audit(client, { actorId: interaction.user.id, action: "rp.wo", targetId: id });
        return replySuccess(interaction, "W.O. aplicado.");
    }

    private async injury(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = interaction.options.getUser("usuario", true);
        const games = interaction.options.getInteger("jogos", true);
        const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { discordId: user.id } });
        if (!sheet) return replyError(interaction, "Sem ficha.");
        await client.prisma.dreemyrp_sheets.update({ where: { uuid: sheet.uuid }, data: { injuryGames: games } });
        parseDice(sheet.dice);
        await audit(client, { actorId: interaction.user.id, action: "rp.injury", targetId: user.id, details: { games } });
        return replySuccess(interaction, `Lesão de <@${user.id}>: ${games} jogo(s).`);
    }

    private async resetSheet(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        if (!interaction.options.getBoolean("confirmar", true)) {
            return replyError(interaction, "Marque confirmar como verdadeiro para resetar.");
        }
        const user = interaction.options.getUser("usuario", true);
        const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { discordId: user.id } });
        if (!sheet) return replyError(interaction, "Sem ficha.");
        const before = `d${parseDice(sheet.dice).chute} chute · ${sheet.trained.length} treinos · ${sheet.fintas}★ · ${sheet.xp} XP`;
        const fintas = starsFromCreationRoll(rollDie(12));
        const next = await client.prisma.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: {
                dice: emptyDice() as unknown as InputJsonValue,
                trained: [],
                xp: 0,
                xpToday: 0,
                injuryGames: 0,
                respecs: 0,
                officialStreak: 0,
                fintas,
            },
        });
        await audit(client, {
            actorId: interaction.user.id,
            action: "rp.sheet.reset",
            targetId: user.id,
            details: { beforeStars: sheet.fintas, afterStars: fintas },
        });
        return interaction.reply({
            embeds: [
                new EmbedBuilder()
                    .setColor(COLORS.warning)
                    .setTitle("Ficha resetada")
                    .setDescription(
                        `Antes: ${before}\nDepois: todos d12 · 0 treinos · ${next.fintas}★ · 0 XP\nPosição e habilidade mantidas.`,
                    )
                    .addFields({ name: "Jogador", value: `<@${user.id}>` }),
                sheetEmbed(client, user, next),
            ],
            files: [fichaBannerAttachment()],
        });
    }
}
