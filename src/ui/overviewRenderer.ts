import { createCanvas, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import path from "node:path";
import type { MatchState, StreetSide } from "../rp/types";
import { OVERVIEW_THEME as T, overviewFonts } from "./overviewTheme";
import { overviewPainter, drawOverviewEventIcon, readableTeamColor, type Rect } from "./overviewDrawing";
import { overviewTeamAssets } from "./overviewTeamAssets";
import {
    overviewStatistics,
    overviewActionDistribution,
    overviewEventDetails,
    overviewMatchContext,
    overviewScore,
    type StatisticValue,
} from "./overviewPresentation";
import { drawOverviewChart } from "./overviewChart";

type Assets = Awaited<ReturnType<typeof overviewTeamAssets>>;
export type OverviewView = "summary" | "events" | "stats";
let logo: Promise<Image | null> | undefined;
function brandLogo(): Promise<Image | null> {
    return (logo ??= loadImage(path.join(process.cwd(), "assets", "dreemy-logo.png")).catch(() => null));
}
function number(
    ctx: SKRSContext2D,
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    align: "left" | "center" | "right" = "left",
) {
    const font = overviewFonts().display;
    let actual = size;
    do {
        ctx.font = `700 ${actual}px ${font}`;
        if (ctx.measureText(value).width <= width) break;
        actual--;
    } while (actual > 16);
    ctx.fillStyle = T.primary;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
    ctx.textAlign = "left";
}
function badge(ctx: SKRSContext2D, assets: Assets, side: StreetSide, x: number, y: number, size: number) {
    const image = assets.images[side];
    if (image) {
        const ratio = Math.min(size / image.width, size / image.height);
        ctx.drawImage(
            image,
            x + (size - image.width * ratio) / 2,
            y + (size - image.height * ratio) / 2,
            image.width * ratio,
            image.height * ratio,
        );
    } else {
        ctx.strokeStyle = assets.colors[side];
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + size * 0.18, y + size * 0.08);
        ctx.lineTo(x + size * 0.82, y + size * 0.08);
        ctx.lineTo(x + size * 0.82, y + size * 0.6);
        ctx.quadraticCurveTo(x + size * 0.78, y + size * 0.82, x + size * 0.5, y + size * 0.94);
        ctx.quadraticCurveTo(x + size * 0.22, y + size * 0.82, x + size * 0.18, y + size * 0.6);
        ctx.closePath();
        ctx.stroke();
        overviewPainter(ctx).text(
            side === "home" ? "C" : "F",
            x + size / 2,
            y + size * 0.63,
            size * 0.4,
            T.primary,
            true,
            undefined,
            "center",
        );
    }
}
async function header(ctx: SKRSContext2D, state: MatchState, width: number, title: string, compact: boolean) {
    const p = overviewPainter(ctx),
        image = await brandLogo(),
        context = overviewMatchContext(state);
    if (image) ctx.drawImage(image, 48, 30, 44, 44);
    p.text("DREEMY CHAMPIONS", image ? 108 : 48, 62, compact ? 30 : 34, T.brand, true, compact ? 580 : 850, "left", true);
    if (compact) p.text(context.type, width - 48, 61, 21, T.secondary, false, 240, "right");
    else {
        p.text(context.type.toUpperCase(), width - 48, 48, 23, T.secondary, false, 500, "right");
        p.text(title, width - 48, 82, 25, T.primary, false, 700, "right");
    }
    p.line(48, compact ? 92 : 106, width - 96);
}
function scoreboard(ctx: SKRSContext2D, state: MatchState, assets: Assets, compact: boolean) {
    const p = overviewPainter(ctx),
        score = overviewScore(state),
        context = overviewMatchContext(state);
    const width = compact ? T.detailWidth : T.summaryWidth;
    const rect = compact ? { x: 48, y: 116, width: width - 96, height: 230 } : { x: 48, y: 128, width: width - 96, height: 196 };
    p.panel(rect);
    if (compact) {
        badge(ctx, assets, "home", 154, 136, 74);
        badge(ctx, assets, "away", 732, 136, 74);
        p.wrap(assets.names.home, 190, 239, 238, 28, 29, 3, T.primary, "center", false, 21);
        p.wrap(assets.names.away, 770, 239, 238, 28, 29, 3, T.primary, "center", false, 21);
        p.text("CASA", 190, 320, 20, assets.colors.home, true, undefined, "center");
        p.text("FORA", 770, 320, 20, assets.colors.away, true, undefined, "center");
        number(ctx, `${score.home} – ${score.away}`, 480, 224, 112, 270, "center");
        p.text(context.status, 480, 270, 21, T.secondary, false, 275, "center");
        if (score.penalties) p.text(`Pênaltis ${score.penalties}`, 480, 309, 23, T.brand, true, 260, "center");
    } else {
        badge(ctx, assets, "home", 78, 164, 112);
        badge(ctx, assets, "away", 1410, 164, 112);
        p.wrap(assets.names.home, 220, 216, 365, 37, 43, 2, T.primary, "left", false, 24);
        p.wrap(assets.names.away, 1380, 216, 365, 37, 43, 2, T.primary, "right", false, 24);
        p.text("MANDANTE", 220, 298, 20, assets.colors.home, true);
        p.text("VISITANTE", 1380, 298, 20, assets.colors.away, true, undefined, "right");
        number(ctx, `${score.home} – ${score.away}`, 800, 237, 118, 410, "center");
        p.text(context.status.toUpperCase(), 800, score.penalties ? 277 : 292, 21, T.secondary, false, 390, "center");
        if (score.penalties) p.text(`PÊNALTIS ${score.penalties}`, 800, 307, 21, T.brand, true, 380, "center");
    }
}
function compareBar(ctx: SKRSContext2D, home: StatisticValue, away: StatisticValue, assets: Assets, x: number, y: number, width: number) {
    if (home.value === null || away.value === null || home.value + away.value === 0) return;
    const ratio = home.value >= away.value ? 1 / (1 + away.value / home.value) : home.value / away.value / (1 + home.value / away.value);
    const gap = 4,
        left = Math.max(0, width * ratio - gap / 2),
        right = Math.max(0, width * (1 - ratio) - gap / 2);
    ctx.fillStyle = assets.colors.home;
    ctx.fillRect(x, y, left, 7);
    ctx.fillStyle = assets.colors.away;
    ctx.fillRect(x + width - right, y, right, 7);
}
function statistics(ctx: SKRSContext2D, state: MatchState, assets: Assets, rect: Rect, compact: boolean) {
    const p = overviewPainter(ctx);
    p.panel(rect);
    const padding = compact ? 30 : 28;
    const { x, y, width } = rect;
    const center = x + width / 2,
        left = x + padding,
        right = x + width - padding;
    p.text("ESTATÍSTICAS", left, y + 46, compact ? 36 : 34, T.primary, true, undefined, "left", true);
    p.text("Casa", left, y + 79, 20, assets.colors.home, true);
    p.text("Fora", right, y + 79, 20, assets.colors.away, true, undefined, "right");
    p.line(left, y + 94, width - padding * 2);
    overviewStatistics(state).forEach((row, index) => {
        const baseline = y + (compact ? 146 : 135) + index * (compact ? 74 : 47);
        const value = (item: StatisticValue) => item.primary + (!compact && item.secondary ? ` · ${item.secondary}` : "");
        number(ctx, value(row.home), left, baseline, compact ? 42 : 31, compact ? 190 : 175);
        number(ctx, value(row.away), right, baseline, compact ? 42 : 31, compact ? 190 : 175, "right");
        p.text(row.label, center, baseline, compact ? 29 : 24, T.primary, false, compact ? 370 : 306, "center");
        if (compact && row.home.secondary) p.text(row.home.secondary, left, baseline + 29, 23, T.secondary, false, 170);
        if (compact && row.away.secondary) p.text(row.away.secondary, right, baseline + 29, 23, T.secondary, false, 170, "right");
        compareBar(ctx, row.home, row.away, assets, center - (compact ? 100 : 88), baseline + (compact ? 16 : 12), compact ? 200 : 176);
        if (index < 9) p.line(left, baseline + (compact ? 39 : 27), width - padding * 2);
    });
}
function events(ctx: SKRSContext2D, state: MatchState, assets: Assets, rect: Rect, page: number, compact: boolean) {
    const p = overviewPainter(ctx);
    p.panel(rect);
    const all = Array.isArray(state.overview?.events) ? state.overview.events : [];
    const visible = all.slice(page * T.eventsPerPage, (page + 1) * T.eventsPerPage);
    p.text(
        compact ? "EVENTOS DA PARTIDA" : "EVENTOS",
        rect.x + 28,
        rect.y + 46,
        compact ? 35 : 34,
        T.primary,
        true,
        undefined,
        "left",
        true,
    );
    p.text(
        `${page + 1} / ${Math.max(1, Math.ceil(all.length / T.eventsPerPage))}`,
        rect.x + rect.width - 28,
        rect.y + 44,
        23,
        T.secondary,
        false,
        undefined,
        "right",
    );
    p.line(rect.x + 28, rect.y + 64, rect.width - 56);
    if (!visible.length) {
        p.text("Nenhum evento registrado", rect.x + 40, rect.y + 125, compact ? 31 : 28, T.primary, true, rect.width - 80);
        p.wrap(
            state.overview?.partial ? "O acompanhamento desta partida é parcial." : "Esta partida não possui eventos registrados.",
            rect.x + 40,
            rect.y + 174,
            rect.width - 80,
            compact ? 24 : 23,
            32,
            3,
            T.secondary,
        );
        return;
    }
    const rowHeight = compact ? T.eventRowHeight : visible.length <= 6 ? 80 : 62;
    const iconX = rect.x + 27,
        textX = rect.x + (compact ? 86 : 73),
        textWidth = rect.width - (compact ? 116 : 99);
    const start = rect.y + (compact ? 101 : 92);
    ctx.strokeStyle = T.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(iconX + 15, start - 8);
    ctx.lineTo(iconX + 15, start + (visible.length - 1) * rowHeight + 24);
    ctx.stroke();
    visible.forEach((event, index) => {
        const details = overviewEventDetails(state, event),
            top = start + index * rowHeight;
        ctx.fillStyle = T.surface;
        ctx.fillRect(iconX - 2, top - 6, 35, 35);
        drawOverviewEventIcon(ctx, event.kind, iconX, top - 4, compact ? 33 : 27);
        const side = event.side === "home" ? "Casa" : "Fora";
        const when = compact
            ? `${side} · ${details.when}`
            : `${side} · ${details.when.replace("º tempo", "º T").replace(" da prorrogação", " PR")}`;
        p.text(when, textX, top + (compact ? 2 : -5), compact ? 24 : 16, T.secondary, false, textWidth);
        if (compact) {
            const lines = p.wrap(`${details.title} · ${details.actor}`, textX, top + 42, textWidth, 30, 34, 2, T.primary);
            if (details.detail) p.wrap(details.detail, textX, top + 42 + lines * 34, textWidth, 23, 28, 2, T.secondary);
        } else {
            p.text(`${details.title.toUpperCase()} · ${details.actor}`, textX, top + 18, 22, T.primary, true, textWidth);
            if (details.detail) p.text(details.detail, textX, top + 40, 16, T.secondary, false, textWidth);
        }
    });
}
function footer(ctx: SKRSContext2D, state: MatchState, width: number, height: number, preview: boolean, compact: boolean) {
    const p = overviewPainter(ctx),
        caption = preview
            ? state.overview?.partial
                ? "PRÉVIA ILUSTRATIVA · PARCIAL"
                : "PRÉVIA · DADOS ILUSTRATIVOS"
            : state.overview?.partial
              ? "REGISTRO PARCIAL"
              : "DREEMY CHAMPIONS";
    p.line(48, height - 67, width - 96);
    if (compact)
        p.text(caption, width / 2, height - 29, 22, preview || state.overview?.partial ? T.brand : T.secondary, true, width - 96, "center");
    else {
        p.text("Pressão relativa aos lances registrados; não representa posse por tempo.", 48, height - 30, 22, T.secondary, false, 1130);
        p.text(caption, width - 48, height - 30, 19, preview || state.overview?.partial ? T.brand : T.secondary, true, 370, "right");
    }
}
export function overviewEventsHeight(state: MatchState, page = 0): number {
    const total = Array.isArray(state.overview?.events) ? state.overview.events.length : 0;
    const visible = Math.min(T.eventsPerPage, Math.max(0, total - page * T.eventsPerPage));
    return T.eventsMinHeight + Math.max(0, visible - 3) * T.eventRowHeight;
}
export async function renderOverview(state: MatchState, view: OverviewView, page: number, preview: boolean): Promise<Buffer> {
    const compact = view !== "summary",
        width = compact ? T.detailWidth : T.summaryWidth;
    const height = compact ? (view === "events" ? overviewEventsHeight(state, page) : T.detailHeight) : T.summaryHeight;
    const canvas = createCanvas(width, height),
        ctx = canvas.getContext("2d"),
        p = overviewPainter(ctx);
    try {
        ctx.fillStyle = T.background;
        ctx.fillRect(0, 0, width, height);
        const original = await overviewTeamAssets(state);
        const assets: Assets = {
            ...original,
            colors: { home: readableTeamColor(original.colors.home), away: readableTeamColor(original.colors.away) },
        };
        await header(ctx, state, width, compact ? (view === "stats" ? "Estatísticas" : "Eventos") : "Resumo da partida", compact);
        scoreboard(ctx, state, assets, compact);
        if (view === "summary") {
            statistics(ctx, state, assets, { x: 48, y: 350, width: 728, height: 584 }, false);
            events(ctx, state, assets, { x: 800, y: 350, width: 752, height: 584 }, page, false);
            drawOverviewChart(ctx, state, { x: 48, y: 958, width: 1504, height: 288 }, assets);
        } else if (view === "stats") {
            statistics(ctx, state, assets, { x: 48, y: 382, width: 864, height: 906 }, true);
            const distribution = overviewActionDistribution(state);
            p.text("Distribuição de ações", 480, 1334, 29, T.primary, true, undefined, "center");
            p.text(
                distribution
                    ? `Casa ${distribution.home}%  ·  Fora ${distribution.away}%`
                    : state.overview
                      ? "Sem ações registradas"
                      : "Distribuição indisponível",
                480,
                1372,
                26,
                T.secondary,
                false,
                860,
                "center",
            );
        } else events(ctx, state, assets, { x: 48, y: 382, width: 864, height: height - 460 }, page, true);
        footer(ctx, state, width, height, preview, compact);
        return canvas.toBuffer("image/png");
    } finally {
        canvas.width = 1;
        canvas.height = 1;
    }
}
