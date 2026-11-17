#!/usr/bin/env node
/**
 * Confere se a documentação (AGENTS.md + docs/topicos/*.md) continua coerente com o código.
 * Falha (exit 1) quando:
 *  1. um caminho/arquivo citado entre crases ou um link relativo deixou de existir;
 *  2. um slash command de src/commands não aparece como `/nome` no AGENTS.md, ou o total do mapa está errado;
 *  3. um módulo de src/ não é citado em nenhum tópico;
 *  4. um script do package.json ou um modelo do Prisma não é citado nos tópicos;
 *  5. um teste de tests/ não é citado em nenhum tópico (apenas aviso).
 * Uso: `npm run docs:check`. Corrija a documentação, não o script, salvo mudança real de convenção.
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
process.chdir(root);

const IGNORED_DIRS = new Set(["node_modules", "dist", ".git", ".rp-backups", "previews", "updates", ".agents", ".codex"]);
const docs = ["AGENTS.md", ...fs.readdirSync("docs/topicos").map((file) => `docs/topicos/${file}`)];
// No Windows o git entrega os arquivos com CRLF; no CI, com LF. As comparações abaixo assumem LF.
const text = new Map(docs.map((file) => [file, fs.readFileSync(file, "utf8").replace(/\r/g, "")]));
const allText = [...text.values()].join("\n");

const errors = [];
const warnings = [];

/** Todos os arquivos/pastas do repositório por nome base, para citações sem pasta (ex.: `engine.ts`). */
const byName = new Set();
function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        byName.add(entry.name);
        if (entry.isDirectory()) walk(path.join(dir, entry.name));
    }
}
walk(".");

function listFiles(dir, extension) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...listFiles(full, extension));
        else if (entry.name.endsWith(extension)) out.push(full.split(path.sep).join("/"));
    }
    return out;
}

/** Existência com maiúsculas/minúsculas exatas: o CI roda em Linux, o Windows não diferencia. */
function existsExact(target) {
    let current = ".";
    for (const segment of target.split(/[\\/]/)) {
        if (segment === "" || segment === ".") continue;
        if (segment === "..") {
            current = path.join(current, "..");
            continue;
        }
        let entries;
        try {
            entries = fs.readdirSync(current);
        } catch {
            return false;
        }
        if (!entries.includes(segment)) return false;
        current = path.join(current, segment);
    }
    return true;
}

/** Expande `prefixo_{a,b,c}` em prefixo_a, prefixo_b, prefixo_c. */
function expandBraces(token) {
    const match = token.match(/^(.*)\{([^}]+)\}(.*)$/);
    if (!match) return [token];
    return match[2].split(",").map((part) => `${match[1]}${part.trim()}${match[3]}`);
}

// 1. Referências existentes ---------------------------------------------------------------
const FILE_TOKEN = /\.(ts|cjs|mjs|md|json|app|yml|jpg|png)$/;
for (const [file, fullContent] of text) {
    // O bloco de regras do AGENTS.md é texto normativo (paridade com o .mdc), não inventário de caminhos.
    const content = file === "AGENTS.md" ? fullContent.slice(fullContent.indexOf("\n# Índice do projeto") + 1) : fullContent;
    for (const match of content.matchAll(/`([^`\s]+)`/g)) {
        const token = match[1].replace(/[.,;:]+$/, "");
        if (!FILE_TOKEN.test(token) && !token.endsWith("/")) continue;
        if (/[*<]|^https?:|^npm |^redis|^\.[a-z]+$/.test(token)) continue;
        if (token.startsWith(".") && !token.includes("/") && !fs.existsSync(token)) continue; // extensão solta, ex.: `.test.ts`
        for (const candidate of expandBraces(token)) {
            const clean = candidate.replace(/\/$/, "");
            if (IGNORED_DIRS.has(clean.split("/")[0])) continue; // pasta gerada ou local (dist/, node_modules/): não existe no CI
            const direct = ["", "src/", "tests/", "scripts/", "docs/", "assets/"].some((base) => existsExact(base + clean));
            const parts = clean.split("/");
            if (direct || parts.every((part) => byName.has(part))) continue;
            errors.push(`${file}: referência inexistente \`${candidate}\``);
        }
    }
    for (const match of content.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
        if (/^https?:/.test(match[1])) continue;
        if (!existsExact(path.join(path.dirname(file), match[1]))) errors.push(`${file}: link quebrado (${match[1]})`);
    }
}

// 2. Slash commands --------------------------------------------------------------------------
const commandNames = [];
for (const file of listFiles("src/commands", "Command.ts")) {
    const source = fs.readFileSync(file, "utf8");
    const match = source.match(/super\(\s*["'`]([^"'`]+)["'`]/);
    if (match) commandNames.push(match[1]);
}
const agents = text.get("AGENTS.md");
for (const name of commandNames) {
    if (!agents.includes(`\`/${name}\``) && !agents.includes(`/${name}\``) && !new RegExp(`\`[^\`]*\\/${name}[ \`]`).test(agents)) {
        if (!agents.includes(`/${name}`)) errors.push(`AGENTS.md: slash command /${name} não está no mapa de comandos`);
    }
}
const declared = agents.match(/Mapa de slash commands \((\d+)\)/);
if (!declared) errors.push("AGENTS.md: falta o título 'Mapa de slash commands (N)'");
else if (Number(declared[1]) !== commandNames.length)
    errors.push(`AGENTS.md: mapa diz ${declared[1]} slash commands, o código tem ${commandNames.length}`);

// 3. Módulos de src/ -------------------------------------------------------------------------
for (const file of listFiles("src", ".ts")) {
    const base = path.basename(file);
    if (file === "src/index.ts" || file.endsWith(".d.ts")) continue;
    if (file.startsWith("src/_tests/")) continue; // testes: a pasta é conferida abaixo, não cada arquivo
    if (!allText.includes(base) && !allText.includes(file) && !allText.includes(file.replace(/^src\//, ""))) {
        errors.push(`módulo sem documentação: ${file} (cite no mapa de arquivos do tópico correspondente)`);
    }
}

if (fs.existsSync("src/_tests") && !allText.includes("src/_tests")) errors.push("pasta src/_tests existe mas não é citada nos tópicos");

// 3b. Regras de IA: CLAUDE.md importa o AGENTS.md; o .mdc do Cursor espelha o bloco de regras ---
const claude = fs.existsSync("CLAUDE.md") ? fs.readFileSync("CLAUDE.md", "utf8") : "";
if (!/^@AGENTS\.md\s*$/m.test(claude)) errors.push("CLAUDE.md deve importar o AGENTS.md (linha `@AGENTS.md`)");
const mdcPath = ".cursor/rules/dreemy-engineering.mdc";
if (fs.existsSync(mdcPath)) {
    const normalize = (value) => value.replace(/\r/g, "").trim();
    const mdc = normalize(fs.readFileSync(mdcPath, "utf8"));
    const body = normalize(mdc.replace(/^---[\s\S]*?---/, ""));
    const marker = "\n---\n\n# Índice do projeto";
    const rules = normalize(agents.split(marker)[0]);
    if (!agents.includes(marker)) errors.push("AGENTS.md: falta a divisória `---` seguida de `# Índice do projeto` após o bloco de regras");
    else if (body !== rules) errors.push(`${mdcPath} divergiu do bloco de regras do AGENTS.md (mesmo texto, com o frontmatter alwaysApply)`);
    if (!/alwaysApply:\s*true/.test(mdc)) errors.push(`${mdcPath} sem \`alwaysApply: true\``);
} else errors.push(`${mdcPath} não existe`);

// 4. Scripts do package.json e modelos do Prisma ---------------------------------------------
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
for (const name of Object.keys(pkg.scripts)) {
    if (!allText.includes(`\`${name}\``) && !allText.includes(`npm run ${name}`) && !allText.includes(`npm ${name}`)) {
        errors.push(`script npm sem documentação: ${name} (docs/topicos/ambiente-deploy.md)`);
    }
}
const documentedModels = new Set();
for (const match of allText.matchAll(/`([a-z]+_[a-z_{},A-Z]*)`/g)) for (const name of expandBraces(match[1])) documentedModels.add(name);
// expande prefixo_{a,b} onde o prefixo já tem "_" no fim do nome base (dreemyrp_{sheets,...})
for (const match of allText.matchAll(/(dreemy[a-z]+)_\{([^}]+)\}/g))
    for (const part of match[2].split(",")) documentedModels.add(`${match[1]}_${part.trim()}`);
const schema = fs.readFileSync("prisma/schema.prisma", "utf8");
for (const match of schema.matchAll(/^model\s+(\w+)/gm)) {
    if (!documentedModels.has(match[1]) && !allText.includes(match[1])) errors.push(`modelo Prisma sem documentação: ${match[1]} (docs/topicos/arquitetura.md)`);
}

// 5. Testes (aviso) --------------------------------------------------------------------------
/** Aceita nomes exatos e padrões com `*` (ex.: `overview-*.test.ts`) citados entre crases. */
function patternToRegExp(pattern) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`);
}
const testPatterns = [...allText.matchAll(/`([\w*-]+\.test\.ts)`/g)].map((match) => patternToRegExp(match[1]));
for (const file of fs.readdirSync("tests")) {
    if (!file.endsWith(".test.ts")) continue;
    if (!testPatterns.some((pattern) => pattern.test(file)) && !allText.includes(file)) warnings.push(`teste não citado em nenhum tópico: tests/${file}`);
}

for (const warning of warnings) console.warn(`aviso: ${warning}`);
if (errors.length > 0) {
    for (const error of errors) console.error(`erro: ${error}`);
    console.error(`\ndocs:check falhou (${errors.length} problema(s)). Atualize AGENTS.md / docs/topicos/ junto com o código.`);
    process.exit(1);
}
console.log(`docs:check ok — ${commandNames.length} comandos, ${text.size} documentos, ${warnings.length} aviso(s).`);
