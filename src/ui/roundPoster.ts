import { createCanvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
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

function crestIndex(): Record<string, string> {
    const file = path.join(CREST_DIR, "index.json");
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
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
function whiteCrest(crest: Image, size: number) {
    const ratio = Math.min(size / crest.width, size / crest.height);
    const w = Math.max(1, Math.round(crest.width * ratio));
    const h = Math.max(1, Math.round(crest.height * ratio));
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(crest, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const p = data.data;
    const lums: number[] = [];
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 128) lums.push((0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]) / 255);
    let cutoff = 0.82;
    let soft = 0.25;
    let inkLight = false;
    // Mostly dark crests would collapse into a solid silhouette; split them at their own mean instead.
    if (lums.length && lums.filter((l) => l < 0.6).length / lums.length > 0.7) {
        cutoff = lums.reduce((sum, l) => sum + l, 0) / lums.length;
        soft = 0.015;
        const darkShare = lums.filter((l) => l < cutoff).length / lums.length;
        inkLight = Math.abs(1 - darkShare - 0.5) < Math.abs(darkShare - 0.5);
    }
    for (let i = 0; i < p.length; i += 4) {
        const lum = (0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2]) / 255;
        const distance = inkLight ? lum - cutoff : cutoff - lum;
        const ink = distance < 0 ? 0 : Math.min(1, distance / soft);
        p[i] = p[i + 1] = p[i + 2] = 255;
        p[i + 3] = Math.round(p[i + 3] * ink);
    }
    ctx.putImageData(data, 0, 0);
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

export async function roundPoster(round: number, matches: RoundPosterMatch[]): Promise<Buffer> {
    ensurePosterFonts();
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

    const index = crestIndex();
    const crests = await Promise.all(
        matches.map(async (m) => [await crestOf(m.home, m.homeCrest, index), await crestOf(m.away, m.awayCrest, index)] as const),
    );
    const rows = Math.max(1, Math.ceil(matches.length / 2));
    const step = rows > 1 ? Math.min(63, 252 / (rows - 1)) : 0;
    const crestSize = Math.min(52, step ? step - 8 : 52);
    const spread = matches.some((m) => m.score) ? 66 : 51;
    const columns = [
        { home: 276 - spread, x: 276, away: 276 + spread, homeWidth: 170 - (spread - 51), awayWidth: 150 - (spread - 51) },
        { home: 773 - spread, x: 773, away: 773 + spread, homeWidth: 190 - (spread - 51), awayWidth: 140 - (spread - 51) },
    ];
    matches.forEach((match, i) => {
        const col = columns[i % 2];
        const y = (242 + Math.floor(i / 2) * step) * S;
        drawCrest(ctx, crests[i][0], col.home * S, y, crestSize * S);
        drawCrest(ctx, crests[i][1], col.away * S, y, crestSize * S);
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
    });
    return canvas.toBuffer("image/png");
}

function drawCrest(ctx: SKRSContext2D, crest: Image | null, cx: number, cy: number, size: number): void {
    if (!crest) return;
    const white = whiteCrest(crest, size);
    shadow(ctx, 4, 2);
    ctx.drawImage(white, cx - white.width / 2, cy - white.height / 2);
    clearShadow(ctx);
}
