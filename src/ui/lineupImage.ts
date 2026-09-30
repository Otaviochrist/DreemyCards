import { createCanvas } from "@napi-rs/canvas";
import { isFilled, lineupEntries, type Jogadores } from "../controllers/formationController";
import { CARD_H, FONT, drawCard, drawEmptySlot, drawPitch, ensureFonts, fitText, loadRemoteImage } from "./canvas";

const WIDTH = 640;
const HEADER = 56;
const PITCH_H = 780;

/** Centro de cada carta no campo (4-3-2-1 com pontas altas), pela `choice` da posição. */
const LAYOUT: Record<string, [number, number]> = {
    centro_avante: [320, 100],
    ponta_esquerda: [110, 150],
    ponta_direita: [530, 150],
    meio_campo_1: [150, 320],
    meio_campo_2: [320, 300],
    meio_campo_3: [490, 320],
    zagueiro_1: [80, 490],
    zagueiro_2: [240, 510],
    zagueiro_3: [400, 510],
    zagueiro_4: [560, 490],
    goleiro: [320, PITCH_H - CARD_H / 2 - 24],
};

export async function renderLineup(lineup: Jogadores, title: string, skill: number): Promise<Buffer> {
    ensureFonts();
    const canvas = createCanvas(WIDTH, HEADER + PITCH_H);
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#141414";
    ctx.fillRect(0, 0, WIDTH, HEADER);
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `900 24px ${FONT}`;
    ctx.fillText(fitText(ctx, title, WIDTH - 200), 20, HEADER / 2);
    ctx.textAlign = "right";
    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = "#c4a35a";
    ctx.fillText(`Habilidade ${skill}`, WIDTH - 20, HEADER / 2);

    ctx.save();
    ctx.translate(0, HEADER);
    drawPitch(ctx, 0, 0, WIDTH, PITCH_H);
    const entries = lineupEntries(lineup);
    const images = await Promise.all(entries.map(({ slot }) => (isFilled(slot) ? loadRemoteImage(slot.foto_card) : null)));
    entries.forEach(({ def, slot }, index) => {
        const [cx, cy] = LAYOUT[def.choice];
        if (isFilled(slot)) drawCard(ctx, slot, images[index], cx, cy);
        else drawEmptySlot(ctx, def.label, cx, cy);
    });
    ctx.restore();

    return canvas.encode("png");
}
