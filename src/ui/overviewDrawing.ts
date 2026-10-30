import type { SKRSContext2D } from "@napi-rs/canvas";
import { fitText } from "./canvas";
import { OVERVIEW_THEME as T, overviewFonts } from "./overviewTheme";
import type { MatchEvent } from "../rp/types";

type OverviewTextAlign = "left" | "center" | "right";
export type Rect = { x: number; y: number; width: number; height: number };
export function overviewPainter(ctx: SKRSContext2D) {
    const fonts = overviewFonts();
    const text = (
        value: string,
        x: number,
        y: number,
        size = 28,
        color: string = T.primary,
        bold = false,
        maxWidth?: number,
        align: OverviewTextAlign = "left",
        display = false,
    ) => {
        ctx.font = `${bold ? 700 : 400} ${size}px ${display ? fonts.display : fonts.body}`;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.fillText(maxWidth === undefined ? value : fitText(ctx, value, maxWidth), x, y);
        ctx.textAlign = "left";
    };
    const line = (x: number, y: number, width: number, color: string = T.line) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.moveTo(x, y);
        ctx.lineTo(x + width, y);
        ctx.stroke();
    };
    const panel = ({ x, y, width, height }: Rect) => {
        ctx.fillStyle = T.surface;
        ctx.beginPath();
        ctx.roundRect(x, y, width, height, T.radius);
        ctx.fill();
        ctx.strokeStyle = T.line;
        ctx.lineWidth = 1;
        ctx.stroke();
    };
    const wrap = (
        value: string,
        x: number,
        y: number,
        maxWidth: number,
        size: number,
        lineHeight: number,
        maxLines = 2,
        color: string = T.primary,
        align: OverviewTextAlign = "left",
        display = false,
        minimumSize = size,
    ) => {
        const words = value.replace(/\s+/g, " ").trim().split(" ");
        const layout = (fontSize: number) => {
            ctx.font = `700 ${fontSize}px ${display ? fonts.display : fonts.body}`;
            const result: string[] = [];
            let current = "";
            for (const word of words) {
                const next = current ? `${current} ${word}` : word;
                if (current && ctx.measureText(next).width > maxWidth) {
                    result.push(current);
                    current = word;
                } else current = next;
            }
            if (current) result.push(current);
            return result;
        };
        let actual = size,
            lines = layout(actual);
        while (actual > minimumSize && (lines.length > maxLines || lines.some((part) => ctx.measureText(part).width > maxWidth))) {
            actual--;
            lines = layout(actual);
        }
        const visible = lines.slice(0, maxLines);
        if (lines.length > maxLines) visible[maxLines - 1] += "…";
        visible.forEach((part, index) => text(part, x, y + index * lineHeight, actual, color, true, maxWidth, align, display));
        return Math.max(1, visible.length);
    };
    return { text, line, panel, wrap };
}

/** Event glyphs are vector geometry, not emoji or color-only signals. */
export function drawOverviewEventIcon(ctx: SKRSContext2D, kind: MatchEvent["kind"], x: number, y: number, size: number): void {
    ctx.save();
    ctx.strokeStyle = T.primary;
    ctx.fillStyle = T.primary;
    ctx.lineWidth = Math.max(1.5, size / 14);
    if (kind === "yellow" || kind === "red") {
        ctx.fillStyle = kind === "yellow" ? T.yellow : T.red;
        ctx.beginPath();
        ctx.roundRect(x + size * 0.25, y + size * 0.08, size * 0.5, size * 0.82, 2);
        ctx.fill();
    } else if (kind === "injury") {
        ctx.beginPath();
        ctx.moveTo(x + size * 0.5, y + size * 0.15);
        ctx.lineTo(x + size * 0.5, y + size * 0.85);
        ctx.moveTo(x + size * 0.15, y + size * 0.5);
        ctx.lineTo(x + size * 0.85, y + size * 0.5);
        ctx.stroke();
    } else if (kind === "foul") {
        ctx.beginPath();
        ctx.moveTo(x + size * 0.2, y + size * 0.15);
        ctx.lineTo(x + size * 0.2, y + size * 0.9);
        ctx.moveTo(x + size * 0.2, y + size * 0.15);
        ctx.lineTo(x + size * 0.83, y + size * 0.25);
        ctx.lineTo(x + size * 0.2, y + size * 0.52);
        ctx.stroke();
    } else {
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size * 0.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
            const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
            const px = x + size / 2 + Math.cos(angle) * size * 0.16,
                py = y + size / 2 + Math.sin(angle) * size * 0.16;
            if (i) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        if (kind === "penaltyMiss") {
            ctx.beginPath();
            ctx.moveTo(x, y + size);
            ctx.lineTo(x + size, y);
            ctx.stroke();
        }
    }
    ctx.restore();
}

/** WCAG relative luminance; small team labels must remain readable on the navy surface. */
export function readableTeamColor(hex: string, minimum = 4.5): string {
    const luminance = (rgb: number[]) =>
        rgb
            .map((v) => {
                const c = v / 255;
                return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            })
            .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return T.primary;
    let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const background = luminance([16, 34, 53]);
    for (let i = 0; i < 20; i++) {
        if ((luminance(rgb) + 0.05) / (background + 0.05) >= minimum) break;
        rgb = rgb.map((v) => Math.round(v + (255 - v) * 0.1));
    }
    return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}
