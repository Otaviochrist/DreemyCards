import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import { walletBalance } from "../../economy/wallet";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { brandFooter, formatMoney, replyError } from "../../ui/theme";
import { moneyLookAttachment, moneyLookButton, parseMoneyLook, type MoneyLook } from "../../controllers/moneyUi";

async function findBalance(client: DreemyClient, userId: string, create: boolean) {
    const [money, user] = await Promise.all([
        create
            ? walletBalance(client.prisma, userId)
            : client.prisma.dreemyeconomy_wallets.findUnique({ where: { discordId: userId } }).then((w) => w?.balance ?? null),
        client.prisma.dreemycards_users.findUnique({ where: { id: userId }, select: { functionalities: true } }),
    ]);
    if (money === null) return null;
    return { money, functionalities: user?.functionalities ?? null, registered: Boolean(user) };
}

export default class extends Command {
    constructor() {
        super("money", "Veja seu saldo pessoal em reais.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly().addUserOption((option) =>
            option.setName("usuario").setDescription("Mencione um usuário para ver o saldo dele.").setRequired(false),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const target = interaction.options.getUser("usuario") ?? interaction.user;
        const isSelf = target.id === interaction.user.id;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        let balance: Awaited<ReturnType<typeof findBalance>>;
        try {
            balance = await findBalance(client, target.id, isSelf);
        } catch (error) {
            console.error(`Erro ao consultar saldo de ${target.id}:`, error);
            return interaction.editReply({
                content: "Não consegui consultar o saldo agora. Tente novamente em instantes.",
                embeds: [],
                components: [],
            });
        }
        if (!balance) return replyError(interaction, "Esta pessoa ainda não tem carteira pessoal.");
        const look: MoneyLook = isSelf ? parseMoneyLook(balance.functionalities) : parseMoneyLook(null);
        const files = look.bannerUrl ? [] : [moneyLookAttachment()];
        const components = isSelf && balance.registered ? [moneyLookButton()] : [];

        const embed = new EmbedBuilder()
            .setAuthor({ name: target.username, iconURL: target.displayAvatarURL({ size: 128 }) })
            .setTitle(`Seu saldo: ${formatMoney(balance.money)}`)
            .setColor(look.embedColor)
            .setImage(look.bannerUrl ?? `attachment://${moneyLookAttachment().name}`)
            .setDescription(
                isSelf
                    ? "> *Receba salários do seu clube ou venda cartas. Use seu saldo em packs, cartas e redistribuição da ficha.*"
                    : null,
            )
            .setFooter(brandFooter(client, "Economia"));
        return interaction.editReply({ embeds: [embed], content: "", files, components });
    }
}
