import { safeRpMentions } from "../src/security/rpMentions";
it("never sends NPC characters as Discord users, including the reported away NPC", () => {
    expect(safeRpMentions("npc:away:0", "npc:home:1", null, undefined)).toEqual({ parse: [], users: [] });
});
it("keeps the real narrator as the sole allowed recipient and deduplicates IDs", () => {
    expect(safeRpMentions("npc:away:0", "851423710350409759", "851423710350409759")).toEqual({ parse: [], users: ["851423710350409759"] });
});
it("rejects malformed IDs while leaving valid Discord IDs intact", () => {
    expect(safeRpMentions("", "abc", "123", "@everyone", "123456789012345678901", "661019100893544460")).toEqual({
        parse: [],
        users: ["661019100893544460"],
    });
});
