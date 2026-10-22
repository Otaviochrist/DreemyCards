import { AttachmentBuilder, type EmbedBuilder } from "discord.js";
import path from "node:path";
import { CLUB_BANNERS } from "../config/clubBanners";
import { canonSerieAClub, type SerieAClub } from "../config/serieA";

export const CLUB_BANNER_DIR = path.join(process.cwd(), "assets", "club-banners");

export function clubBannerFor(name: string): { file: AttachmentBuilder; url: string; color: number } | null {
    const club = canonSerieAClub(name) as SerieAClub | null;
    const banner = club ? CLUB_BANNERS[club] : undefined;
    if (!banner) return null;
    return {
        file: new AttachmentBuilder(path.join(CLUB_BANNER_DIR, banner.file), { name: banner.file }),
        url: `attachment://${banner.file}`,
        color: banner.color,
    };
}

/** Applies the club's color and, unless `withImage` is false, its banner; returns the files to attach. */
export function applyClubBanner(embed: EmbedBuilder, name: string, withImage = true): AttachmentBuilder[] {
    const banner = clubBannerFor(name);
    if (!banner) return [];
    embed.setColor(banner.color);
    if (!withImage) return [];
    embed.setImage(banner.url);
    return [banner.file];
}
