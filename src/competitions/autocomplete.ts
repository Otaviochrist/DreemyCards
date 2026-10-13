import type { AutocompleteInteraction } from "discord.js";
import type DreemyClient from "../client";
import { SERIE_A_CLUBS } from "../config/serieA";
import { isAdminInteraction, isUserBlacklisted } from "../security/authorization";
import { configOf, statusLabel } from "./config";
const fold = (value: string) =>
    value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
export async function competitionAutocomplete(client: DreemyClient, i: AutocompleteInteraction, staffOnly: boolean) {
    const staff = isAdminInteraction(i);
    if (!i.guildId || (staffOnly && !staff) || (await isUserBlacklisted(client, i.user.id))) {
        await i.respond([]);
        return;
    }
    const focused = i.options.getFocused(true),
        q = fold(String(focused.value)),
        sub = i.options.getSubcommand(),
        name = focused.name;
    let choices: { name: string; value: string }[] = [];
    const editions = await client.prisma.dreemycompetitions_editions.findMany({
        where: { guildId: i.guildId, ...(!staff ? { status: { not: "draft" } } : {}) },
        orderBy: { createdAt: "desc" },
    });
    const ids = editions.map((e) => e.uuid);
    if (name === "equipe" || name === "clube") {
        choices = SERIE_A_CLUBS.map((n) => ({ name: n, value: n }));
        if (name === "equipe") {
            const npcs = await client.prisma.dreemycompetitions_npcs.findMany({ orderBy: { name: "asc" }, take: 100 });
            choices.push(...npcs.map((n) => ({ name: `${n.name} · NPC estrangeiro`, value: `npc:${n.uuid}` })));
        }
    } else if (name === "participante" || name === "faixa") {
        const selected = i.options.getString("id"),
            e = editions.find((e) => e.uuid === selected);
        if (e) {
            if (name === "faixa") choices = configOf(e.config).zones.map((z) => ({ name: `${z.name} (${z.from}º–${z.to}º)`, value: z.id }));
            else {
                const teams = await client.prisma.dreemycompetitions_participants.findMany({ where: { editionId: e.uuid } });
                choices = teams.map((t) => ({ name: t.name, value: t.uuid }));
            }
        }
    } else if (name === "vaga") {
        const rights = await client.prisma.dreemycompetitions_entitlements.findMany({
            where: { editionId: { in: ids }, status: sub === "vaga-revisar" ? "review" : "pending" },
            take: 100,
        });
        const teams = await client.prisma.dreemycompetitions_participants.findMany({
            where: { uuid: { in: rights.map((r) => r.participantId) } },
        });
        choices = rights.map((r) => ({
            name: `${teams.find((t) => t.uuid === r.participantId)?.name} → ${(r.destination as { name: string }).name} · ${statusLabel(r.status)}`,
            value: r.uuid,
        }));
    } else if (name === "jogo" || (name === "id" && sub === "jogo")) {
        const teams = await client.prisma.dreemycompetitions_participants.findMany({ where: { editionId: { in: ids } } });
        const matching = teams.filter((t) => fold(t.name).includes(q)).map((t) => t.uuid);
        const games = await client.prisma.dreemycompetitions_fixtures.findMany({
            where: {
                editionId: { in: ids },
                status: sub === "escalar" ? { in: ["scheduled", "lobby"] } : { not: "cancelled" },
                ...(q
                    ? { OR: [{ uuid: { contains: String(focused.value) } }, { homeId: { in: matching } }, { awayId: { in: matching } }] }
                    : {}),
            },
            orderBy: [{ stage: "desc" }, { round: "asc" }],
            take: 100,
        });
        choices = games
            .filter((f) => f.homeId !== f.awayId)
            .map((f) => ({
                name: `${teams.find((t) => t.uuid === f.homeId)?.name} × ${teams.find((t) => t.uuid === f.awayId)?.name} · R${f.round} · ${statusLabel(f.status)}`,
                value: f.uuid,
            }));
    } else choices = editions.map((e) => ({ name: `${e.name} · ${e.season} · ${statusLabel(e.status)}`, value: e.uuid }));
    await i.respond(
        choices
            .filter((c) => !q || fold(c.name).includes(q) || fold(c.value).includes(q))
            .slice(0, 25)
            .map((c) => ({ ...c, name: c.name.slice(0, 100) })),
    );
}
