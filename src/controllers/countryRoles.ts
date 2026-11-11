import { AttachmentBuilder, MessageFlags, type StringSelectMenuInteraction } from "discord.js";
import { NATIONALITIES } from "../config/nationalities";
import { replyError } from "../ui/theme";

// ISO 3166-1 region codes plus Kosovo, commonly used in football communities.
const REGION_CODES = new Set(
    `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
    CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR
    GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP
    KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
    NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
    TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW`
        .split(/\s+/)
        .filter(Boolean),
);

function countryKey(name: string): string {
    return name
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLocaleLowerCase("pt-BR")
        .replace(/[^a-z]/g, "");
}

const COUNTRY_NAMES = new Set<string>();
for (const locale of ["pt-BR", "en"]) {
    const names = new Intl.DisplayNames([locale], { type: "region", fallback: "none" });
    for (const code of REGION_CODES) {
        const name = names.of(code);
        if (name) COUNTRY_NAMES.add(countryKey(name));
    }
}
for (const name of [
    "Inglaterra",
    "England",
    "Escócia",
    "Scotland",
    "País de Gales",
    "Wales",
    "Irlanda do Norte",
    "Northern Ireland",
    "Holanda",
    "EUA",
    "USA",
    "Estados Unidos da América",
    "República Tcheca",
    "República Checa",
    "Tchéquia",
    "Coreia do Sul",
    "Coreia do Norte",
    "Costa do Marfim",
    "Congo",
    "República Democrática do Congo",
    "Turquia",
    "Kosovo",
])
    COUNTRY_NAMES.add(countryKey(name));

export function isCountryRole(name: string, id?: string): boolean {
    if (id && NATIONALITIES.some((country) => country.roleId === id)) return true;
    const label = name.split("﹕").at(-1)!;
    const key = countryKey(label);
    if (["internacional", "famanacional", "gremio", "fluminense", "coritiba", "bahia", "saopaulo"].includes(key)) return false;
    if (name.includes("﹕")) return COUNTRY_NAMES.has(key);
    for (const match of name.matchAll(/\p{Regional_Indicator}{2}/gu)) {
        const code = Array.from(match[0], (letter) => String.fromCharCode(letter.codePointAt(0)! - 0x1f1e6 + 65)).join("");
        if (REGION_CODES.has(code)) return true;
    }
    // NFKD also converts mathematical/script Unicode lettering to regular letters.
    return COUNTRY_NAMES.has(countryKey(name));
}

export type CountryRole = { id: string; name: string };

export async function listRoleIds(interaction: StringSelectMenuInteraction, onlyCountries: boolean) {
    if (!interaction.guild) return replyError(interaction, "Use este painel dentro de um servidor.");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const fetched = await interaction.guild.roles.fetch();
    const roles = [...fetched.values()]
        .filter((role) => !onlyCountries || (role.id !== interaction.guildId && isCountryRole(role.name, role.id)))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id))
        .map(({ id, name }) => ({ id, name }));
    if (!roles.length)
        return interaction.editReply({
            content: onlyCountries ? "Nenhum cargo de país identificado neste servidor." : "Nenhum cargo encontrado neste servidor.",
        });
    const pages = countryRolePages(roles, onlyCountries ? "Cargos de países" : "Cargos do servidor");
    const files = [
        new AttachmentBuilder(Buffer.from(roles.map(({ name, id }) => `${name} — ${id}`).join("\n")), {
            name: onlyCountries ? "cargos-paises.txt" : "cargos-servidor.txt",
        }),
        new AttachmentBuilder(Buffer.from(roles.map(({ id }) => id).join("\n")), {
            name: onlyCountries ? "ids-paises.txt" : "ids-cargos.txt",
        }),
    ];
    await interaction.editReply({ content: pages[0], files, allowedMentions: { parse: [] } });
    for (const content of pages.slice(1))
        await interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

export function countryRolePages(roles: CountryRole[], title = "Cargos de países"): string[] {
    const pages: string[] = [];
    let page = "";
    for (const role of roles) {
        // Keep role names readable without allowing embedded backticks to close the code block.
        const line = `${role.name.replace(/`/g, "`\u200b")} — ${role.id}`;
        if (page.length + line.length + 1 > 1750) {
            pages.push(page);
            page = "";
        }
        page += `${page ? "\n" : ""}${line}`;
    }
    if (page) pages.push(page);
    return pages.map(
        (body, index) => `**${title} · ${roles.length} encontrados · ${index + 1}/${pages.length}**\n\`\`\`text\n${body}\n\`\`\``,
    );
}
