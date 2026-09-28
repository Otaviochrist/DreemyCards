import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const testPlayers = [
    {
        id: "TEST-001",
        nome: "Rui Teste",
        pos: "gk",
        overall: 70,
        habilidade: 70,
        raridade: "bronze",
    },
    {
        id: "TEST-002",
        nome: "Duarte Teste",
        pos: "mc",
        overall: 72,
        habilidade: 72,
        raridade: "prata",
    },
    {
        id: "TEST-003",
        nome: "Nuno Teste",
        pos: "ca",
        overall: 75,
        habilidade: 75,
        raridade: "ouro",
    },
] as const;

async function main(): Promise<void> {
    const existing = await prisma.dreemycards_players.findUnique({
        where: { fdc: "1" },
    });

    const allPlayers = Array.isArray(existing?.all_players) ? existing.all_players : [];
    const existingIds = new Set(
        allPlayers
            .filter((player): player is { id: string } => typeof player === "object" && player !== null && "id" in player)
            .map((player) => player.id),
    );
    const newPlayers = testPlayers.filter((player) => !existingIds.has(player.id));
    const mergedAllPlayers = [...allPlayers, ...newPlayers];

    const byRarity = (rarity: string): object[] => {
        const current = existing?.[`${rarity}_players` as "bronze_players"] ?? [];
        const currentIds = new Set(
            current
                .filter((player): player is { id: string } => typeof player === "object" && player !== null && "id" in player)
                .map((player) => player.id),
        );
        return [
            ...current,
            ...newPlayers.filter((player) => player.raridade === rarity && !currentIds.has(player.id)),
        ];
    };

    await prisma.dreemycards_players.upsert({
        where: { fdc: "1" },
        update: {
            bronze_players: byRarity("bronze"),
            prata_players: byRarity("prata"),
            ouro_players: byRarity("ouro"),
            especial_players: existing?.especial_players ?? [],
            secreto_players: existing?.secreto_players ?? [],
            all_players: mergedAllPlayers,
            all_ids: Array.from(new Set([...(existing?.all_ids ?? []), ...newPlayers.map((player) => player.id)])),
        },
        create: {
            fdc: "1",
            bronze_players: [testPlayers[0]],
            prata_players: [testPlayers[1]],
            ouro_players: [testPlayers[2]],
            especial_players: [],
            secreto_players: [],
            all_players: testPlayers,
            all_ids: testPlayers.map((player) => player.id),
        },
    });

    console.log(newPlayers.length === 0
        ? "Os 3 jogadores de teste já estavam registados."
        : `${newPlayers.length} jogador(es) de teste adicionados.`);
}

main()
    .catch((error: unknown) => {
        console.error("Falha ao inserir jogadores de teste:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
