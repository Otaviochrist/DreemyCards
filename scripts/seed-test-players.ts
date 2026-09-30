import { PrismaClient } from "@prisma/client";
import { allTestPlayers, RARIDADES, type TestPlayer } from "./test-squads";

const prisma = new PrismaClient();

function idsOf(players: unknown[]): Set<string> {
    return new Set(
        players
            .filter((player): player is { id: string } =>
                typeof player === "object" && player !== null && "id" in player)
            .map((player) => player.id),
    );
}

async function main(): Promise<void> {
    const existing = await prisma.dreemycards_players.findUnique({
        where: { fdc: "1" },
    });

    const allPlayers: unknown[] = Array.isArray(existing?.all_players) ? existing.all_players : [];
    const existingIds = idsOf(allPlayers);
    const newPlayers = allTestPlayers.filter((player) => !existingIds.has(player.id));

    const byRarity = (rarity: TestPlayer["raridade"]): object[] => {
        const current: unknown[] = existing?.[`${rarity}_players` as "bronze_players"] ?? [];
        const currentIds = idsOf(current);
        return [
            ...current as object[],
            ...newPlayers.filter((player) => player.raridade === rarity && !currentIds.has(player.id)),
        ];
    };

    await prisma.dreemycards_players.upsert({
        where: { fdc: "1" },
        create: {
            fdc: "1",
            bronze_players: allTestPlayers.filter((player) => player.raridade === "bronze"),
            prata_players: allTestPlayers.filter((player) => player.raridade === "prata"),
            ouro_players: allTestPlayers.filter((player) => player.raridade === "ouro"),
            especial_players: allTestPlayers.filter((player) => player.raridade === "especial"),
            secreto_players: allTestPlayers.filter((player) => player.raridade === "secreto"),
            all_players: allTestPlayers,
            all_ids: allTestPlayers.map((player) => player.id),
        },
        update: {
            bronze_players: byRarity("bronze"),
            prata_players: byRarity("prata"),
            ouro_players: byRarity("ouro"),
            especial_players: byRarity("especial"),
            secreto_players: byRarity("secreto"),
            all_players: [...allPlayers as object[], ...newPlayers],
            all_ids: Array.from(new Set([
                ...(existing?.all_ids ?? []),
                ...newPlayers.map((player) => player.id),
            ])),
        },
    });

    console.log(newPlayers.length === 0
        ? `Os ${allTestPlayers.length} jogadores de teste já estavam registrados.`
        : `${newPlayers.length} jogador(es) de teste adicionados (${RARIDADES.join(", ")}).`);
}

main()
    .catch((error: unknown) => {
        console.error("Falha ao inserir jogadores de teste:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
