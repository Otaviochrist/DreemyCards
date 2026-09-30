import { GlobalFonts, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import path from "node:path";
import type { Player } from "../types/player";
import { RARITY_COLORS } from "./theme";

export const FONT = "DreemySans";

let fontsReady = false;
export function ensureFonts(): void {
    if (fontsReady) return;
    const dir = path.join(process.cwd(), "assets", "fonts");
    GlobalFonts.registerFromPath(path.join(dir, "NotoSans-Regular.ttf"), FONT);
    GlobalFonts.registerFromPath(path.join(dir, "NotoSans-Bold.ttf"), FONT);
    GlobalFonts.registerFromPath(path.join(dir, "NotoSans-Black.ttf"), FONT);
    fontsReady = true;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CACHE_MAX_BYTES = 20 * 1024 * 1024;
const FAILURE_TTL_MS = 5 * 60_000;

/** Guarda os bytes comprimidos (não a imagem decodificada) para caber nos 128 MB do host. */
const bufferCache = new Map<string, Buffer>();
const failures = new Map<string, number>();
let cachedBytes = 0;

function remember(url: string, buffer: Buffer): void {
    bufferCache.set(url, buffer);
    cachedBytes += buffer.length;
    for (const [key, value] of bufferCache) {
        if (cachedBytes <= CACHE_MAX_BYTES) break;
        bufferCache.delete(key);
        cachedBytes -= value.length;
    }
}

async function fetchImageBuffer(url: string): Promise<Buffer | null> {
    const cached = bufferCache.get(url);
    if (cached) {
        bufferCache.delete(url);
        bufferCache.set(url, cached);
        return cached;
    }
    const failedAt = failures.get(url);
    if (failedAt && Date.now() - failedAt < FAILURE_TTL_MS) return null;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
        const response = await fetch(parsed, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        if (Number(response.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) throw new Error("imagem grande demais");
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > MAX_IMAGE_BYTES) throw new Error("imagem grande demais");
        remember(url, buffer);
        return buffer;
    } catch (error) {
        failures.set(url, Date.now());
        console.warn(`[canvas] não foi possível carregar ${url}:`, error instanceof Error ? error.message : error);
        return null;
    }
}

export async function loadRemoteImage(url: string | undefined): Promise<Image | null> {
    if (!url) return null;
    const buffer = await fetchImageBuffer(url);
    if (!buffer) return null;
    try {
        return await loadImage(buffer);
    } catch {
        failures.set(url, Date.now());
        return null;
    }
}

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

export function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

export function fitText(ctx: SKRSContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let result = text;
    while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) result = result.slice(0, -1);
    return `${result}…`;
}

/** Desenha a imagem inteira dentro da caixa, centralizada, sem cortar. */
function drawContain(ctx: SKRSContext2D, image: Image, x: number, y: number, w: number, h: number): void {
    const scale = Math.min(w / image.width, h / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

export function drawPitch(ctx: SKRSContext2D, x: number, y: number, w: number, h: number): void {
    const stripes = 10;
    for (let index = 0; index < stripes; index++) {
        ctx.fillStyle = index % 2 === 0 ? "#2f7d3b" : "#2a7035";
        ctx.fillRect(x, y + (h / stripes) * index, w, h / stripes + 1);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 3;
    const m = 16;
    ctx.strokeRect(x + m, y + m, w - m * 2, h - m * 2);
    ctx.beginPath();
    ctx.moveTo(x + m, y + h / 2);
    ctx.lineTo(x + w - m, y + h / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 62, 0, Math.PI * 2);
    ctx.stroke();
    const boxW = w * 0.5;
    const boxH = h * 0.14;
    ctx.strokeRect(x + (w - boxW) / 2, y + m, boxW, boxH);
    ctx.strokeRect(x + (w - boxW) / 2, y + h - m - boxH, boxW, boxH);
}

export const CARD_W = 104;
export const CARD_H = 146;

/** Carta com moldura na cor da raridade, foto, overall e nome. */
export function drawCard(ctx: SKRSContext2D, player: Player, image: Image | null, cx: number, cy: number): void {
    const x = cx - CARD_W / 2;
    const y = cy - CARD_H / 2;
    const color = hex(RARITY_COLORS[player.raridade] ?? 0x6c5ce7);

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    roundRect(ctx, x, y, CARD_W, CARD_H, 12);
    const gradient = ctx.createLinearGradient(x, y, x, y + CARD_H);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, "#141414");
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    roundRect(ctx, x + 1, y + 1, CARD_W - 2, CARD_H - 2, 11);
    ctx.stroke();

    const photo = { x: x + 8, y: y + 8, w: CARD_W - 16, h: CARD_H - 50 };
    ctx.save();
    roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 8);
    ctx.clip();
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(photo.x, photo.y, photo.w, photo.h);
    if (image) {
        drawContain(ctx, image, photo.x, photo.y, photo.w, photo.h);
    } else {
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath();
        ctx.arc(photo.x + photo.w / 2, photo.y + photo.h * 0.38, photo.h * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(photo.x + photo.w * 0.22, photo.y + photo.h * 0.66, photo.w * 0.56, photo.h * 0.34);
    }
    ctx.restore();

    ctx.fillStyle = "rgba(0,0,0,0.65)";
    roundRect(ctx, x + 6, y + 6, 34, 24, 6);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 16px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(player.overall), x + 23, y + 18.5);

    ctx.font = `700 13px ${FONT}`;
    ctx.fillText(fitText(ctx, player.nome, CARD_W - 12), cx, y + CARD_H - 30);
    ctx.font = `400 11px ${FONT}`;
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillText(`hab. ${player.habilidade}`, cx, y + CARD_H - 13);
}

export function drawEmptySlot(ctx: SKRSContext2D, label: string, cx: number, cy: number): void {
    const x = cx - CARD_W / 2;
    const y = cy - CARD_H / 2;
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    roundRect(ctx, x, y, CARD_W, CARD_H, 12);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText("+", cx, cy - 12);
    ctx.font = `400 11px ${FONT}`;
    ctx.fillText(fitText(ctx, label, CARD_W - 10), cx, cy + 24);
}
