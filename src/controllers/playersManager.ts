import type DreemyClient from "../client";
import { time, warning } from "../functions/logger";
import { weightedPick, pickRandom } from "../functions/random";
import { priceForOverall, type RarityWeights } from "../config/economy";
import { formatMoney } from "../ui/theme";
import { POSITION_NAMES, lineupPlayers, type Jogadores } from "./formationController";
import { RARIDADES, emptyCatalog, type Catalog, type Player } from "../types/player";

type CatalogRow = {
    bronze_players: unknown[];
    prata_players: unknown[];
    ouro_players: unknown[];
    especial_players: unknown[];
    secreto_players: unknown[];
    all_players: unknown[];
};

/** Minúsculas, sem acentos e com espaços simples: "  Júlio César " -> "julio cesar". */
export function normalizeName(name: string): string {
    return name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

function isPlayer(value: unknown): value is Player {
    return (
        typeof value === "object" &&
        value !== null &&
        typeof (value as Player).id === "string" &&
        typeof (value as Player).nome === "string"
    );
}

export function buildCatalog(row: CatalogRow | null): Catalog {
    const catalog = emptyCatalog();
    if (!row) return catalog;
    catalog.all = row.all_players.filter(isPlayer);
    for (const rarity of RARIDADES) {
        catalog.byRarity[rarity] = row[`${rarity}_players`].filter(isPlayer);
    }
    for (const player of catalog.all) {
        catalog.byId.set(player.id, player);
        const key = normalizeName(player.nome);
        if (!catalog.byName.has(key)) catalog.byName.set(key, player);
    }
    return catalog;
}

export async function cards2client(client: DreemyClient): Promise<void> {
    const row = await client.prisma.dreemycards_players.findUnique({ where: { fdc: "1" } });
    client.catalog = buildCatalog(row);
    if (!row) {
        console.warn("[Players Controller] Nenhum catálogo de jogadores foi encontrado (fdc=1).");
        return;
    }
    console.log(`[ ${warning("Players Controller")} ] ${time()} ${client.catalog.all.length} jogadores carregados do banco.`);
}

/**
 * Sorteia `count` cartas sem repetir nome dentro do mesmo sorteio. A raridade
 * sai pelos pesos e a carta é escolhida uniformemente dentro da raridade.
 */
export function generatePlayers(catalog: Catalog, chances: RarityWeights, count: number, random: () => number = Math.random): Player[] {
    const picked = new Map<string, Player>();
    const maxAttempts = Math.max(count * 100, 100);
    for (let attempt = 0; attempt < maxAttempts && picked.size < count; attempt++) {
        const rarity = weightedPick(RARIDADES, chances, random);
        if (!rarity) break;
        const player = pickRandom(catalog.byRarity[rarity], random);
        if (player?.pos && !picked.has(player.nome)) picked.set(player.nome, player);
    }
    if (picked.size < count) {
        throw new Error(`Não foi possível sortear ${count} jogadores únicos após ${maxAttempts} tentativas.`);
    }
    return [...picked.values()].sort((a, b) => Number(a.overall) - Number(b.overall));
}

export function resolvePlayerPosition(player: Pick<Player, "pos">): string {
    return POSITION_NAMES[player.pos] ?? String(player.pos);
}

export function calculatePlayer(player: Pick<Player, "overall">, type: "compra" | "venda"): { value: number; format: string } {
    const value = priceForOverall(Number.parseInt(String(player.overall), 10), type);
    return { value, format: formatMoney(value) };
}

export function lineupValue(lineup: Jogadores): number {
    return lineupPlayers(lineup).reduce((sum, player) => sum + calculatePlayer(player, "compra").value, 0);
}

/** Procura pelo ID exato e depois pelo nome (sem diferenciar acentos e maiúsculas). */
export function findPlayer(catalog: Catalog, query: string): Player | undefined {
    const trimmed = query.trim();
    return catalog.byId.get(trimmed) ?? catalog.byName.get(normalizeName(trimmed));
}

export function ownedPlayers(catalog: Catalog, elenco: string[]): Player[] {
    const seen = new Set<string>();
    const players: Player[] = [];
    for (const id of elenco) {
        if (seen.has(id)) continue;
        seen.add(id);
        const player = catalog.byId.get(id);
        if (player) players.push(player);
    }
    return players;
}

/** Sugestões para autocomplete: nomes que começam com o texto primeiro, depois os que contêm. */
export function searchPlayers(pool: Player[], query: string, limit = 25): Player[] {
    const needle = normalizeName(query);
    if (!needle) return pool.slice(0, limit);
    const starts: Player[] = [];
    const contains: Player[] = [];
    for (const player of pool) {
        const name = normalizeName(player.nome);
        if (name.startsWith(needle) || player.id === query.trim()) starts.push(player);
        else if (name.includes(needle)) contains.push(player);
        if (starts.length >= limit) break;
    }
    return [...starts, ...contains].slice(0, limit);
}

/** Tira apelidos entre parênteses: "Ronaldo (R9)" -> "Ronaldo". */
export function displayName(nome: string): string {
    return nome.replace(/\([^)]+\)/g, "").trim();
}
