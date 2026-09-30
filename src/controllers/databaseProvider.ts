import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();

export async function connect(): Promise<void> {
    await prisma.$connect();
    console.log("[Prisma] Conexão com o banco de dados estabelecida.");
}
