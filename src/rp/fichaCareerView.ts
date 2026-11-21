import { randomUUID } from "node:crypto";
import type { Message, MessageComponentInteraction } from "discord.js";
import type DreemyClient from "../client";
import { collectButtons, collectUserSelect } from "../controllers/collectorController";
import { clubCrestFor } from "../ui/clubBanner";
import { playerCareer } from "../competitions/career";
import { careerEmbed, careerNavigation, careerUserSelect, careerYears, type CareerPage } from "./careerUi";

/** `/ficha` → Carreira: estatísticas oficiais, com navegação por temporada e seletor de outro jogador. */
export async function replyCareer(client: DreemyClient, select: MessageComponentInteraction, discordId: string, message: Message) {
    const selectId = randomUUID();
    const navigationIds = { newer: randomUUID(), total: randomUUID(), older: randomUUID() };
    let user = discordId === select.user.id ? select.user : await client.users.fetch(discordId);
    let career = await playerCareer(client.prisma, select.guildId!, discordId);
    let page: CareerPage = careerYears(career)[0] ?? null;
    let busy = false;
    const render = async (target: { editReply: (data: object) => Promise<unknown> }) => {
        const embed = careerEmbed(user, career, page, (name) => {
            const normalize = (value: string) =>
                value
                    .normalize("NFD")
                    .replace(/[̀-ͯ]/g, "")
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, "");
            return client.emojis.cache.find((emoji) => normalize(emoji.name ?? "") === normalize(name))?.toString() ?? name;
        });
        const currentPage = page === null || page === careerYears(career)[0];
        const club = currentPage ? career.identity?.club : career.seasons.find((season) => season.season === page)?.clubs?.[0];
        const crest = club ? clubCrestFor(club) : null;
        if (crest) embed.setThumbnail(crest.url);
        await target.editReply({
            embeds: [embed],
            components: [
                careerUserSelect(selectId),
                careerNavigation(career, page, navigationIds, user.id === select.user.id && Boolean(career.identity?.look)),
            ],
            files: crest ? [crest.file] : [],
            attachments: [],
        });
    };
    await render(select);
    const buttons = collectButtons({
        client,
        message,
        allowedUserIds: [select.user.id],
        customIds: Object.values(navigationIds),
        time: 180_000,
        multiple: true,
        onCollect: async (button) => {
            if (busy) return;
            busy = true;
            try {
                const years = careerYears(career);
                const index = page === null ? -1 : years.indexOf(page);
                if (button.customId === navigationIds.total) page = page === null ? (years[0] ?? null) : null;
                else if (button.customId === navigationIds.newer && index > 0) page = years[index - 1];
                else if (button.customId === navigationIds.older && index >= 0 && index < years.length - 1) page = years[index + 1];
                await render(button);
            } finally {
                busy = false;
            }
        },
    });
    collectUserSelect({
        client,
        message,
        allowedUserIds: [select.user.id],
        customIds: [selectId],
        time: 180_000,
        multiple: true,
        onCollect: async (picker) => {
            if (busy) return;
            busy = true;
            try {
                const id = picker.values[0];
                const nextUser = id === select.user.id ? select.user : await client.users.fetch(id);
                const nextCareer = await playerCareer(client.prisma, select.guildId!, id);
                user = nextUser;
                career = nextCareer;
                page = careerYears(career)[0] ?? null;
                await render(picker);
            } finally {
                busy = false;
            }
        },
        onEnd: async () => {
            buttons.stop();
            await message.edit({ components: [] }).catch(() => undefined);
        },
    });
}
