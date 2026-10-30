import { overviewTeamNames } from "./overviewPresentation";
import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadRemoteImage } from "./canvas";
import type { MatchState, StreetSide } from "../rp/types";

export function overviewNames(state: MatchState) {
    return overviewTeamNames(state);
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
                    Math.round(brighten ? v + (255 - v) * 0.7 : v * 0.7)
                        .toString(16)
                        .padStart(2, "0"),
                )
                .join("");
    }
    return { home, away };
}
const localImages = new Map<string, Image>();
async function cachedLocalImage(file: string): Promise<Image | null> {
    const cached = localImages.get(file);
    if (cached) return cached;
    try {
        const image = await loadImage(file);
        if (image.width * image.height > 2_000_000) return null;
        if (localImages.size >= 24) localImages.delete(localImages.keys().next().value!);
        localImages.set(file, image);
        return image;
    } catch {
        return null;
    }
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
        return filename ? await cachedLocalImage(path.join(dir, filename)) : null;
    } catch {
        return null;
    }
}
const TEAM_COLORS: Record<string, string> = {
    Flamengo: "#ef3340",
    Palmeiras: "#34c884",
    Fluminense: "#a95374",
    Vasco: "#e2e8f0",
    "Vasco da Gama": "#e2e8f0",
    Corinthians: "#e2e8f0",
    Santos: "#e2e8f0",
    "São Paulo": "#ee4652",
    Botafogo: "#e2e8f0",
    Grêmio: "#49b8ed",
    Internacional: "#f04452",
    Cruzeiro: "#649bff",
    Bahia: "#5bafff",
    Fortaleza: "#e75764",
    Ceará: "#e2e8f0",
    "Atlético-MG": "#d7dde5",
    "Atlético Mineiro": "#d7dde5",
    "Athletico-PR": "#eb4252",
    "Athletico Paranaense": "#eb4252",
    "Red Bull Bragantino": "#f0dddd",
    "RB Bragantino": "#f0dddd",
    Sport: "#ec3947",
    Vitória: "#ee4455",
    Mirassol: "#e2cc4a",
    Juventude: "#65bd7e",
    "Red Bull Bragantino ": "#f0dddd",
    Remo: "#779bd9",
    Coritiba: "#53b682",
    Chapecoense: "#5ac77e",
};
export async function overviewTeamAssets(state: MatchState) {
    const names = overviewNames(state);
    const images = { home: await crest(state, "home"), away: await crest(state, "away") };
    const colors = distinguishColors(
        TEAM_COLORS[names.home] ?? crestColor(images.home, "#38bdf8"),
        TEAM_COLORS[names.away] ?? crestColor(images.away, "#fb923c"),
    );
    return { names, images, colors };
}
