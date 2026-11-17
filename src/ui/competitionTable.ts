import { createCanvas, loadImage } from "@napi-rs/canvas";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { createRenderCache } from "./renderCache";
import { whiteCrest } from "./roundPoster";
import { ensureFonts, FONT, loadRemoteImage } from "./canvas";
import type { Standing } from "../competitions/standings";
import type { Zone } from "../competitions/config";

type CompetitionTableOptions = {
    title: string;
    subtitle: string;
    round: string;
    rows: Standing[];
    zones: Zone[];
    preseason?: boolean;
};

/** Tabelas prontas, por conteúdo (o horário "ATUALIZADO" não entra na chave); 10 min, 24 entradas, 32 MB. */
const tableCache = createRenderCache({ ttlMs: 10 * 60_000, maxEntries: 24, maxBytes: 32 * 1024 * 1024 });

export async function competitionTable(opts: CompetitionTableOptions): Promise<Buffer> {
    return tableCache.get(["table", opts.title, opts.subtitle, opts.round, opts.rows, opts.zones, opts.preseason === true], () =>
        renderCompetitionTable(opts),
    );
}

async function renderCompetitionTable(opts: CompetitionTableOptions): Promise<Buffer> {
    ensureFonts();
    const width = 1200,
        rowH = 54,
        start = 260,
        legendLines = Math.ceil(opts.zones.length / 2),
        height = Math.max(520, start + opts.rows.length * rowH + 110 + legendLines * 30);
    const scale = opts.preseason ? 2 : 1;
    const canvas = createCanvas(width * scale, height * scale),
        ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    const background = ctx.createLinearGradient(0, 0, width, height);
    const gold = "#e5a629";
    const accent = opts.preseason ? gold : "#e1ed18";
    const muted = opts.preseason ? "#d3c6ae" : "#91a59b";
    background.addColorStop(0, opts.preseason ? "#101010" : "#030c09");
    background.addColorStop(0.6, opts.preseason ? "#080808" : "#051c16");
    background.addColorStop(1, opts.preseason ? "#16130e" : "#020b08");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    function text(
        value: string | number,
        x: number,
        y: number,
        size: number,
        color = "#ffffff",
        bold = false,
        align: "left" | "center" | "right" = "left",
    ) {
        ctx.font = `${bold ? "900" : "400"} ${size}px ${FONT}`;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.fillText(String(value), x, y);
    }
    function box(x: number, y: number, w: number, h: number, color: string, r = 7) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fill();
    }
    if (opts.preseason) {
        ctx.strokeStyle = gold;
        ctx.lineWidth = 1;
        for (let i = 0; i < 7; i++) {
            ctx.globalAlpha = 0.3 + i * 0.09;
            ctx.beginPath();
            ctx.moveTo(710 + i * 36, 64 + i * 13);
            ctx.quadraticCurveTo(1050, 45 + i * 18, width, -43 + i * 24);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(56, 250);
        ctx.lineTo(1144, 250);
        ctx.stroke();
    }
    if (opts.preseason) {
        text("DREEMY", width / 2, 45, 28, "#fffdf5", true, "center");
        text(opts.title.toUpperCase(), width / 2, 135, 85, "#fffdf5", true, "center");
        text(opts.subtitle.toUpperCase(), width / 2, 174, 26, "#fffdf5", true, "center");
        text(opts.round.toUpperCase(), 56, 236, 23, gold, true);
    } else {
        ctx.save();
        ctx.translate(54, 110);
        ctx.font = `900 88px ${FONT}`;
        ctx.scale(Math.min(1, 895 / Math.max(1, ctx.measureText(opts.title.toUpperCase()).width)), 1.05);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(opts.title.toUpperCase(), 0, 0);
        ctx.restore();
        text(`${opts.subtitle} / DREEMY CHAMPIONS`.slice(0, 80), 56, 156, 21, muted, true);
        const logoPath = path.join(process.cwd(), "assets", "dreemy-logo.png");
        if (existsSync(logoPath)) {
            const logo = await loadImage(logoPath);
            ctx.save();
            ctx.beginPath();
            ctx.roundRect(1016, 37, 128, 128, 14);
            ctx.clip();
            ctx.drawImage(logo, 1016, 37, 128, 128);
            ctx.restore();
        }
        box(56, 184, 290, 48, accent);
        text(opts.round.toUpperCase().slice(0, 18), 74, 219, 28, "#06180e", true);
        text("CLASSIFICAÇÃO GERAL", 369, 216, 20, "#90a599", true);
    }
    const columns = [850, 943, 1037, 1122];
    ["PTS", "J", "V", "SG"].forEach((v, i) => text(v, columns[i], 245, 23, opts.preseason ? muted : "#afc1b7", false, "center"));
    const dir = path.join(process.cwd(), "assets", "competition-crests"),
        indexFile = path.join(dir, "index.json");
    const index: Record<string, string> = existsSync(indexFile)
        ? (JSON.parse(readFileSync(indexFile, "utf8")) as Record<string, string>)
        : {};
    for (let i = 0; i < opts.rows.length; i++) {
        const row = opts.rows[i],
            y = start + i * rowH,
            zone = opts.zones.find((z) => row.position >= z.from && row.position <= z.to);
        box(56, y, 60, 49, zone?.color ?? (opts.preseason ? "#211b12" : "#071710"), 6);
        box(126, y, 1018, 49, opts.preseason ? (i % 2 === 0 ? "#191713" : "#111111") : i % 2 === 0 ? "#073629" : "#092d24", 6);
        const rgb = zone?.color.slice(1) ?? "071710";
        const brightness =
            0.2126 * parseInt(rgb.slice(0, 2), 16) + 0.7152 * parseInt(rgb.slice(2, 4), 16) + 0.0722 * parseInt(rgb.slice(4, 6), 16);
        text(row.position, 86, y + 36, 34, brightness > 145 ? "#051810" : "#ffffff", true, "center");
        const badge = row.team.crestUrl
            ? await loadRemoteImage(row.team.crestUrl)
            : index[row.team.name]
              ? await loadImage(path.join(dir, index[row.team.name])).catch(() => null)
              : null;
        if (badge && opts.preseason) {
            const white = whiteCrest(badge, 46 * scale, row.team.name);
            const w = white.width / scale;
            const h = white.height / scale;
            ctx.drawImage(white, 161 - w / 2, y + (49 - h) / 2, w, h);
        } else if (badge) {
            const ratio = Math.min(40 / badge.width, 40 / badge.height);
            ctx.drawImage(
                badge,
                141 + (40 - badge.width * ratio) / 2,
                y + 5 + (40 - badge.height * ratio) / 2,
                badge.width * ratio,
                badge.height * ratio,
            );
        } else text(row.team.name.slice(0, 2).toUpperCase(), 162, y + 33, 22, "#a9c9b7", true, "center");
        const name = row.team.name.toUpperCase();
        ctx.font = `27px ${FONT}`;
        const size = Math.min(27, (27 * 610) / Math.max(1, ctx.measureText(name).width));
        text(name, 199, y + 34, size, "#f3f6f2");
        [row.pts, row.played, row.won, row.gd].forEach((value, n) =>
            text(
                value,
                columns[n],
                y + 36,
                n === 0 ? 34 : 31,
                opts.preseason ? (n === 0 ? gold : "#fffdf5") : n === 0 ? "#eff564" : "#d1dfba",
                n === 0,
                "center",
            ),
        );
    }
    const legendY = start + opts.rows.length * rowH + 26;
    opts.zones.forEach((zone, i) => {
        const x = i % 2 === 0 ? 56 : 640,
            y = legendY + Math.floor(i / 2) * 30;
        box(x, y, 28, 10, zone.color, 3);
        text(zone.name.slice(0, 45), x + 39, y + 13, 18, "#d6e2da", true);
    });
    text("DREEMY CHAMPIONS", 56, height - 30, 20, opts.preseason ? gold : "#e6ef1d", true);
    text(
        `ATUALIZADO ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
        1144,
        height - 30,
        17,
        "#8a9f92",
        false,
        "right",
    );
    const buffer = await canvas.encode("png");
    canvas.width = 1;
    canvas.height = 1;
    return buffer;
}
