import { MessageFlags, ModalBuilder, type ButtonInteraction, type ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../client";
import { acceptPendingOffer, negotiateOffer, offerById, rejectPendingOffer } from "../rp/clubService";
import { CLUB_OFFER_PREFIX, contractTermFields, marketKind, readContractTerms } from "../rp/clubOfferUi";
import { offerApproval } from "../economy/contractTerms";
import { syncPlayerRoles } from "../rp/playerRoles";
import { replyError } from "../ui/theme";
import { userErrorText } from "../functions/userError";

export async function handleClubOffer(client: DreemyClient, interaction: ButtonInteraction | ModalSubmitInteraction) {
    const [id, revisionText, action] = interaction.customId.slice(CLUB_OFFER_PREFIX.length).split(":");
    if (!id || !revisionText || !/^\d+$/.test(revisionText) || !interaction.guildId) return replyError(interaction, "Proposta inválida.");
    const revision = Number(revisionText);
    const actor = interaction.user.id;
    const guildId = interaction.guildId;
    if (interaction.isButton() && action === "counter") {
        const offer = await offerById(client.prisma, id);
        if (!offer || offer.guildId !== guildId || offer.status !== "pending" || offer.expiresAt <= new Date() || offer.shirtNumber == null)
            return replyError(interaction, "Proposta encerrada ou expirada.");
        if (offer.revision !== revision) return replyError(interaction, "Os termos mudaram. Abra a proposta mais recente.");
        if (offerApproval(offer, actor) !== false || offer.proposedBy === offer.discordId)
            return replyError(interaction, "Só quem recebeu os últimos termos pode negociar.");
        return interaction.showModal(
            new ModalBuilder()
                .setCustomId(`${CLUB_OFFER_PREFIX}${id}:${revision}:submit`)
                .setTitle("Fazer contraproposta")
                .addLabelComponents(
                    ...contractTermFields(marketKind(offer.kind), {
                        salary: offer.weeklySalary,
                        shirtNumber: offer.shirtNumber,
                        releaseClause: offer.releaseClause,
                        fee: offer.fee,
                        loanMonths: offer.loanMonths ?? undefined,
                        borrowerShare: offer.borrowerShare ?? undefined,
                    }),
                ),
        );
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (interaction.isModalSubmit() && action === "submit") {
        let terms: ReturnType<typeof readContractTerms>;
        try {
            const offer = await offerById(client.prisma, id);
            if (!offer || offer.guildId !== guildId || offer.revision !== revision)
                return replyError(interaction, "Os termos mudaram. Abra a proposta mais recente.");
            terms = readContractTerms(interaction, marketKind(offer.kind));
        } catch (error) {
            return replyError(interaction, userErrorText(error, "proposta"));
        }
        const result = await negotiateOffer(client.prisma, actor, id, revision, guildId, terms.salary, terms.shirtNumber, terms);
        if (!result.ok) return replyError(interaction, result.cause);
        return interaction.editReply("Contraproposta registrada. O bot vai publicá-la no canal da negociação.");
    }
    if (interaction.isButton() && action === "accept") {
        const result = await acceptPendingOffer(
            client.prisma,
            actor,
            id,
            guildId,
            (userId) => syncPlayerRoles(client, guildId, userId),
            revision,
        );
        if (!result.ok) return replyError(interaction, result.cause);
        return interaction.editReply(result.data);
    }
    if (interaction.isButton() && action === "reject") {
        const result = await rejectPendingOffer(client.prisma, actor, id, revision, guildId);
        if (!result.ok) return replyError(interaction, result.cause);
        return interaction.editReply("Proposta encerrada sem cobrança.");
    }
    return replyError(interaction, "Ação inválida.");
}
