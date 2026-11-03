import { AttachmentBuilder } from "discord.js";
import path from "node:path";

export const COMPETITION_PANEL_COLOR = 0xc89b3c;
export const COMPETITION_TABLE_COLOR = 0x055d38;
export const COMPETITION_PANEL_IMAGE = "competicao-banner.png";
export function competitionHelpBanner(): AttachmentBuilder {
    return new AttachmentBuilder(path.resolve(__dirname, "../../assets/competition", COMPETITION_PANEL_IMAGE), {
        name: COMPETITION_PANEL_IMAGE,
    });
}
