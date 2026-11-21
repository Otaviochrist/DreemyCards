import fs from "node:fs";
import path from "node:path";
import { Collection, type Guild } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import { INFLUENCER_ROLE, PLAYER_ROLE_GUILD } from "../src/config/playerRoles";
import { nationalityByCode } from "../src/config/nationalities";
import { RP_SKILLS } from "../src/config/rp";
import { countryRoleCount, createNationalSheet } from "../src/rp/nationality";
import { memberProfession, parseProfession, PROFESSIONS } from "../src/rp/profession";
import { closeInfluencer, createInfluencer } from "../src/rp/influencerService";
import { influencerProfileEmbed, PROFESSION_BANNER_FILE, professionPayload } from "../src/rp/professionUi";
import { FICHA_HUB_OPTIONS, influencerHubChoices } from "../src/rp/fichaHub";

const brazil = nationalityByCode("BR")!;
const signup = { discordId: "user", guildId: PLAYER_ROLE_GUILD, name: "Vivi", gender: "mulher" as const, nationality: "BR" };

function scenario(state: { sheet?: unknown; influencer?: unknown } = {}) {
    const tx = {
        $queryRaw: jest.fn().mockResolvedValue([{ locked: true }]),
        dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(state.sheet ?? null) },
        dreemyrp_influencers: {
            findUnique: jest.fn().mockResolvedValue(state.influencer ?? null),
            create: jest.fn(async ({ data }: { data: object }) => data),
            deleteMany: jest.fn().mockResolvedValue({ count: state.influencer ? 1 : 0 }),
        },
        dreemyrp_role_sync: { upsert: jest.fn() },
    };
    const db = { $transaction: jest.fn(async (run: (value: typeof tx) => Promise<unknown>) => run(tx)) };
    return { tx, rawDb: db, db: db as unknown as PrismaClient };
}

describe("profissão", () => {
    it("aceita só as duas profissões conhecidas", () => {
        expect(PROFESSIONS.map((profession) => profession.value)).toEqual(["jogador", "influencer"]);
        expect(parseProfession("influencer")).toBe("influencer");
        expect(parseProfession("jogador")).toBe("jogador");
        expect(parseProfession("narrador")).toBeUndefined();
        expect(parseProfession(undefined)).toBeUndefined();
    });

    it("deduz a profissão do que existe no banco, com a ficha na frente", () => {
        expect(memberProfession({ hasSheet: false, hasInfluencer: false })).toBeNull();
        expect(memberProfession({ hasSheet: true, hasInfluencer: false })).toBe("jogador");
        expect(memberProfession({ hasSheet: false, hasInfluencer: true })).toBe("influencer");
        expect(memberProfession({ hasSheet: true, hasInfluencer: true })).toBe("jogador");
    });
});

describe("aba Profissão e perfil", () => {
    it("mostra o menu Jogador/Influencer com o banner no formato dos outros", () => {
        const payload = professionPayload("menu-id");
        const menu = payload.components[0].components[0].toJSON();
        expect(menu.custom_id).toBe("menu-id");
        expect(menu.options.map((option) => option.value)).toEqual(["jogador", "influencer"]);
        expect(payload.embeds[0].data.image?.url).toBe(`attachment://${PROFESSION_BANNER_FILE}`);
        expect(payload.files[0].name).toBe(PROFESSION_BANNER_FILE);
        expect(fs.existsSync(path.join(process.cwd(), "assets", "position-banners", PROFESSION_BANNER_FILE))).toBe(true);
    });

    it("mostra nome, gênero, nacionalidade e profissão no perfil do Influencer", () => {
        const text = JSON.stringify(influencerProfileEmbed({ name: "Vivi", gender: "mulher", nationality: "BR" }).toJSON());
        expect(text).toContain("Vivi");
        expect(text).toContain("Influencer");
        expect(text).toContain(brazil.name);
    });

    it("dá ao Influencer só ver o perfil e encerrar; o catálogo do jogador não muda", () => {
        expect(influencerHubChoices().map((option) => option.value)).toEqual(["ver_perfil", "encerrar"]);
        expect(FICHA_HUB_OPTIONS.map((option) => option.value)).toEqual([
            "criar",
            "ver",
            "carreira",
            "atribuir_treino",
            "treinar",
            "redistribuir",
        ]);
    });
});

describe("cadastro do Influencer", () => {
    it("grava o cadastro e enfileira os cargos na mesma transação", async () => {
        const { db, tx } = scenario();
        const result = await createInfluencer(db, signup);
        expect(result).toEqual({
            ok: true,
            data: expect.objectContaining({ discordId: "user", name: "Vivi", gender: "mulher", nationality: "BR" }),
        });
        expect(tx.dreemyrp_influencers.create).toHaveBeenCalledWith({
            data: { discordId: "user", name: "Vivi", gender: "mulher", nationality: "BR" },
        });
        expect(tx.dreemyrp_role_sync.upsert).toHaveBeenCalledTimes(1);
    });

    it("não enfileira cargos fora do servidor configurado", async () => {
        const { db, tx } = scenario();
        expect((await createInfluencer(db, { ...signup, guildId: "outro" })).ok).toBe(true);
        expect(tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
    });

    it("recusa nacionalidade desconhecida e nome vazio sem abrir transação", async () => {
        const { db, rawDb } = scenario();
        const country = await createInfluencer(db, { ...signup, nationality: "XX" });
        expect(country).toEqual({ ok: false, cause: expect.stringContaining("nacionalidade") });
        const name = await createInfluencer(db, { ...signup, name: "   " });
        expect(name).toEqual({ ok: false, cause: expect.stringContaining("nome") });
        expect(rawDb.$transaction).not.toHaveBeenCalled();
    });

    it("não deixa quem já tem ficha de jogador virar Influencer", async () => {
        const { db, tx } = scenario({ sheet: { skillId: "muralha" } });
        expect(await createInfluencer(db, signup)).toEqual({ ok: false, cause: expect.stringContaining("ficha de jogador") });
        expect(tx.dreemyrp_influencers.create).not.toHaveBeenCalled();
        expect(tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
    });

    it("não duplica o cadastro de quem já é Influencer", async () => {
        const { db, tx } = scenario({ influencer: { discordId: "user" } });
        expect(await createInfluencer(db, signup)).toEqual({ ok: false, cause: expect.stringContaining("já tem cadastro de Influencer") });
        expect(tx.dreemyrp_influencers.create).not.toHaveBeenCalled();
    });

    it("não deixa quem é Influencer criar ficha de jogador", async () => {
        const { db, tx } = scenario({ influencer: { discordId: "user" } });
        const input = { discordId: "user", name: "Vivi", gender: "mulher" as const, position: "gk" as const, skillId: Object.keys(RP_SKILLS)[0] };
        await expect(createNationalSheet(db, null, null, input)).rejects.toThrow("cadastro de Influencer");
        expect(tx.dreemyrp_influencers.findUnique).toHaveBeenCalled();
    });
});

describe("encerrar o cadastro de Influencer", () => {
    it("apaga o cadastro e pede para limpar também o cargo de país", async () => {
        const { db, tx } = scenario({ influencer: { discordId: "user" } });
        expect(await closeInfluencer(db, PLAYER_ROLE_GUILD, "user")).toEqual({ ok: true, data: undefined });
        expect(tx.dreemyrp_influencers.deleteMany).toHaveBeenCalledWith({ where: { discordId: "user" } });
        expect(tx.dreemyrp_role_sync.upsert.mock.calls[0][0].create.clearNationality).toBe(true);
    });

    it("avisa quando não há cadastro e não mexe nos cargos", async () => {
        const { db, tx } = scenario();
        expect(await closeInfluencer(db, PLAYER_ROLE_GUILD, "user")).toEqual({ ok: false, cause: expect.stringContaining("Influencer") });
        expect(tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
    });
});

describe("limite de 25 por país", () => {
    it("não conta quem tem o cargo Influencer, mesmo com o cargo do país", async () => {
        const member = (id: string, influencer: boolean) =>
            [id, { id, roles: { cache: new Map([[brazil.roleId, {}], ...(influencer ? [[INFLUENCER_ROLE, {}] as const] : [])]) } }] as const;
        const members = new Collection([
            ...Array.from({ length: 20 }, (_, i) => member(`jogador-${i}`, false)),
            ...Array.from({ length: 5 }, (_, i) => member(`influencer-${i}`, true)),
        ]);
        const guild = { id: "guild", members: { list: jest.fn().mockResolvedValue(members) } } as unknown as Guild;
        const { count, holders } = await countryRoleCount(guild, brazil.roleId);
        expect(count).toBe(20);
        expect(holders.has("influencer-0")).toBe(false);
        expect(holders.has("jogador-0")).toBe(true);
    });
});
