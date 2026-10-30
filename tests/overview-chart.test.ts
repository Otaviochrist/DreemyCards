import { createCanvas } from "@napi-rs/canvas";
import { streetKickoffState, type MatchEvent } from "../src/rp/types";
import { drawOverviewChart, overviewChartMarkers, overviewChartSamples } from "../src/ui/overviewChart";

const base = () => streetKickoffState("chart", "home-player", "away-player", [], [], 0);
const event = (seq: number, kind: MatchEvent["kind"] = "goal"): MatchEvent => ({
    seq,
    kind,
    half: 1,
    turn: seq,
    side: "home",
    actorId: "home-player",
});

describe("overview pressure chart", () => {
    it("filters invalid samples, clamps scale and preserves original order without mutations", () => {
        const state = base();
        state.overview!.momentum = [
            { seq: 9, half: 2, turn: 3, value: 160 },
            { seq: 2, half: 1, turn: 2, value: -130 },
            { seq: 0, half: 1, turn: 1, value: 20 },
            { seq: 4, half: 7, turn: 1, value: 20 },
            { seq: 5, half: 1, turn: -1, value: 20 },
            { seq: 6, half: 1, turn: 2, value: NaN },
        ];
        const snapshot = state.overview!.momentum.map((point) => ({ ...point }));
        expect(overviewChartSamples(state)).toEqual([
            { seq: 9, half: 2, turn: 3, value: 100 },
            { seq: 2, half: 1, turn: 2, value: -100 },
        ]);
        expect(state.overview!.momentum).toEqual(snapshot);
    });
    it("places events by the recorded sequence IDs, not seq minus one", () => {
        const state = base();
        state.overview!.momentum = [
            { seq: 10, half: 1, turn: 2, value: 10 },
            { seq: 30, half: 1, turn: 4, value: -10 },
            { seq: 70, half: 2, turn: 1, value: 12 },
        ];
        state.overview!.events = [event(30), event(50, "yellow"), event(70, "red")];
        expect(overviewChartMarkers(state, overviewChartSamples(state)).map((marker) => marker.ratio)).toEqual([0.5, 2 / 3, 5 / 6]);
    });
    it("ignores events outside the recorded range and non-chart event kinds", () => {
        const state = base();
        state.overview!.momentum = [{ seq: 12, half: 1, turn: 2, value: 0 }];
        state.overview!.events = [event(1), event(12, "injury"), event(12, "penaltyGoal"), event(12, "foul"), event(12, "goal"), event(99)];
        const markers = overviewChartMarkers(state, overviewChartSamples(state));
        expect(markers).toEqual([{ event: state.overview!.events[4], ratio: 0.5 }]);
    });
    it("preserves event chronology even if sample IDs were stored out of order", () => {
        const state = base();
        state.overview!.momentum = [
            { seq: 30, half: 2, turn: 3, value: 1 },
            { seq: 10, half: 1, turn: 2, value: 1 },
        ];
        state.overview!.events = [event(10), event(30, "red")];
        expect(overviewChartMarkers(state, overviewChartSamples(state)).map((marker) => marker.event.seq)).toEqual([10, 30]);
        expect(overviewChartMarkers(state, overviewChartSamples(state)).map((marker) => marker.ratio)).toEqual([0.75, 0.25]);
    });
    it("renders empty, dense, mixed-period and extreme datasets deterministically", () => {
        const state = base();
        const render = () => {
            const canvas = createCanvas(1600, 1320);
            drawOverviewChart(
                canvas.getContext("2d"),
                state,
                { x: 48, y: 964, width: 1504, height: 264 },
                {
                    names: { home: "Clube mandante com nome bastante extenso", away: "Visitante de nome igualmente extenso" },
                    colors: { home: "#002100", away: "#002100" },
                },
            );
            return canvas.toBuffer("image/png");
        };
        expect(render().equals(render())).toBe(true);
        state.overview!.momentum = Array.from({ length: 1200 }, (_, i) => ({
            seq: i + 1,
            half: Math.min(4, 1 + Math.floor(i / 300)),
            turn: i % 300,
            value: i % 2 ? 100 : -100,
        }));
        state.overview!.events = Array.from({ length: 30 }, (_, i) => ({ ...event(400 + i, i % 2 ? "red" : "goal"), half: 2 }));
        const snapshot = JSON.stringify(state.overview);
        const image = render();
        expect(image.subarray(1, 4).toString()).toBe("PNG");
        expect(image.equals(render())).toBe(true);
        expect(JSON.stringify(state.overview)).toBe(snapshot);
    });
});
