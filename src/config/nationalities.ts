export const NATIONALITY_LIMIT = 25;

/** Real role IDs supplied by the server owner. A matching role binds this feature to that server. */
export const NATIONALITIES = [
    { code: "AR", name: "Argentina", flag: "🇦🇷", roleId: "1561413802967306372" },
    { code: "AT", name: "Áustria", flag: "🇦🇹", roleId: "1567298917748449290" },
    { code: "AU", name: "Austrália", flag: "🇦🇺", roleId: "1561413801847296101" },
    { code: "BA", name: "Bósnia e Herzegovina", flag: "🇧🇦", roleId: "1567299231721595043" },
    { code: "BE", name: "Bélgica", flag: "🇧🇪", roleId: "1561413795123953744" },
    { code: "BR", name: "Brasil", flag: "🇧🇷", roleId: "1561413790489387008" },
    { code: "CA", name: "Canadá", flag: "🇨🇦", roleId: "1561413785724649515" },
    { code: "CD", name: "República Democrática do Congo", flag: "🇨🇩", roleId: "1567327791337447546" },
    { code: "CH", name: "Suíça", flag: "🇨🇭", roleId: "1567326037480710204" },
    { code: "CI", name: "Costa do Marfim", flag: "🇨🇮", roleId: "1567327167493439691" },
    { code: "CL", name: "Chile", flag: "🇨🇱", roleId: "1561413781253267509" },
    { code: "CO", name: "Colômbia", flag: "🇨🇴", roleId: "1567327888196505610" },
    { code: "CV", name: "Cabo Verde", flag: "🇨🇻", roleId: "1567327032797303025" },
    { code: "DE", name: "Alemanha", flag: "🇩🇪", roleId: "1561413787804762142" },
    { code: "EC", name: "Equador", flag: "🇪🇨", roleId: "1567328202819633182" },
    { code: "EG", name: "Egito", flag: "🇪🇬", roleId: "1567327302176473280" },
    { code: "ES", name: "Espanha", flag: "🇪🇸", roleId: "1561413793680982189" },
    { code: "FR", name: "França", flag: "🇫🇷", roleId: "1561413796310941757" },
    { code: "GH", name: "Gana", flag: "🇬🇭", roleId: "1567327402051248138" },
    { code: "HR", name: "Croácia", flag: "🇭🇷", roleId: "1561413782738174053" },
    { code: "IR", name: "Irã", flag: "🇮🇷", roleId: "1567326647450075317" },
    { code: "IT", name: "Itália", flag: "🇮🇹", roleId: "1561413805291081858" },
    { code: "JP", name: "Japão", flag: "🇯🇵", roleId: "1561413806779801643" },
    { code: "KR", name: "Coreia do Sul", flag: "🇰🇷", roleId: "1567326486711771178" },
    { code: "MA", name: "Marrocos", flag: "🇲🇦", roleId: "1567327643484037130" },
    { code: "MX", name: "México", flag: "🇲🇽", roleId: "1561413804053500115" },
    { code: "NL", name: "Holanda", flag: "🇳🇱", roleId: "1561413788845215764" },
    { code: "NO", name: "Noruega", flag: "🇳🇴", roleId: "1567325741270704268" },
    { code: "PE", name: "Peru", flag: "🇵🇪", roleId: "1561413784394928138" },
    { code: "PT", name: "Portugal", flag: "🇵🇹", roleId: "1561413786877820948" },
    { code: "QA", name: "Catar", flag: "🇶🇦", roleId: "1567326237863583828" },
    { code: "RU", name: "Rússia", flag: "🇷🇺", roleId: "1561413797871362228" },
    { code: "SA", name: "Arábia Saudita", flag: "🇸🇦", roleId: "1567326155869126756" },
    { code: "SE", name: "Suécia", flag: "🇸🇪", roleId: "1567325914281283654" },
    { code: "SN", name: "Senegal", flag: "🇸🇳", roleId: "1567327399866277949" },
    { code: "US", name: "Estados Unidos", flag: "🇺🇸", roleId: "1561413800526090432" },
    { code: "UY", name: "Uruguai", flag: "🇺🇾", roleId: "1561413799112876052" },
    { code: "ZA", name: "África do Sul", flag: "🇿🇦", roleId: "1567326905072361483" },
    { code: "GB-ENG", name: "Inglaterra", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", roleId: "1561413808688205907" },
    { code: "GB-SCT", name: "Escócia", flag: "🏴󠁧󠁢󠁳󠁣󠁴󠁿", roleId: "1567299601298493513" },
] as const;

export type Nationality = (typeof NATIONALITIES)[number];
export const nationalityByCode = (code: string): Nationality | undefined => NATIONALITIES.find((country) => country.code === code);
export const nationalityLabel = (country: Nationality): string => `${country.flag} ${country.name}`;

export function sheetNationality(stats: unknown): Nationality | undefined {
    if (!stats || typeof stats !== "object" || Array.isArray(stats)) return undefined;
    const code = (stats as Record<string, unknown>).nationality;
    return typeof code === "string" ? nationalityByCode(code) : undefined;
}
