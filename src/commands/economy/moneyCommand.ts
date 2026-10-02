import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { MESSAGES, brandFooter, formatMoney, replyError } from "../../ui/theme";
import { moneyLookAttachment, moneyLookButton, parseMoneyLook, type MoneyLook } from "../../controllers/moneyUi";

const BALANCE_CACHE_TTL_MS = 5_000;
const BALANCE_QUERY_TIMEOUT_MS = 2_500;
const balanceCache = new Map<string, { money: bigint; functionalities: unknown; expiresAt: number }>();

function isExpiredInteractionError(error: unknown): boolean {
    return error instanceof Error && "code" in error && (error as { code?: number }).code === 10062;
}

async function findBalance(client: DreemyClient, userId: string): Promise<{ money: bigint; functionalities: unknown } | null> {
    const cached = balanceCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) return { money: cached.money, functionalities: cached.functionalities };
    if (cached) balanceCache.delete(userId);

    const query = client.prisma.dreemycards_users.findUnique({ where: { id: userId }, select: { money: true, functionalities: true } });
    let timeout: NodeJS.Timeout;
    try {
        const timeoutPromise = new Promise<null>((_, reject) => {
            timeout = setTimeout(() => reject(new Error("BALANCE_QUERY_TIMEOUT")), BALANCE_QUERY_TIMEOUT_MS);
        });
        const user = await Promise.race([query, timeoutPromise]);
        if (!user) return null;
        balanceCache.set(userId, {
            money: user.money,
            functionalities: user.functionalities,
            expiresAt: Date.now() + BALANCE_CACHE_TTL_MS,
        });
        return user;
    } finally {
        clearTimeout(timeout!);
    }
}

export default class extends Command {
    constructor() {
        super("money", "Veja quantos euros você possui.", ["SendMessages"]);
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

        let balance: { money: bigint; functionalities: unknown } | null;
        try {
            balance = await findBalance(client, target.id);
        } catch (error) {
            if (isExpiredInteractionError(error)) throw error;
            console.error(`Erro ao consultar saldo de ${target.id}:`, error);
            return interaction.editReply({
                content: "Não consegui consultar o saldo agora. Tente novamente em instantes.",
                embeds: [],
                components: [],
            });
        }
        if (balance === null) return replyError(interaction, isSelf ? MESSAGES.notRegistered : MESSAGES.targetNotRegistered);
        const look: MoneyLook = isSelf ? parseMoneyLook(balance.functionalities) : parseMoneyLook(null);
        const files = look.bannerUrl ? [] : [moneyLookAttachment()];
        const components = isSelf ? [moneyLookButton()] : [];

        const embed = new EmbedBuilder()
            .setAuthor({ name: target.username, iconURL: target.displayAvatarURL({ size: 128 }) })
            .setTitle(`Seu saldo: ${formatMoney(balance.money)}`)
            .setColor(look.embedColor)
            .setImage(look.bannerUrl ?? `attachment://${moneyLookAttachment().name}`)
            .setDescription(isSelf ? "> *Ganhe mais vendendo cartas repetidas, no `/obter` e nos packs diários.*" : null)
            .setFooter(brandFooter(client, "Economia"));
        return interaction.editReply({ embeds: [embed], content: "", files, components });
    }
}
