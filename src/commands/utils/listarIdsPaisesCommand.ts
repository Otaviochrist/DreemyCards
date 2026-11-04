import { AttachmentBuilder, ChatInputCommandInteraction, MessageFlags } from "discord.js";
import type DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { countryRolePages, isCountryRole } from "../../controllers/countryRoles";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("listar-ids-paises", "Liste e copie os nomes e IDs dos cargos de países deste servidor.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(_client: DreemyClient, interaction: ChatInputCommandInteraction) {
        if (!interaction.guild) return replyError(interaction, "Use este comando dentro de um servidor.");
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const fetched = await interaction.guild.roles.fetch();
        const roles = [...fetched.values()]
            .filter((role) => role.id !== interaction.guildId && isCountryRole(role.name, role.id))
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id))
            .map(({ id, name }) => ({ id, name }));
        if (!roles.length) {
            return interaction.editReply({ content: "Nenhum cargo de país identificado por bandeira ou nome neste servidor." });
        }
        const pages = countryRolePages(roles);
        const files = [
            new AttachmentBuilder(Buffer.from(roles.map((role) => `${role.name} — ${role.id}`).join("\n"), "utf8"), {
                name: "cargos-paises.txt",
            }),
            new AttachmentBuilder(Buffer.from(roles.map((role) => role.id).join("\n"), "utf8"), { name: "ids-paises.txt" }),
        ];
        await interaction.editReply({ content: pages[0], files, allowedMentions: { parse: [] } });
        for (const content of pages.slice(1)) {
            await interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        }
    }
}
