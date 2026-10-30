import { normalizeMomentum } from "./overviewPresentation";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { MatchEvent, MatchOverview, MatchState } from "../rp/types";
import { drawOverviewEventIcon, overviewPainter, readableTeamColor, type Rect } from "./overviewDrawing";
import { OVERVIEW_THEME as T } from "./overviewTheme";

type ChartPoint = MatchOverview["momentum"][number];
export type OverviewChartMarker = { event: MatchEvent; ratio: number };
type ChartAssets = {
    names: { home: string; away: string };
    colors: { home: string; away: string };
};

/** Only recorded finite samples enter the graph. Normalization never changes their order. */
export function overviewChartSamples(state: MatchState): MatchOverview["momentum"] {
    return normalizeMomentum(state);
}

/** Map sequence IDs to the actual sample positions, including gaps in partial records. */
export function overviewChartMarkers(state: MatchState, points: ChartPoint[]): OverviewChartMarker[] {
    if (!points.length) return [];
    const ordered = points.map((point, index) => ({ seq: point.seq, index })).sort((a, b) => a.seq - b.seq || a.index - b.index);
    const events = state.overview?.events;
    if (!Array.isArray(events)) return [];
    return events.flatMap((event) => {
        if (
            event === null ||
            typeof event !== "object" ||
            !["goal", "yellow", "red"].includes(event.kind) ||
            !Number.isSafeInteger(event.seq) ||
            event.seq <= 0 ||
            !Number.isInteger(event.half) ||
            event.half < 1 ||
            event.half > 4 ||
            !Number.isSafeInteger(event.turn) ||
            event.turn < 0 ||
            (event.side !== "home" && event.side !== "away") ||
            event.seq < ordered[0].seq ||
            event.seq > ordered[ordered.length - 1].seq
        )
            return [];
        let lo = 0;
        let hi = ordered.length;
        while (lo < hi) {
            const middle = Math.floor((lo + hi) / 2);
            if (ordered[middle].seq < event.seq) lo = middle + 1;
            else hi = middle;
        }
        let index: number;
        if (ordered[lo]?.seq === event.seq) index = ordered[lo].index;
        else {
            const left = ordered[lo - 1];
            const right = ordered[lo];
            const fraction = (event.seq - left.seq) / (right.seq - left.seq);
            index = left.index + fraction * (right.index - left.index);
        }
        return [{ event, ratio: Math.max(0, Math.min(1, (index + 0.5) / points.length)) }];
    });
}

/** Static broadcast graphic: fixed ±100 scale, no generated data or wall-clock minutes. */
export function drawOverviewChart(ctx: SKRSContext2D, state: MatchState, rect: Rect, assets: ChartAssets, compact = false): void {
    const p = overviewPainter(ctx);
    const points = overviewChartSamples(state);
    const colors = { home: readableTeamColor(assets.colors.home), away: readableTeamColor(assets.colors.away) };
    const padding = compact ? 22 : 26;
    p.panel(rect);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2);
    ctx.clip();
    p.text("Fluxo de ataque", rect.x + padding, rect.y + 38, compact ? 28 : 32, T.primary, true, rect.width * 0.43, "left", true);
    p.text(
        "Pressão relativa · sequência de ações, não posse de bola",
        rect.x + padding,
        rect.y + 64,
        compact ? 17 : 19,
        T.secondary,
        false,
        rect.width - padding * 2,
    );
    const legendWidth = Math.min(300, rect.width * 0.245);
    const legendX = rect.x + rect.width - padding - legendWidth * 2 - 24;
    ctx.fillStyle = colors.home;
    ctx.beginPath();
    ctx.arc(legendX, rect.y + 29, 6, 0, Math.PI * 2);
    ctx.fill();
    p.text(`CASA · ${assets.names.home || "Mandante"}`, legendX + 15, rect.y + 36, 21, colors.home, true, legendWidth - 18);
    ctx.fillStyle = colors.away;
    ctx.fillRect(legendX + legendWidth + 24, rect.y + 23, 12, 12);
    p.text(`FORA · ${assets.names.away || "Visitante"}`, legendX + legendWidth + 43, rect.y + 36, 21, colors.away, true, legendWidth - 18);
    if (!points.length) {
        p.text(
            "Sem lances de ataque registrados",
            rect.x + padding,
            rect.y + 133,
            compact ? 26 : 28,
            T.primary,
            true,
            rect.width - padding * 2,
        );
        p.text(
            "Nenhuma pressão é estimada sem ações disponíveis.",
            rect.x + padding,
            rect.y + 172,
            21,
            T.secondary,
            false,
            rect.width - padding * 2,
        );
        ctx.restore();
        return;
    }
    const gx = rect.x + 66;
    const gw = rect.width - 92;
    const gy = rect.y + 98;
    const gh = Math.max(32, rect.height - 142);
    const center = gy + gh / 2;
    ctx.fillStyle = `${colors.home}0b`;
    ctx.fillRect(gx, gy, gw, gh / 2);
    ctx.fillStyle = `${colors.away}0b`;
    ctx.fillRect(gx, center, gw, gh / 2);
    p.line(gx, gy, gw);
    p.line(gx, center, gw, T.secondary);
    p.line(gx, gy + gh, gw);
    p.text("+100", gx - 12, gy + 6, 16, T.secondary, false, undefined, "right");
    p.text("0", gx - 12, center + 6, 17, T.primary, false, undefined, "right");
    p.text("−100", gx - 12, gy + gh + 6, 16, T.secondary, false, undefined, "right");
    const groups = Math.min(280, points.length);
    for (let i = 0; i < groups; i++) {
        const start = Math.floor((i * points.length) / groups);
        const end = Math.floor(((i + 1) * points.length) / groups);
        let total = 0;
        for (let j = start; j < end; j++) total += points[j].value;
        const value = total / Math.max(1, end - start);
        const height = ((Math.abs(value) / 100) * gh) / 2;
        ctx.fillStyle = value >= 0 ? colors.home : colors.away;
        ctx.fillRect(gx + (i / groups) * gw, value >= 0 ? center - height : center, Math.max(1, gw / groups - 1.5), height);
    }
    const periodLabels: { x: number; text: string }[] = [];
    points.forEach((point, index) => {
        if (index !== 0 && point.half === points[index - 1].half) return;
        const x = gx + (index / points.length) * gw;
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = T.muted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.lineTo(x, gy + gh);
        ctx.stroke();
        ctx.setLineDash([]);
        periodLabels.push({ x, text: point.half <= 2 ? `${point.half}º TEMPO` : `${point.half - 2}º PRORR.` });
    });
    periodLabels.forEach((label, index) => {
        const next = periodLabels[index + 1]?.x ?? gx + gw;
        const available = next - label.x - 12;
        if (available >= 58) p.text(label.text, label.x + 8, gy - 11, available < 100 ? 14 : 16, T.secondary, true, available);
    });
    // Group dense clusters into the available lanes rather than drawing unreadable labels.
    const buckets = new Map<string, OverviewChartMarker[]>();
    for (const marker of overviewChartMarkers(state, points)) {
        const x = gx + marker.ratio * gw;
        const bucket = `${marker.event.side}:${Math.floor((x - gx) / 42)}`;
        const entries = buckets.get(bucket) ?? [];
        entries.push(marker);
        buckets.set(bucket, entries);
    }
    for (const entries of buckets.values()) {
        const marker = entries.find((entry) => entry.event.kind === "goal") ?? entries[0];
        const x = Math.max(gx + 12, Math.min(gx + gw - 12, gx + marker.ratio * gw));
        const home = marker.event.side === "home";
        const y = home ? gy + 15 : gy + gh - 15;
        ctx.strokeStyle = colors[marker.event.side];
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(x, center);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = T.surface;
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fill();
        drawOverviewEventIcon(ctx, marker.event.kind, x - 10, y - 10, 20);
        if (entries.length > 1) p.text(`+${entries.length - 1}`, x + 14, y + 5, 14, T.primary, true, 32);
    }
    p.text("INÍCIO", gx, rect.y + rect.height - 15, 16, T.secondary);
    p.text("FIM", gx + gw, rect.y + rect.height - 15, 16, T.secondary, false, undefined, "right");
    const legend = "Gols e cartões marcados na sequência registrada";
    p.text(legend, gx + gw / 2, rect.y + rect.height - 15, 16, T.secondary, false, gw - 150, "center");
    ctx.restore();
}
