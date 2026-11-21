import path from "node:path";
import { AttachmentBuilder } from "discord.js";
import type { RpPosition } from "../config/rp";

export const POSITION_EMOJI: Record<RpPosition, string> = {
    gk: "🧤",
    zag: "🛡️",
    mc: "🎯",
    p: "💨",
    ca: "⚽",
};

export const POSITION_BANNER_FILE: Record<RpPosition, string> = {
    gk: "goleiro.jpg",
    zag: "zagueiro.jpg",
    mc: "meio-campo.jpg",
    p: "ponta.jpg",
    ca: "ataque.jpg",
};

export const FICHA_WELCOME_FILE = "ficha-welcome.jpg";
export const FICHA_SKILLS_FILE = "ficha-skills.jpg";
export const FICHA_HUB_BANNER_FILE = "ficha-hub-banner.jpg";
export const FICHA_TRAINING_BANNER_FILE = "training-banner.png";
export const FICHA_TRAINING_RESULT_BANNER_FILE = "training-result-banner.jpg";
export const FICHA_RESET_BANNER_FILE = "ficha-reset-banner.png";

export function fichaWelcomeAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", FICHA_WELCOME_FILE), {
        name: FICHA_WELCOME_FILE,
    });
}

export function fichaSkillsAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", FICHA_SKILLS_FILE), {
        name: FICHA_SKILLS_FILE,
    });
}

export function fichaHubBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_HUB_BANNER_FILE), { name: FICHA_HUB_BANNER_FILE });
}

export function fichaTrainingBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_TRAINING_BANNER_FILE), {
        name: FICHA_TRAINING_BANNER_FILE,
    });
}

export function fichaTrainingResultBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_TRAINING_RESULT_BANNER_FILE), {
        name: FICHA_TRAINING_RESULT_BANNER_FILE,
    });
}

export function fichaResetBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_RESET_BANNER_FILE), { name: FICHA_RESET_BANNER_FILE });
}

export const POSITION_EMBED_COLOR: Record<RpPosition, number> = {
    gk: 0x147d83,
    zag: 0x3478c5,
    mc: 0x7759b8,
    p: 0xe98a3a,
    ca: 0xc62828,
};

export const FICHA_WELCOME_COLOR = 0xc56e78;
export const FICHA_HUB_COLOR = 0x253b5b;

export function positionPreviewBanner(position: RpPosition): AttachmentBuilder {
    const filename = POSITION_BANNER_FILE[position];
    return new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", filename), { name: filename });
}
