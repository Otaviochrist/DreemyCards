import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ensureFonts, FONT, fitText, loadRemoteImage } from "./canvas";
import type { MatchState, StreetSide } from "../rp/types";
import { possession } from "../rp/matchOverview";

export function overviewNames(state: MatchState) {
    return {
        home: state.competition?.homeName ?? state.overviewContext?.homeName ?? "Casa",
        away: state.competition?.awayName ?? state.overviewContext?.awayName ?? "Fora",
    };
}
export function crestColor(image: Image | null, fallback: string): string {
    if (!image) return fallback;
    const c = createCanvas(40, 40),
        ctx = c.getContext("2d");
    ctx.drawImage(image, 0, 0, 40, 40);
    const pixels = ctx.getImageData(0, 0, 40, 40).data;
    const bins = new Map<string, { score: number; rgb: number[] }>();
    for (let i = 0; i < pixels.length; i += 4) {
        const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]],
            hi = Math.max(...rgb),
            lo = Math.min(...rgb);
        if (pixels[i + 3] < 160 || hi < 45 || lo > 225) continue;
        const key = rgb.map((v) => Math.floor(v / 32)).join(":");
        const entry = bins.get(key) ?? { score: 0, rgb };
        entry.score += 0.3 + (hi - lo) / 255;
        bins.set(key, entry);
    }
    const selected = [...bins.values()].sort((a, b) => b.score - a.score)[0];
    if (!selected) return "#cbd5e1"; // Monochrome crests remain neutral on the dark chart.
    const rgb = selected.rgb;
    if (Math.max(...rgb) < 135) {
        const factor = 145 / Math.max(1, ...rgb);
        return (
            "#" +
            rgb
                .map((v) =>
                    Math.min(255, Math.round(v * factor))
                        .toString(16)
                        .padStart(2, "0"),
                )
                .join("")
        );
    }
    return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}
export function distinguishColors(home: string, away: string): { home: string; away: string } {
    const rgb = (v: string) => [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
    const a = rgb(home),
        b = rgb(away);
    if (Math.hypot(...a.map((v, i) => v - b[i])) < 100) {
        // Same crest hue, different lightness; never assign an unrelated team color.
        const brighten = a.reduce((sum, v) => sum + v, 0) / 3 < 170;
        away =
            "#" +
            b
                .map((v) =>
                    Math.round(brighten ? v + (255 - v) * 0.7 : v * 0.42)
                        .toString(16)
                        .padStart(2, "0"),
                )
                .join("");
    }
    return { home, away };
}
async function crest(state: MatchState, side: StreetSide): Promise<Image | null> {
    const remote = state.competition?.crestUrls?.[side];
    if (remote) {
        const image = await loadRemoteImage(remote);
        if (image) return image;
    }
    const dir = path.join(process.cwd(), "assets", "competition-crests"),
        file = path.join(dir, "index.json");
    const aliases: Record<string, string> = {
        "Atlético Mineiro": "Atlético-MG",
        "Athletico Paranaense": "Athletico-PR",
        "Red Bull Bragantino": "RB Bragantino",
    };
    const name = overviewNames(state)[side];
    try {
        const index: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
        const filename = index[name] ?? index[aliases[name]];
        return filename ? await loadImage(path.join(dir, filename)) : null;
    } catch {
        return null;
    }
}
export async function matchMomentum(state: MatchState, preview = false): Promise<Buffer> {
    ensureFonts();
    const width = 1200,
        height = 760,
        c = createCanvas(width, height),
        ctx = c.getContext("2d");
    const names = overviewNames(state),
        images = { home: await crest(state, "home"), away: await crest(state, "away") };
    const colors = distinguishColors(crestColor(images.home, "#38bdf8"), crestColor(images.away, "#fb923c"));
    ctx.fillStyle = "#0a1015";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#151e25";
    ctx.beginPath();
    ctx.roundRect(20, 20, 1160, 720, 28);
    ctx.fill();
    const text = (value: string, x: number, y: number, size: number, color = "#edf3f7", bold = false) => {
        ctx.font = `${bold ? "900" : "400"} ${size}px ${FONT}`;
        ctx.fillStyle = color;
        ctx.fillText(value, x, y);
    };
    const logo = path.join(process.cwd(), "assets", "dreemy-logo.png");
    if (existsSync(logo)) {
        const img = await loadImage(logo).catch(() => null);
        if (img) ctx.drawImage(img, 48, 42, 74, 74);
    }
    text("DREEMY CHAMPIONS", 140, 69, 23, "#e8c56c", true);
    text(preview ? "PRÉVIA · DADOS ILUSTRATIVOS" : "OVERVIEW DA PARTIDA", 140, 101, 17, "#a9b9c5");
    const badge = (side: StreetSide, x: number, y: number, size: number) => {
        const image = images[side];
        if (image) {
            const scale = Math.min(size / image.width, size / image.height);
            ctx.drawImage(
                image,
                x + (size - image.width * scale) / 2,
                y + (size - image.height * scale) / 2,
                image.width * scale,
                image.height * scale,
            );
        } else {
            ctx.fillStyle = colors[side];
            ctx.beginPath();
            ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
            ctx.fill();
            text(side === "home" ? "C" : "F", x + size * 0.3, y + size * 0.7, size * 0.55, "#09131c", true);
        }
    };
    badge("home", 60, 142, 60);
    badge("away", 1075, 142, 60);
    ctx.font = `900 30px ${FONT}`;
    text(fitText(ctx, names.home, 340), 140, 181, 30, colors.home, true);
    ctx.textAlign = "right";
    text(fitText(ctx, names.away, 340), 1055, 181, 30, colors.away, true);
    ctx.textAlign = "left";
    ctx.textAlign = "center";
    text(`${state.humanGoals} × ${state.npcGoals}`, 600, 184, 45, "#ffffff", true);
    ctx.textAlign = "left";
    text("MOMENTUM DE ATAQUE", 112, 228, 21, "#d7e1e8", true);
    const x = 112,
        y = 285,
        w = 1010,
        h = 270,
        center = y + h / 2;
    ctx.fillStyle = colors.home + "20";
    ctx.fillRect(x, y, w, h / 2);
    ctx.fillStyle = colors.away + "20";
    ctx.fillRect(x, center, w, h / 2);
    ctx.strokeStyle = "#53606a";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, center);
    ctx.lineTo(x + w, center);
    ctx.stroke();
    badge("home", 48, 320, 40);
    badge("away", 48, 477, 40);
    const points = state.overview?.momentum ?? [],
        count = Math.max(1, points.length),
        groups = Math.min(280, count);
    const px = (index: number) => x + ((index + 0.5) / count) * w;
    for (let i = 0; i < groups; i++) {
        const from = Math.floor((i * points.length) / groups),
            to = Math.max(from + 1, Math.floor(((i + 1) * points.length) / groups));
        const slice = points.slice(from, to),
            value = slice.reduce((sum, p) => sum + p.value, 0) / Math.max(1, slice.length);
        ctx.fillStyle = value >= 0 ? colors.home : colors.away;
        const barH = (Math.abs(value) / 100) * (h / 2 - 14);
        ctx.fillRect(x + (i / groups) * w, value >= 0 ? center - barH : center, Math.max(1, w / groups - 2), barH);
    }
    for (let i = 0; i < points.length; i++) {
        if (i === 0 || points[i].half !== points[i - 1].half) {
            const xx = x + (i / count) * w;
            ctx.strokeStyle = "#75838e";
            ctx.setLineDash([4, 5]);
            ctx.beginPath();
            ctx.moveTo(xx, y - 8);
            ctx.lineTo(xx, y + h + 8);
            ctx.stroke();
            ctx.setLineDash([]);
            const period = points[i].half <= 2 ? `${points[i].half}º TEMPO` : `${points[i].half - 2}º PRORR.`;
            text(period, xx + 8, y - 17, 13, "#b6c4cf", true);
        }
    }
    const occupied = new Map<string, number>();
    for (const event of state.overview?.events ?? []) {
        if (!["goal", "yellow", "red", "injury"].includes(event.kind)) continue;
        const xx = px(Math.min(count - 1, Math.max(0, event.seq - 1))),
            above = event.side === "home";
        const bucket = `${above}:${Math.round(xx / 18)}`,
            lane = occupied.get(bucket) ?? 0;
        occupied.set(bucket, lane + 1);
        const yy = above ? y - 43 + Math.min(lane, 1) * 14 : y + h + 22 + Math.min(lane, 1) * 14;
        ctx.fillStyle =
            event.kind === "yellow"
                ? "#fde047"
                : event.kind === "red"
                  ? "#f87171"
                  : event.kind === "injury"
                    ? "#ffffff"
                    : colors[event.side];
        if (event.kind === "goal") {
            ctx.beginPath();
            ctx.arc(xx, yy, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#f8fafc";
            ctx.stroke();
        } else if (event.kind === "injury") {
            ctx.fillRect(xx - 5, yy - 2, 10, 4);
            ctx.fillRect(xx - 2, yy - 5, 4, 10);
        } else ctx.fillRect(xx - 4, yy - 6, 8, 12);
    }
    if (points.length) {
        text("INÍCIO", x, 620, 14, "#9fb0be");
        ctx.textAlign = "center";
        text(`SEQUÊNCIA DOS LANCES · ${points.length} AÇÕES`, x + w / 2, 620, 15, "#9fb0be");
        ctx.textAlign = "right";
        text("FIM", x + w, 620, 14, "#9fb0be");
        ctx.textAlign = "left";
    } else text("Sem ações registradas", x, 620, 16, "#9fb0be");
    const pos = state.overview ? possession(state.overview) : null;
    text("POSSE POR AÇÕES", 112, 655, 17, "#b7c5d0", true);
    if (pos) {
        ctx.fillStyle = colors.home;
        ctx.fillRect(340, 637, (560 * pos.home) / 100, 22);
        ctx.fillStyle = colors.away;
        ctx.fillRect(340 + (560 * pos.home) / 100, 637, (560 * pos.away) / 100, 22);
        text(`${pos.home}%`, 280, 655, 18, colors.home, true);
        text(`${pos.away}%`, 920, 655, 18, colors.away, true);
    } else text("—", 350, 655, 20);
    ctx.fillStyle = "#edf3f7";
    ctx.beginPath();
    ctx.arc(118, 701, 5, 0, Math.PI * 2);
    ctx.fill();
    text("Gol", 130, 706, 14, "#94a6b5");
    ctx.fillStyle = "#fde047";
    ctx.fillRect(174, 695, 6, 11);
    ctx.fillStyle = "#f87171";
    ctx.fillRect(182, 695, 6, 11);
    text("Cartão", 196, 706, 14, "#94a6b5");
    ctx.fillStyle = "#edf3f7";
    ctx.fillRect(263, 699, 10, 4);
    ctx.fillRect(266, 696, 4, 10);
    text("Lesão pós-jogo", 282, 706, 14, "#94a6b5");
    text("Pressão estimada por ações, setor e avanço; não é posse.", 450, 706, 14, "#94a6b5");
    return c.toBuffer("image/png");
}
