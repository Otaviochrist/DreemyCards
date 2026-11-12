import { createCanvas, GlobalFonts, loadImage, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ensureFonts, FONT, loadRemoteImage } from "./canvas";

export type RoundPosterMatch = {
    home: string;
    away: string;
    homeCrest?: string | null;
    awayCrest?: string | null;
    score?: { home: number; away: number };
};

const ASSETS = path.join(process.cwd(), "assets");
const CREST_DIR = path.join(ASSETS, "competition-crests");
const DISPLAY = "DreemyPosterCondensed";
const DISPLAY_ITALIC = "DreemyPosterCondensedItalic";
const YELLOW = "#f5c814";
// Layout follows the approved 1024×576 reference, rendered at 2× for Discord.
const S = 2;
const W = 1024 * S;
const H = 576 * S;
const SHORT_NAMES: Record<string, string> = {
    "Red Bull Bragantino": "Bragantino",
    "Athletico Paranaense": "Athletico-PR",
    "Atlético Mineiro": "Atlético-MG",
    "Vasco da Gama": "Vasco",
};

let posterFontsReady = false;
function ensurePosterFonts(): void {
    ensureFonts();
    if (posterFontsReady) return;
    const dir = path.join(ASSETS, "fonts");
    GlobalFonts.registerFromPath(path.join(dir, "BarlowCondensed-Black.ttf"), DISPLAY);
    GlobalFonts.registerFromPath(path.join(dir, "BarlowCondensed-BlackItalic.ttf"), DISPLAY_ITALIC);
    posterFontsReady = true;
}

let background: Promise<Image | null> | null = null;
let icon: Promise<Image | null> | null = null;

let crestIndexCache: Record<string, string> | null = null;
function crestIndex(): Record<string, string> {
    if (crestIndexCache) return crestIndexCache;
    const file = path.join(CREST_DIR, "index.json");
    crestIndexCache = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
    return crestIndexCache;
}

/** Nome do anexo do pôster da rodada. JPEG: codifica em ~70 ms contra ~1,6 s do PNG e pesa 7× menos. */
export const ROUND_POSTER_FILE = "rodada.jpg";
const ROUND_POSTER_QUALITY = 92;

/** Pôsteres prontos, por conteúdo. Evita renderizar de novo a cada navegação do calendário. */
export const POSTER_CACHE_TTL_MS = 10 * 60_000;
export const POSTER_CACHE_MAX = 24;
/** Escudos já convertidos para branco. O maior (220 px) ocupa cerca de 190 KB. */
const CREST_CACHE_MAX = 96;

type PosterEntry = { expires: number; image: Promise<Buffer> };
const posterCache = new Map<string, PosterEntry>();
const crestCache = new Map<string, Canvas>();
let renderQueue: Promise<unknown> = Promise.resolve();

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Devolve o pôster do cache ou o renderiza. Pedidos iguais simultâneos compartilham a mesma renderização,
 * e renderizações diferentes entram em fila: no máximo uma tela de 2048×1152 (9 MB) viva por vez.
 */
function cachedPoster(parts: unknown, render: () => Promise<Buffer>): Promise<Buffer> {
    const key = createHash("sha1").update(JSON.stringify(parts)).digest("hex");
    const now = Date.now();
    const hit = posterCache.get(key);
    if (hit && hit.expires > now) {
        posterCache.delete(key);
        posterCache.set(key, hit);
        return hit.image;
    }
    posterCache.delete(key);
    const image = renderQueue.then(render);
    renderQueue = image.catch(() => undefined);
    posterCache.set(key, { expires: now + POSTER_CACHE_TTL_MS, image });
    // Uma falha não fica guardada: o próximo pedido tenta de novo.
    image.catch(() => {
        if (posterCache.get(key)?.image === image) posterCache.delete(key);
    });
    for (const [oldKey, entry] of posterCache) {
        if (posterCache.size <= POSTER_CACHE_MAX && entry.expires > now) break;
        posterCache.delete(oldKey);
    }
    return image;
}

/** Esvazia os caches de pôster e de escudo (testes e recarga manual). */
export function clearPosterCache(): void {
    posterCache.clear();
    crestCache.clear();
    crestIndexCache = null;
    roundBase = null;
}

const matchKey = (m: RoundPosterMatch) => [
    m.home,
    m.away,
    m.homeCrest ?? null,
    m.awayCrest ?? null,
    m.score?.home ?? null,
    m.score?.away ?? null,
];

/** Escudo branco no tamanho pedido, do cache ou calculado agora. Cede o event loop depois de cada cálculo. */
async function preparedCrest(name: string, url: string | null | undefined, size: number): Promise<Canvas | null> {
    const key = `${name}|${url ?? ""}|${Math.round(size)}`;
    const hit = crestCache.get(key);
    if (hit) {
        crestCache.delete(key);
        crestCache.set(key, hit);
        return hit;
    }
    const crest = await crestOf(name, url, crestIndex());
    if (!crest) return null;
    const white = whiteCrest(crest, size, name);
    crestCache.set(key, white);
    for (const oldKey of crestCache.keys()) {
        if (crestCache.size <= CREST_CACHE_MAX) break;
        crestCache.delete(oldKey);
    }
    await yieldToEventLoop();
    return white;
}

/** Prepara os escudos em sequência, para que o trabalho pesado nunca se acumule num único bloco síncrono. */
async function preparedCrests(matches: RoundPosterMatch[], size: number): Promise<(readonly [Canvas | null, Canvas | null])[]> {
    const pairs: (readonly [Canvas | null, Canvas | null])[] = [];
    for (const m of matches) {
        pairs.push([await preparedCrest(m.home, m.homeCrest, size), await preparedCrest(m.away, m.awayCrest, size)] as const);
    }
    return pairs;
}

async function crestOf(name: string, url: string | null | undefined, index: Record<string, string>): Promise<Image | null> {
    if (url) {
        const remote = await loadRemoteImage(url);
        if (remote) return remote;
    }
    const file = index[name];
    return file ? loadImage(path.join(CREST_DIR, file)).catch(() => null) : null;
}

/** Converts a colored crest into the white line-art look of the reference. */
export function whiteCrest(crest: Image, size: number, name?: string) {
    const ratio = Math.min(size / crest.width, size / crest.height);
    const w = Math.max(1, Math.round(crest.width * ratio));
    const h = Math.max(1, Math.round(crest.height * ratio));
    // Extract the monochrome mask before shrinking, so thin details contribute to the final pixels.
    const detail = Math.max(1, Math.min(4, 512 / Math.max(w, h), crest.width / w, crest.height / h));
    const source = createCanvas(Math.round(w * detail), Math.round(h * detail));
    const mask = source.getContext("2d");
    mask.imageSmoothingQuality = "high";
    mask.drawImage(crest, 0, 0, source.width, source.height);
    const data = mask.getImageData(0, 0, source.width, source.height);
    const pixels = data.data;
    const luminance = (i: number) => (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
    let opaque = 0;
    let dark = 0;
    let total = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] <= 128) continue;
        const light = luminance(i);
        opaque++;
        total += light;
        if (light < 0.6) dark++;
    }
    const mostlyDark = opaque > 0 && dark / opaque > 0.7;
    const cutoff = mostlyDark ? Math.min(0.82, total / opaque + 0.16) : 0.82;
    const soft = mostlyDark ? 0.18 : 0.25;
    const flamengo = name?.trim().toLowerCase() === "flamengo";
    for (let i = 0; i < pixels.length; i += 4) {
        const light = luminance(i);
        let ink = Math.max(0, Math.min(1, (cutoff - light) / soft));
        if (flamengo) {
            // The original red field and stripes become transparent; the dark stripes stay white.
            const red = (pixels[i] - Math.max(pixels[i + 1], pixels[i + 2])) / 255;
            ink *= 1 - Math.max(0, Math.min(1, (red - 0.05) / 0.28));
            // Only the white CRF inside the upper-left field becomes gray.
            const x = ((i / 4) % source.width) / source.width;
            const y = Math.floor(i / 4 / source.width) / source.height;
            if (x >= 0.17 && x <= 0.46 && y >= 0.075 && y <= 0.345) {
                const monogram = Math.max(0, Math.min(1, (light - 0.76) / 0.2));
                ink = Math.max(ink, 0.68 * monogram);
            }
        }
        pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
        pixels[i + 3] = Math.round(pixels[i + 3] * ink);
    }
    mask.putImageData(data, 0, 0);
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, w, h);
    return canvas;
}

function fitText(ctx: SKRSContext2D, text: string, font: (size: number) => string, size: number, maxWidth: number): void {
    let current = size;
    ctx.font = font(current);
    while (current > 10 && ctx.measureText(text).width > maxWidth) {
        current -= 1;
        ctx.font = font(current);
    }
}

function shadow(ctx: SKRSContext2D, blur: number, offset: number): void {
    ctx.shadowColor = "rgba(0,0,0,0.65)";
    ctx.shadowBlur = blur * S;
    ctx.shadowOffsetY = offset * S;
}

function clearShadow(ctx: SKRSContext2D): void {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
}

/** Pôster "Jogos da rodada" em JPEG (`ROUND_POSTER_FILE`). Usa cache por rodada, clubes, escudos e placares. */
export function roundPoster(round: number, matches: RoundPosterMatch[]): Promise<Buffer> {
    return cachedPoster(["round", round, matches.map(matchKey)], () => renderRoundPoster(round, matches));
}

/** Fundo, véu, marca e título: iguais em toda rodada. Desenhados uma vez (o título com sombra custa ~80 ms) e reaproveitados. */
let roundBase: Promise<Canvas> | null = null;
async function drawRoundBase(): Promise<Canvas> {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const bg = await (background ??= loadImage(path.join(ASSETS, "competition", "rodada-bg.jpg")).catch(() => null));
    if (bg) {
        const ratio = Math.max(W / bg.width, H / bg.height);
        ctx.drawImage(bg, (W - bg.width * ratio) / 2, (H - bg.height * ratio) / 2, bg.width * ratio, bg.height * ratio);
    } else {
        ctx.fillStyle = "#0b2a1a";
        ctx.fillRect(0, 0, W, H);
    }
    const veil = ctx.createRadialGradient(W / 2, H * 0.55, H * 0.1, W / 2, H * 0.55, W * 0.62);
    veil.addColorStop(0, "rgba(3,18,10,0.42)");
    veil.addColorStop(1, "rgba(3,18,10,0.62)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);

    const player = await (icon ??= loadImage(path.join(ASSETS, "competition", "dreemy-player-icon.png")).catch(() => null));
    if (player) ctx.drawImage(player, 418 * S, 13 * S, 58 * S, 58 * S);
    ctx.fillStyle = YELLOW;
    ctx.font = `${30 * S}px ${DISPLAY_ITALIC}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("DREEMY", 478 * S, 57 * S);
    ctx.fillRect(268 * S, 51 * S, 117 * S, 2 * S);
    ctx.fillRect(640 * S, 51 * S, 117 * S, 2 * S);

    shadow(ctx, 10, 4);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    fitText(ctx, "JOGOS DA RODADA", (size) => `${size}px ${DISPLAY}`, 104 * S, 566 * S);
    ctx.fillText("JOGOS DA RODADA", 512 * S, 152 * S);
    clearShadow(ctx);
    return canvas;
}

async function renderRoundPoster(round: number, matches: RoundPosterMatch[]): Promise<Buffer> {
    ensurePosterFonts();
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    roundBase ??= drawRoundBase();
    roundBase.catch(() => (roundBase = null));
    ctx.drawImage(await roundBase, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    const label = `${round}ª RODADA`;
    ctx.font = `${27 * S}px ${DISPLAY_ITALIC}`;
    const badgeW = Math.max(196 * S, ctx.measureText(label).width + 48 * S);
    const bx = 507 * S - badgeW / 2;
    const slant = 12 * S;
    ctx.fillStyle = YELLOW;
    ctx.beginPath();
    ctx.moveTo(bx + slant, 161 * S);
    ctx.lineTo(bx + badgeW, 161 * S);
    ctx.lineTo(bx + badgeW - slant, 192 * S);
    ctx.lineTo(bx, 192 * S);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#101010";
    ctx.fillText(label, 507 * S, 186 * S);

    const rows = Math.max(1, Math.ceil(matches.length / 2));
    const step = rows > 1 ? Math.min(63, 252 / (rows - 1)) : 0;
    const crestSize = Math.min(52, step ? step - 8 : 52);
    const crests = await preparedCrests(matches, crestSize * S);
    const spread = matches.some((m) => m.score) ? 66 : 51;
    const columns = [
        { home: 276 - spread, x: 276, away: 276 + spread, homeWidth: 170 - (spread - 51), awayWidth: 150 - (spread - 51) },
        { home: 773 - spread, x: 773, away: 773 + spread, homeWidth: 190 - (spread - 51), awayWidth: 140 - (spread - 51) },
    ];
    // O cabeçalho e cada par de linhas são desenhados em fatias, com o event loop livre entre elas.
    await yieldToEventLoop();
    for (const [i, match] of matches.entries()) {
        if (i > 0 && i % 4 === 0) await yieldToEventLoop();
        const col = columns[i % 2];
        const y = (242 + Math.floor(i / 2) * step) * S;
        drawCrest(ctx, crests[i][0], col.home * S, y);
        drawCrest(ctx, crests[i][1], col.away * S, y);
        shadow(ctx, 4, 2);
        ctx.fillStyle = YELLOW;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (match.score) {
            ctx.font = `900 ${18 * S}px ${FONT}`;
            ctx.fillText("x", col.x * S, y - 1 * S);
            ctx.fillStyle = "#ffffff";
            ctx.font = `${30 * S}px ${DISPLAY}`;
            ctx.fillText(String(match.score.home), (col.x - 20) * S, y);
            ctx.fillText(String(match.score.away), (col.x + 20) * S, y);
        } else {
            ctx.font = `900 ${24 * S}px ${FONT}`;
            ctx.fillText("x", col.x * S, y - 1 * S);
        }
        ctx.fillStyle = "#ffffff";
        const font = (size: number) => `700 ${size}px ${FONT}`;
        const home = SHORT_NAMES[match.home] ?? match.home;
        const away = SHORT_NAMES[match.away] ?? match.away;
        ctx.textAlign = "right";
        fitText(ctx, home, font, 22 * S, col.homeWidth * S);
        ctx.fillText(home, (col.home - 42) * S, y);
        ctx.textAlign = "left";
        fitText(ctx, away, font, 22 * S, col.awayWidth * S);
        ctx.fillText(away, (col.away + 46) * S, y);
        clearShadow(ctx);
        ctx.textBaseline = "alphabetic";
    }
    // `encode` comprime fora do event loop; a versão síncrona bloqueava o processo durante toda a compressão.
    return canvas.encode("jpeg", ROUND_POSTER_QUALITY);
}

function drawCrest(ctx: SKRSContext2D, white: Canvas | null, cx: number, cy: number): void {
    if (!white) return;
    shadow(ctx, 4, 2);
    ctx.drawImage(white, cx - white.width / 2, cy - white.height / 2);
    clearShadow(ctx);
}

/** Pôster da pré-temporada em PNG. Usa o mesmo cache e a mesma fila do pôster da rodada. */
export function preseasonPoster(
    round: number,
    matches: RoundPosterMatch[],
    results: boolean,
    page: number,
    totalPages: number,
): Promise<Buffer> {
    return cachedPoster(["preseason", round, matches.map(matchKey), results, page, totalPages], () =>
        renderPreseasonPoster(round, matches, results, page, totalPages),
    );
}

async function renderPreseasonPoster(
    round: number,
    matches: RoundPosterMatch[],
    results: boolean,
    page: number,
    totalPages: number,
): Promise<Buffer> {
    ensurePosterFonts();
    const width = 1672;
    const height = 941;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    const gold = "#e5a629";
    const background = ctx.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, "#101010");
    background.addColorStop(0.5, "#080808");
    background.addColorStop(1, "#16130e");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 8; i++) {
        ctx.globalAlpha = 0.25 + i * 0.08;
        ctx.beginPath();
        ctx.moveTo(1000 + i * 30, 66 + i * 18);
        ctx.quadraticCurveTo(1400, 36 + i * 25, width, -90 + i * 28);
        ctx.moveTo(0, height + 44 - i * 20);
        ctx.quadraticCurveTo(110, height - 58 - i * 8, 480 - i * 24, height - 70 - i * 7);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 54;
    for (const x of [-180, width + 180]) {
        ctx.beginPath();
        ctx.arc(x, height / 2, 290, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 290, height / 2);
        ctx.lineTo(x + 290, height / 2);
        ctx.stroke();
    }
    ctx.fillStyle = "#fffdf5";
    ctx.textAlign = "center";
    ctx.font = `900 42px ${FONT}`;
    ctx.fillText("DREEMY", width / 2, 79);
    const title = results ? "RESULTADOS" : "CALENDÁRIO DE JOGOS";
    fitText(ctx, title, (size) => `900 ${size}px ${FONT}`, results ? 136 : 104, 1320);
    ctx.fillText(title, width / 2, 210);
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText("P R É - T E M P O R A D A", width / 2, 260);

    const left = 177;
    const top = 291;
    const gridWidth = width - left * 2;
    const gridHeight = 522;
    const columns = Math.min(2, Math.max(1, matches.length));
    const rows = Math.max(1, Math.ceil(matches.length / columns));
    const cellWidth = gridWidth / columns;
    const cellHeight = gridHeight / rows;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(left, top, gridWidth, gridHeight, 25);
    if (columns === 2) {
        ctx.moveTo(width / 2, top);
        ctx.lineTo(width / 2, top + (matches.length === 3 ? cellHeight : gridHeight));
    }
    if (rows === 2) {
        ctx.moveTo(left, top + cellHeight);
        ctx.lineTo(width - left, top + cellHeight);
    }
    ctx.stroke();

    const crestSize = rows === 1 ? 220 : 178;
    const crests = await preparedCrests(matches, crestSize);
    matches.forEach((match, i) => {
        const lastUnpaired = matches.length === 3 && i === 2;
        const cx = lastUnpaired ? width / 2 : left + ((i % columns) + 0.5) * cellWidth;
        const cy = top + Math.floor(i / columns) * cellHeight + cellHeight / 2;
        const crestY = cy - 15;
        const spread = rows === 1 && columns === 1 ? 235 : 178;
        const nameY = crestY + crestSize / 2 + 31;
        drawCrest(ctx, crests[i][0], cx - spread, crestY);
        drawCrest(ctx, crests[i][1], cx + spread, crestY);
        ctx.fillStyle = "#fffdf5";
        ctx.textBaseline = "middle";
        const score = results && match.score ? `${match.score.home} × ${match.score.away}` : "X";
        fitText(ctx, score, (size) => `900 ${size}px ${FONT}`, 70, 166);
        ctx.fillText(score, cx, crestY);
        for (const [name, x] of [
            [match.home, cx - spread],
            [match.away, cx + spread],
        ] as const) {
            const label = name.toLocaleUpperCase("pt-BR");
            fitText(ctx, label, (size) => `900 ${size}px ${FONT}`, 30, 290);
            ctx.fillText(label, x, nameY);
        }
    });
    if (!matches.length) {
        ctx.font = `700 34px ${FONT}`;
        ctx.fillText(results ? "Nenhum resultado nesta rodada" : "Nenhum jogo pendente nesta rodada", width / 2, top + gridHeight / 2);
    }
    ctx.font = `700 24px ${FONT}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(`${round}ª RODADA${totalPages > 1 ? `  ·  ${page + 1}/${totalPages}` : ""}`, width / 2, 885);
    return canvas.encode("png");
}
