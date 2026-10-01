import { AttachmentBuilder } from "discord.js";
import path from "node:path";

export const FICHA_BANNER_FILE = "ficha-banner.jpg";
export const FICHA_DEFAULT_COLOR = 0x009c3b;

export function fichaBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_BANNER_FILE), { name: FICHA_BANNER_FILE });
}
