import { GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";
import path from "node:path";
import { ensureFonts, FONT } from "./canvas";

/** Broadcast palette. Team colors identify sides; all essential data stays high-contrast. */
export const OVERVIEW_THEME = {
    background: "#08131f",
    surface: "#102235",
    surfaceTop: "#132a40",
    line: "#294158",
    primary: "#f5f8fc",
    secondary: "#b9cadc",
    muted: "#a2b8cf",
    brand: "#f5d96b",
    yellow: "#f5d96b",
    red: "#ff7185",
    radius: 12,
    summaryWidth: 1600,
    summaryHeight: 1320,
    detailWidth: 960,
    detailHeight: 1480,
    eventsMinHeight: 1040,
    eventRowHeight: 164,
    eventsPerPage: 8,
    font: FONT,
} as const;
let displayFont: string | undefined;
export function overviewFonts(): { body: string; display: string } {
    ensureFonts();
    if (!displayFont) {
        const file = path.join(process.cwd(), "assets", "fonts", "BarlowCondensed-SemiBold.ttf");
        displayFont = existsSync(file) && GlobalFonts.registerFromPath(file, "DreemyDisplay") ? "DreemyDisplay" : FONT;
    }
    return { body: FONT, display: displayFont };
}
