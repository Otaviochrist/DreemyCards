const GENERIC = "Não foi possível concluir a ação agora. Tente novamente mais tarde.";

/**
 * Erro técnico: banco, Discord, rede ou defeito de programação. A mensagem dele é interna (inglês, nomes de tabela)
 * e não pode chegar ao jogador. Erro de regra é um `Error` comum, ou uma subclasse do projeto, com texto em pt-BR.
 */
export function isTechnicalError(error: unknown): boolean {
    if (!(error instanceof Error)) return true;
    // Prisma (`clientVersion`, `code`), Discord (`code`, `status`) e Node (`code`, `errno`) marcam os próprios erros.
    if ("code" in error || "errno" in error || "status" in error || "clientVersion" in error) return true;
    if (error.name.startsWith("PrismaClient") || error.name === "AbortError" || error.name === "TimeoutError") return true;
    return (
        error instanceof TypeError ||
        error instanceof RangeError ||
        error instanceof ReferenceError ||
        error instanceof SyntaxError ||
        error instanceof AggregateError
    );
}

/**
 * Texto que pode ser mostrado ao jogador: a mensagem do erro de regra ou, em falha técnica, o texto genérico.
 * A falha técnica é registrada aqui, com `context`, para não se perder quando o chamador só mostra a resposta.
 */
export function userErrorText(error: unknown, context: string, fallback = GENERIC): string {
    if (!isTechnicalError(error)) return (error as Error).message;
    console.error(`[${context}] Falha técnica:`, error);
    return fallback;
}
