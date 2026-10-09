import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { initializeWallets } from "../src/economy/wallet";
import { initializeClubs } from "../src/economy/clubs";

const db = new PrismaClient();
async function main() {
    await initializeWallets(db);
    await initializeClubs(db);
    const result = await db.dreemyeconomy_wallets.aggregate({ _sum: { balance: true }, _count: true });
    console.log(
        `Economia inicializada: ${result._count} carteiras; saldo utilizável total R$ ${result._sum.balance ?? 0n}. Saldos antigos arquivados; executar novamente não concede outro bônus.`,
    );
}
main()
    .catch((error) => {
        console.error("Falha na inicialização:", error);
        process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
