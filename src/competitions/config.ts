import type { Prisma } from "@prisma/client";

export type CompetitionFormat = "league" | "knockout" | "groups";
export type Destination = { kind: "competition" | "division" | "phase"; name: string; editionId?: string; phase?: string };
export type Zone = { id: string; name: string; color: string; from: number; to: number; destination?: Destination };
export type CompetitionConfig = {
    preset?: "brasileirao" | "preseason";
    turns: 1 | 2;
    legs: 1 | 2;
    extraTime: boolean;
    groups: number;
    advancePerGroup: number;
    zones: Zone[];
    prizes: { position: number; amount: string; salary?: string }[];
    tieCriteria?: ("won" | "gd" | "gf")[];
    tieBreakOrder: string[];
};
export type StaffActor = { id: string; guildId: string; staff: boolean };
export const DEFAULT_CONFIG: CompetitionConfig = {
    turns: 1,
    legs: 1,
    extraTime: false,
    groups: 2,
    advancePerGroup: 2,
    zones: [],
    prizes: [],
    tieBreakOrder: [],
};
export const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
export function configOf(value: unknown): CompetitionConfig {
    return { ...DEFAULT_CONFIG, ...(value as Partial<CompetitionConfig>) };
}
export function isPreseason(edition: { name: string; config: unknown }): boolean {
    return (
        configOf(edition.config).preset === "preseason" ||
        /^pre[ -]+temporada\b/i.test(edition.name.normalize("NFD").replace(/\p{M}/gu, "").trim())
    );
}
export function requireStaff(actor: StaffActor, guildId = actor.guildId): void {
    if (!actor.staff || actor.guildId !== guildId) throw new Error("Ação exclusiva da staff deste servidor.");
}
export function httpsUrl(value: string): string {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Use uma URL https pública para o escudo.");
    return parsed.toString();
}
export function validateConfig(c: CompetitionConfig): void {
    if (c.preset !== undefined && c.preset !== "brasileirao" && c.preset !== "preseason") throw new Error("Modelo de competição inválido.");
    if (![1, 2].includes(c.turns) || ![1, 2].includes(c.legs) || typeof c.extraTime !== "boolean")
        throw new Error("Turnos/pernas: 1 ou 2; prorrogação: true ou false.");
    if (
        !Number.isInteger(c.groups) ||
        c.groups < 1 ||
        c.groups > 10 ||
        !Number.isInteger(c.advancePerGroup) ||
        c.advancePerGroup < 1 ||
        c.advancePerGroup > 10
    )
        throw new Error("Grupos: 1–10; classificados por grupo: 1–10.");
    if (
        !Array.isArray(c.zones) ||
        c.zones.length > 20 ||
        !Array.isArray(c.prizes) ||
        c.prizes.length > 20 ||
        !Array.isArray(c.tieBreakOrder)
    )
        throw new Error("Configuração de faixas/prêmios inválida.");
    const used = new Set<number>(),
        ids = new Set<string>(),
        positions = new Set<number>();
    for (const z of c.zones) {
        if (!z || !z.id || z.id.length > 40 || ids.has(z.id) || !z.name?.trim() || z.name.length > 60 || !/^#[0-9a-f]{6}$/i.test(z.color))
            throw new Error("Cada faixa precisa de ID único, nome até 60 caracteres e cor #RRGGBB.");
        if (!Number.isInteger(z.from) || !Number.isInteger(z.to) || z.from < 1 || z.to < z.from || z.to > 20)
            throw new Error("Faixa deve ter posições válidas de 1–20.");
        for (let n = z.from; n <= z.to; n++) {
            if (used.has(n)) throw new Error("Faixas não podem se sobrepor.");
            used.add(n);
        }
        ids.add(z.id);
        if (
            z.destination &&
            (!["competition", "division", "phase"].includes(z.destination.kind) ||
                !z.destination.name?.trim() ||
                z.destination.name.length > 100)
        )
            throw new Error("Destino precisa de tipo e nome válido.");
    }
    for (const p of c.prizes) {
        if (
            !Number.isInteger(p.position) ||
            p.position < 1 ||
            p.position > 20 ||
            positions.has(p.position) ||
            !/^\d{1,15}$/.test(p.amount) ||
            (p.salary !== undefined && !/^\d{1,15}$/.test(p.salary))
        )
            throw new Error("Prêmios precisam de posição única 1–20 e valor em reais inteiros (string).");
        positions.add(p.position);
    }
    if (
        c.tieCriteria &&
        (c.tieCriteria.length !== 3 || new Set(c.tieCriteria).size !== 3 || c.tieCriteria.some((key) => !["won", "gd", "gf"].includes(key)))
    )
        throw new Error("Desempates: vitórias, saldo e gols, em ordem sem repetições.");
    if (c.tieBreakOrder.some((id) => typeof id !== "string") || new Set(c.tieBreakOrder).size !== c.tieBreakOrder.length)
        throw new Error("Ordem de desempate precisa de IDs distintos.");
}

export function competitionError(error: unknown): string {
    if (error instanceof Error && !("code" in error)) return error.message;
    console.error("[competições] Falha na operação:", error instanceof Error ? error.message : error);
    return "Não foi possível concluir agora. Tente novamente em instantes.";
}

export const statusLabel = (value: string) =>
    (
        ({
            draft: "Rascunho",
            open: "Em andamento",
            closed: "Encerrada",
            review: "Em revisão",
            cancelled: "Cancelada",
            scheduled: "Agendado",
            lobby: "Aguardando prontidão",
            live: "Ao vivo",
            done: "Concluído",
            wo: "W.O.",
            pending: "Pendente",
            assigned: "Vinculada",
        }) as Record<string, string>
    )[value] ?? "Indisponível";
export const formatLabel = (value: string) =>
    (({ league: "Liga", knockout: "Mata-mata", groups: "Grupos e mata-mata" }) as Record<string, string>)[value] ?? "Competição";
export const phaseLabel = (value: string) =>
    (
        ({
            open: "Bola em jogo",
            await_control: "Aguardando domínio",
            await_dribble: "Aguardando drible",
            dead: "Bola parada",
            ended: "Encerrada",
            penalties: "Disputa de pênaltis",
        }) as Record<string, string>
    )[value] ?? "Aguardando início";
