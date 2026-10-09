import { financialTransaction, ensureWallet } from "../src/economy/wallet";
import { PrismaClient } from "@prisma/client";
import { buildJogadores, squadA, squadB, type TestPlayer } from "./test-squads";

const prisma = new PrismaClient();

async function seedUser(userId: string, squad: TestPlayer[], timeName: string, timeSigla: string): Promise<void> {
    const jogadores = buildJogadores(squad);
    const elenco = squad.map((player) => player.id);

    await prisma.dreemycards_users.upsert({
        where: { id: userId },
        // Num usuário que já existe só mexemos no elenco e na escalação,
        // para não apagar o nome do time nem o dinheiro dele.
        update: { elenco, jogadores },
        create: {
            id: userId,
            timeName,
            timeSigla,
            money: 0n,
            vantages: { premium: false, booster: false },
            functionalities: {},
            elenco,
            jogadores,
        },
    });

    await financialTransaction(prisma, (tx) => ensureWallet(tx, userId));
    const habilidadeTotal = squad.reduce((total, player) => total + player.habilidade, 0);
    console.log(`${userId} -> ${timeName} (${elenco.length} jogadores, habilidade total ${habilidadeTotal})`);
}

async function main(): Promise<void> {
    const [idTime1, idTime2] = process.argv.slice(2);
    if (!idTime1 || !idTime2) {
        throw new Error("Uso: npm run seed:test-match -- <ID_DISCORD_1> <ID_DISCORD_2>");
    }
    if (idTime1 === idTime2) {
        throw new Error("Os dois IDs precisam ser diferentes: uma partida precisa de dois usuários.");
    }
    if (![idTime1, idTime2].every((id) => /^\d{17,20}$/.test(id))) {
        throw new Error("Os IDs do Discord são numéricos (17 a 20 dígitos). Ative o Modo de Programador e use 'Copiar ID de Usuário'.");
    }

    const catalogo = await prisma.dreemycards_players.findUnique({ where: { fdc: "1" } });
    const idsNoCatalogo = new Set(catalogo?.all_ids ?? []);
    const faltam = [...squadA, ...squadB].map((player) => player.id).filter((id) => !idsNoCatalogo.has(id));
    if (faltam.length > 0) {
        throw new Error(`Faltam ${faltam.length} jogadores de teste no catálogo. Rode primeiro: npm run seed:test-players`);
    }

    await seedUser(idTime1, squadA, "Time Teste A", "TSA");
    await seedUser(idTime2, squadB, "Time Teste B", "TSB");
    console.log("Pronto. Os dois usuários têm escalação completa e podem jogar /match.");
}

main()
    .catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
