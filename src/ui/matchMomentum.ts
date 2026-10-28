import { createCanvas, loadImage, type Image } from "@napi-rs/canvas";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ensureFonts, FONT, fitText, loadRemoteImage } from "./canvas";
import type { MatchState, StreetSide } from "../rp/types";
import { createHash } from "node:crypto";
import { characterLabel } from "../rp/narration";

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
const EVENTS_PER_IMAGE = 8;
const renderCache = new Map<string, Buffer>();
let cacheBytes = 0;
let renderTail: Promise<unknown> = Promise.resolve();
/** All entry points share a single render slot, including simultaneous button clicks. */
export function matchMomentum(state: MatchState, preview = false): Promise<Buffer> {
    return matchSummaryPage(state, 0, preview);
}
export function summaryPages(state: MatchState): number {
    return Math.max(1, Math.ceil((state.overview?.events.length ?? 0) / EVENTS_PER_IMAGE));
}
export function matchSummaryPage(state: MatchState, page = 0, preview = false): Promise<Buffer> {
    page = Math.max(0, Math.min(Math.trunc(page) || 0, summaryPages(state) - 1));
    const key = createHash("sha256")
        .update(
            JSON.stringify({
                version: 2,
                preview,
                page,
                score: [state.humanGoals, state.npcGoals],
                names: overviewNames(state),
                crests: state.competition?.crestUrls,
                overview: { ...state.overview, publication: undefined, publicationClaim: undefined, messageId: undefined },
            }),
        )
        .digest("hex");
    const task = renderTail.then(async () => {
        const cached = renderCache.get(key);
        if (cached) return cached;
        const buffer = await renderSummary(state, page, preview);
        renderCache.set(key, buffer);
        cacheBytes += buffer.length;
        for (const [oldKey, old] of renderCache) {
            if (cacheBytes <= 16 * 1024 * 1024 && renderCache.size <= 16) break;
            renderCache.delete(oldKey);
            cacheBytes -= old.length;
        }
        return buffer;
    });
    renderTail = task.then(
        () => undefined,
        () => undefined,
    );
    return task;
}
async function renderSummary(state: MatchState, page: number, preview: boolean): Promise<Buffer> {
    ensureFonts();
    const events = state.overview?.events ?? [];
    const visible = events.slice(page * EVENTS_PER_IMAGE, (page + 1) * EVENTS_PER_IMAGE);
    const middleHeight = Math.max(476, visible.length * 66 + 64);
    const width = 1600,
        graphTop = 240 + middleHeight + 46,
        height = graphTop + 400;
    const canvas = createCanvas(width, height),
        ctx = canvas.getContext("2d");
    const names = overviewNames(state);
    const images = { home: await crest(state, "home"), away: await crest(state, "away") };
    const colors = distinguishColors(
        TEAM_COLORS[names.home] ?? crestColor(images.home, "#38bdf8"),
        TEAM_COLORS[names.away] ?? crestColor(images.away, "#fb923c"),
    );
    ctx.fillStyle = "#0b141d";
    ctx.fillRect(0, 0, width, height);
    const text = (value: string, x: number, y: number, size = 22, color = "#f1f5f9", bold = false, maxWidth?: number) => {
        ctx.font = `${bold ? 900 : 400} ${size}px ${FONT}`;
        ctx.fillStyle = color;
        ctx.fillText(maxWidth ? fitText(ctx, value, maxWidth) : value, x, y);
    };
    const line = (x: number, y: number, w: number) => {
        ctx.strokeStyle = "#334553";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w, y);
        ctx.stroke();
    };
    const box = (x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = "#111f2a";
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 10);
        ctx.fill();
    };
    const badge = (side: StreetSide, x: number, y: number, size: number) => {
        const img = images[side];
        if (img) {
            const scale = Math.min(size / img.width, size / img.height);
            ctx.drawImage(
                img,
                x + (size - img.width * scale) / 2,
                y + (size - img.height * scale) / 2,
                img.width * scale,
                img.height * scale,
            );
        } else {
            ctx.fillStyle = colors[side];
            ctx.beginPath();
            ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
            ctx.fill();
            text(side === "home" ? "C" : "F", x + size * 0.3, y + size * 0.7, size * 0.55, "#0b141d", true);
        }
    };
    const logo = path.join(process.cwd(), "assets", "dreemy-logo.png");
    if (existsSync(logo)) {
        const img = await cachedLocalImage(logo);
        if (img) ctx.drawImage(img, 32, 20, 50, 50);
    }
    text("DREEMY CHAMPIONS", 100, 53, 25, "#f2d36a", true);
    text("RESUMO DA PARTIDA", 970, 53, 28, "#e2e8f0", true);
    line(32, 86, 1536);
    badge("home", 38, 108, 104);
    badge("away", 1458, 108, 104);
    text(names.home, 164, 168, 34, colors.home, true, 400);
    ctx.textAlign = "right";
    text(names.away, 1432, 168, 34, colors.away, true, 400);
    ctx.textAlign = "center";
    text(`${state.humanGoals} × ${state.npcGoals}`, 800, 175, 68, "#fff", true);
    const shootout = state.competition?.shootout;
    const sub = shootout
        ? `PÊNALTIS ${shootout.kicks.filter((k) => k.side === "home" && k.scored).length} × ${shootout.kicks.filter((k) => k.side === "away" && k.scored).length}`
        : state.competition
          ? "COMPETIÇÃO · ENCERRADO"
          : "AMISTOSO · ENCERRADO";
    text(sub, 800, 213, 18, "#cbd5e1");
    ctx.textAlign = "left";
    box(32, 240, 812, middleHeight);
    box(864, 240, 704, middleHeight);
    text("ESTATÍSTICAS", 54, 280, 27, "#fff", true);
    const teams = state.overview?.teams;
    const accuracy = (good: number, total: number) => `${good}/${total} · ${total ? Math.round((good / total) * 100) : 0}%`;
    if (teams) {
        const a = teams.home,
            b = teams.away;
        const rows = [
            ["Finalizações", a.shots, b.shots],
            ["No alvo", a.onTarget, b.onTarget],
            ["Defesas GK", a.saves, b.saves],
            ["Passes certos", accuracy(a.completedPasses, a.passes), accuracy(b.completedPasses, b.passes)],
            ["Dribles certos", accuracy(a.wonDribbles, a.dribbles), accuracy(b.wonDribbles, b.dribbles)],
            ["Recuperações", a.recoveries, b.recoveries],
            ["Faltas", a.fouls, b.fouls],
            ["Escanteios", a.corners, b.corners],
            ["Amarelos", a.yellows, b.yellows],
            ["Vermelhos", a.reds, b.reds],
        ];
        rows.forEach(([label, a, b], i) => {
            const y = 323 + i * 37;
            line(54, y + 12, 768);
            text(String(a), 58, y, 23, colors.home, true);
            ctx.textAlign = "center";
            text(String(label), 438, y, 21);
            ctx.textAlign = "right";
            text(String(b), 818, y, 23, colors.away, true);
            ctx.textAlign = "left";
        });
    }
    text(`EVENTOS DA PARTIDA · ${page + 1}/${summaryPages(state)}`, 886, 280, 24, "#fff", true);
    const label = (id: string) => state.overview?.labels?.[id] ?? (/^npc:/.test(id) ? characterLabel(id) : `Jogador ${id.slice(-6)}`);
    visible.forEach((event, i) => {
        const y = 300 + i * 66;
        ctx.fillStyle = colors[event.side];
        ctx.fillRect(884, y + 6, 5, 53);
        const when =
            event.kind === "injury"
                ? "Pós-jogo"
                : event.kind.startsWith("penalty")
                  ? `Disputa · cobrança ${event.turn}`
                  : `${event.half <= 2 ? `${event.half}º T` : `${event.half - 2}º PR`} · turno ${event.turn}`;
        text(when, 902, y + 18, 16, "#d5dfe8");
        const kind = {
            goal: "GOL",
            yellow: event.secondYellow ? "2º AMARELO" : "AMARELO",
            red: "EXPULSÃO",
            injury: "LESÃO",
            foul: "FALTA",
            penaltyGoal: "PÊNALTI CONVERTIDO",
            penaltyMiss: "PÊNALTI PERDIDO",
        }[event.kind];
        text(`${kind} · ${label(event.actorId)}`, 902, y + 41, 20, "#fff", true, 640);
        if (event.kind === "goal")
            text(event.assistId ? `Assistência: ${label(event.assistId)}` : "Sem assistência", 902, y + 61, 16, "#d5dfe8", false, 640);
        if (event.kind === "injury") text(`Afastamento: ${event.injuryGames} jogo(s)`, 902, y + 61, 16, "#d5dfe8");
    });
    if (!visible.length) text("Nenhum evento registrado.", 902, 336, 22, "#d5dfe8");
    line(32, graphTop - 24, 1536);
    text("FLUXO DE ATAQUE", 40, graphTop + 10, 29, "#fff", true);
    text("PRESSÃO OFENSIVA RELATIVA", 40, graphTop + 40, 18, "#cbd5e1");
    text(`CASA · ${names.home}`, 990, graphTop + 10, 19, colors.home, true, 250);
    text(`FORA · ${names.away}`, 1280, graphTop + 10, 19, colors.away, true, 275);
    const points = state.overview?.momentum ?? [];
    const gx = 82,
        gw = 1450,
        gy = graphTop + 95,
        gh = 190,
        center = gy + gh / 2,
        count = Math.max(1, points.length);
    ctx.fillStyle = colors.home + "12";
    ctx.fillRect(gx, gy, gw, gh / 2);
    ctx.fillStyle = colors.away + "12";
    ctx.fillRect(gx, center, gw, gh / 2);
    line(gx, center, gw);
    text("0", 48, center + 7, 18);
    text("+", 48, gy + 20, 18);
    text("−", 48, gy + gh - 3, 18);
    const groups = Math.min(280, points.length);
    for (let i = 0; i < groups; i++) {
        const start = Math.floor((i * points.length) / groups),
            end = Math.max(start + 1, Math.floor(((i + 1) * points.length) / groups));
        const slice = points.slice(start, end);
        const value = slice.reduce((sum, p) => sum + p.value, 0) / slice.length;
        const bar = (Math.min(100, Math.abs(value)) / 100) * (gh / 2 - 8);
        ctx.fillStyle = value >= 0 ? colors.home : colors.away;
        ctx.fillRect(gx + (i / groups) * gw, value >= 0 ? center - bar : center, Math.max(1, gw / groups - 2), bar);
        if (value < 0 && bar > 4) {
            ctx.fillStyle = "#ffffff55";
            ctx.fillRect(gx + (i / groups) * gw, center + bar - 2, Math.max(1, gw / groups - 2), 2);
        }
    }
    for (let i = 0; i < points.length; i++)
        if (i === 0 || points[i].half !== points[i - 1].half) {
            const x = gx + (i / count) * gw;
            ctx.setLineDash([4, 5]);
            ctx.strokeStyle = "#718096";
            ctx.beginPath();
            ctx.moveTo(x, gy - 8);
            ctx.lineTo(x, gy + gh + 8);
            ctx.stroke();
            ctx.setLineDash([]);
            text(points[i].half <= 2 ? `${points[i].half}º TEMPO` : `${points[i].half - 2}º PRORR.`, x + 6, gy - 22, 15, "#d5dfe8");
        }
    // Markers follow event chronology, never the pressure peaks. Close events stack into lanes.
    const lanes = new Map<string, number>();
    for (const event of events.filter((e) => e.kind === "goal")) {
        const x = gx + ((Math.max(0, Math.min(count - 1, event.seq - 1)) + 0.5) / count) * gw;
        const home = event.side === "home",
            bucket = `${home}:${Math.floor(x / 130)}`,
            lane = lanes.get(bucket) ?? 0;
        lanes.set(bucket, lane + 1);
        const y = home ? gy - 8 - (lane % 2) * 24 : gy + gh + 12 + (lane % 2) * 24;
        ctx.strokeStyle = colors[event.side];
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(x, center);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = colors[event.side];
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
        text(
            `${event.half <= 2 ? event.half : event.half - 2}º ${event.half <= 2 ? "T" : "PR"} · ${event.turn}`,
            Math.min(x + 12, 1435),
            y + 5,
            14,
            "#fff",
        );
    }
    text("INÍCIO", gx, graphTop + 338, 16, "#d5dfe8");
    ctx.textAlign = "right";
    text("FIM", gx + gw, graphTop + 338, 16, "#d5dfe8");
    ctx.textAlign = "left";
    text("Barras maiores indicam maior pressão; não representam posse de bola.", 40, graphTop + 375, 18, "#cbd5e1");
    ctx.textAlign = "right";
    text(
        preview ? "PRÉVIA · DADOS FICTÍCIOS" : state.overview?.partial ? "REGISTRO PARCIAL" : "DREEMY CHAMPIONS",
        1555,
        graphTop + 375,
        15,
        "#cbd5e1",
    );
    ctx.textAlign = "left";
    return canvas.toBuffer("image/png");
}
