import fs from "node:fs";
import path from "node:path";
import { EmbedBuilder } from "discord.js";
import { loadImage } from "@napi-rs/canvas";
import { CLUB_BANNERS } from "../src/config/clubBanners";
import { SERIE_A_CLUBS } from "../src/config/serieA";
import { applyClubBanner, CLUB_BANNER_DIR, clubBannerFor } from "../src/ui/clubBanner";

const entries = Object.entries(CLUB_BANNERS);

it("has a banner for every Série A club and nothing else", () => {
    expect(Object.keys(CLUB_BANNERS).sort()).toEqual([...SERIE_A_CLUBS].sort());
});
it.each(entries)("ships a 1024x341 banner for %s", async (_club, banner) => {
    const file = path.join(CLUB_BANNER_DIR, banner!.file);
    expect(fs.existsSync(file)).toBe(true);
    const image = await loadImage(file);
    expect([image.width, image.height]).toEqual([1024, 341]);
});
it("returns null for an unknown club and keeps the embed untouched", () => {
    expect(clubBannerFor("Clube Inexistente")).toBeNull();
    const embed = new EmbedBuilder().setColor(1);
    expect(applyClubBanner(embed, "Clube Inexistente")).toEqual([]);
    expect(embed.data.color).toBe(1);
});
it("applies color and image, or only the color when asked", () => {
    const withImage = new EmbedBuilder();
    expect(applyClubBanner(withImage, "são paulo")).toHaveLength(1);
    expect(withImage.data).toMatchObject({ color: 0xc8102e, image: { url: "attachment://sao-paulo.jpg" } });
    const colorOnly = new EmbedBuilder();
    expect(applyClubBanner(colorOnly, "Remo", false)).toEqual([]);
    expect(colorOnly.data.color).toBe(0x2e4a7a);
    expect(colorOnly.data.image).toBeUndefined();
});
