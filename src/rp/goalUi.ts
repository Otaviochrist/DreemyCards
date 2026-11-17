import { AttachmentBuilder, EmbedBuilder, escapeMarkdown } from "discord.js";
import { createHash } from "node:crypto";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { ensureFonts, FONT, fitText } from "../ui/canvas";
import { overviewTeamAssets } from "../ui/matchMomentum";
import { characterLabel } from "./narration";
import type { MatchEvent, MatchState, StreetSide } from "./types";

export function goalReference(id: string, event: MatchEvent): string {
    return `Gol · ${createHash("sha256").update(`${id}:${event.half}:${event.seq}:${event.side}`).digest("hex").slice(0, 12).toUpperCase()}`;
}
export function goalAttachmentName(reference: string): string {
    return `gol-placar-${createHash("sha256").update(reference).digest("hex").slice(0, 12)}.png`;
}

/** Score is the snapshot at the goal, even if delivery is retried after a later goal. */
export async function goalPayload(state: MatchState, event: MatchEvent, reference: string) {
    if (event.kind !== "goal" || !event.goalScore) throw new Error("Gol sem placar confirmado.");
    ensureFonts();
    const { names, images, colors } = await overviewTeamAssets(state);
    const heroName = goalAttachmentName(reference);
    const canvas = createCanvas(1200, 220),
        ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0b141d";
    ctx.fillRect(0, 0, 1200, 220);
    ctx.fillStyle = colors.home;
    ctx.fillRect(0, 0, 8, 220);
    ctx.fillStyle = colors.away;
    ctx.fillRect(1192, 0, 8, 220);
    const badge = (side: StreetSide, x: number) => {
        const img = images[side],
            size = 108,
            y = 54;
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
            ctx.arc(x + 54, y + 54, 48, 0, Math.PI * 2);
            ctx.fill();
            ctx.font = `italic 900 44px ${FONT}`;
            ctx.fillStyle = "#0b141d";
            ctx.textAlign = "center";
            ctx.fillText(side === "home" ? "C" : "F", x + 54, y + 70);
        }
    };
    badge("home", 24);
    badge("away", 1068);
    ctx.font = `italic 900 30px ${FONT}`;
    ctx.fillStyle = colors.home;
    ctx.textAlign = "left";
    ctx.fillText(fitText(ctx, names.home, 285), 152, 125);
    ctx.fillStyle = colors.away;
    ctx.textAlign = "right";
    ctx.fillText(fitText(ctx, names.away, 285), 1048, 125);
    ctx.textAlign = "center";
    ctx.font = `italic 900 62px ${FONT}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`${event.goalScore.home} × ${event.goalScore.away}`, 600, 132);
    const player = (id: string) =>
        /^\d{10,20}$/.test(id) ? `<@${id}>` : escapeMarkdown(state.overview?.labels?.[id] ?? characterLabel(id));
    const description = [
        `> *⚽ GOLLLLLLLLLL DO ${escapeMarkdown(names[event.side].toLocaleUpperCase("pt-BR"))}!*`,
        ">",
        `> *🥅 Autor do gol: ${player(event.actorId)}*`,
        ...(event.assistId ? [`> *🎯 Assistência: ${player(event.assistId)}*`] : []),
    ].join("\n");
    const color = parseInt(colors[event.side].slice(1), 16);
    const hero = await canvas.encode("png");
    return {
        embeds: [
            new EmbedBuilder().setColor(color).setImage(`attachment://${heroName}`),
            new EmbedBuilder().setColor(color).setDescription(description).setImage("attachment://gol.png"),
        ],
        files: [
            new AttachmentBuilder(hero, { name: heroName }),
            new AttachmentBuilder(path.resolve(__dirname, "../../assets/action-banners/gol.png"), { name: "gol.png" }),
        ],
        allowedMentions: { parse: [] as never[] },
    };
}
