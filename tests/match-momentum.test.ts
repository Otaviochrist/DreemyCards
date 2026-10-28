import { createCanvas, loadImage } from "@napi-rs/canvas";
import { crestColor, distinguishColors, matchMomentum } from "../src/ui/matchMomentum";
import { streetKickoffState } from "../src/rp/types";

it("uses crest pixels and distinguishes similar team colors without changing their hue", async () => {
    const c = createCanvas(40, 40),
        ctx = c.getContext("2d");
    ctx.fillStyle = "#c83232";
    ctx.fillRect(0, 0, 40, 40);
    const image = await loadImage(c.toBuffer("image/png"));
    expect(crestColor(image, "#000000")).toBe("#c83232");
    const colors = distinguishColors("#c83232", "#c83232");
    expect(colors.home).toBe("#c83232");
    expect(colors.away).not.toBe(colors.home);
    expect(crestColor(null, "#38bdf8")).toBe("#38bdf8");
});
it("renders a standalone PNG with local crests, and handles an empty match", async () => {
    const s = streetKickoffState("m", "a", "b", ["a"], ["b"], 3);
    s.overviewContext = { guildId: "g", channelId: "c", homeName: "Flamengo", awayName: "Palmeiras" };
    const buffer = await matchMomentum(s, true);
    const image = await loadImage(buffer);
    expect(image.width).toBe(1600);
    expect(image.height).toBe(1162);
    expect(buffer.length).toBeGreaterThan(5000);
});
it("paginates a high-scoring match without clipping events or shrinking the font", async () => {
    const { summaryPages, matchSummaryPage } = await import("../src/ui/matchMomentum");
    const s = streetKickoffState("m", "a", "b", ["a"], ["b"], 3);
    s.overview!.events = Array.from({ length: 19 }, (_, i) => ({
        kind: "goal" as const,
        seq: i + 1,
        half: i < 10 ? 1 : 2,
        turn: i + 1,
        side: i % 2 ? ("home" as const) : ("away" as const),
        actorId: `player${i}`,
    }));
    expect(summaryPages(s)).toBe(3);
    const [first, last] = await Promise.all([matchSummaryPage(s, 0), matchSummaryPage(s, 2)]);
    expect(first.equals(last)).toBe(false);
    expect((await loadImage(first)).height).toBeLessThan(1400);
    expect((await loadImage(last)).width).toBe(1600);
    expect((await matchSummaryPage(s, 2)).equals(last)).toBe(true);
});
