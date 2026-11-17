import * as rpConfig from "../../config/rp";
import { RP_ATTRS, RP_SKILLS } from "../../config/rp";
import { createSkillSelect, createSkillStepEmbed } from "../../rp/sheetUi";
import { allocatePromise, isPromiseAttribute } from "../../rp/promise";
import { NationalityError, createNationalSheet } from "../../rp/nationality";
import { parseDice, parseTrained } from "../../rp/store";
import { readDiceState } from "../../rp/stateJson";
import { emptyDice } from "../../rp/types";
import { fixtureClient } from "./fixtures";

function listOf(name: string): readonly string[] {
    const value: unknown = Reflect.get(rpConfig, name);
    if (!Array.isArray(value)) throw new Error(`config/rp.ts deve exportar ${name}`);
    return value.filter((item): item is string => typeof item === "string");
}

test("3B: SELECTABLE_RP_ATTRS existe e oculta cavarFalta; SELECTABLE_SKILL_IDS oculta cavador_falta", () => {
    const attrs = listOf("SELECTABLE_RP_ATTRS"),
        skills = listOf("SELECTABLE_SKILL_IDS");
    expect(attrs).toContain("chute");
    expect(attrs).not.toContain("cavarFalta");
    expect(skills.length).toBeGreaterThan(0);
    expect(skills).not.toContain("cavador_falta");
});

test("3B: RP_ATTRS e RP_SKILLS continuam completos para fichas antigas", () => {
    expect(RP_ATTRS).toContain("cavarFalta");
    expect(Object.keys(RP_SKILLS)).toContain("cavador_falta");
});

test("3B: o menu de habilidade não oferece cavador_falta", () => {
    const menu = createSkillSelect("skill:menu").toJSON().components[0];
    const values = "options" in menu ? menu.options.map((option) => option.value) : [];
    expect(values.length).toBeGreaterThan(0);
    expect(values).not.toContain("cavador_falta");
});

test("3B: o texto de habilidades do cadastro não apresenta Cavador de falta", () => {
    const text = JSON.stringify(createSkillStepEmbed().toJSON());
    expect(text).toContain("Chute potente");
    expect(text).not.toContain("Cavador de falta");
});

test("3B: isPromiseAttribute recusa cavarFalta e aceita chute", () => {
    expect(isPromiseAttribute("cavarFalta")).toBe(false);
    expect(isPromiseAttribute("chute")).toBe(true);
});

test("3B: allocatePromise com face cavarFalta devolve erro e não altera a ficha", () => {
    const progress = { dice: emptyDice(), trained: [] };
    const before = structuredClone(progress);
    expect(allocatePromise(progress, ["chute", "passe", "cavarFalta"])).toEqual(expect.any(String));
    expect(progress).toEqual(before);
});

test("3B: a criação de ficha rejeita cavador_falta com NationalityError", async () => {
    const env = fixtureClient();
    try {
        const input = { discordId: "1", name: "Teste", gender: "homem", position: "ca", skillId: "cavador_falta" } as const;
        await expect(createNationalSheet(env.prisma, null, null, input)).rejects.toBeInstanceOf(NationalityError);
    } finally {
        await env.client.destroy();
        await env.prisma.$disconnect();
    }
});

test("3B: o leitor de estado continua aceitando ficha antiga com cavarFalta treinado", () => {
    expect(readDiceState({ cavarFalta: 15 }).cavarFalta).toBe(15);
    expect(parseDice({ cavarFalta: 14 }).cavarFalta).toBe(14);
    expect(parseTrained(["chute", "cavarFalta"])).toEqual(["chute", "cavarFalta"]);
});
