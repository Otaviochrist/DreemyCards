import {
    AutocompleteInteraction,
    ChatInputCommandInteraction,
    InteractionContextType,
    PermissionResolvable,
    PermissionsBitField,
    SlashCommandBuilder,
} from "discord.js";
import type DreemyClient from "../client";

export default abstract class Command {
    readonly builder = new SlashCommandBuilder();
    constructor(
        public readonly name: string,
        public readonly description: string,
        public readonly memberPermissions: PermissionResolvable[] = [],
    ) {
        this.builder.setName(name).setDescription(description);
        if (memberPermissions.length > 0) {
            this.builder.setDefaultMemberPermissions(new PermissionsBitField(memberPermissions).bitfield.toString());
        }
        this.buildCommand();
    }

    protected guildOnly(): SlashCommandBuilder {
        return this.builder.setContexts(InteractionContextType.Guild);
    }

    abstract buildCommand(): void;
    abstract handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction): Promise<unknown>;
    /** Opt-in: se definido, o router confirma o slash (`deferReply`) antes de qualquer consulta. */
    readonly ack?: { readonly ephemeral: boolean };
    handleAutocomplete?(client: DreemyClient, interaction: AutocompleteInteraction): Promise<void>;
}
