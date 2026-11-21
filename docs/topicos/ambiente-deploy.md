# Ambiente, scripts, testes/CI, deploy e higiene do repositório

> Leia antes de: configurar `.env`, rodar/rodar testes, publicar (build/deploy/schema), mexer em `scripts/`, CI ou manifesto do host.

## Stack

Node ≥ 24 (`.nvmrc` = 24; `build`/`start` recusam menos que isso via `scripts/require-node24.cjs`) · TypeScript 5.9 `strict`, target ES2023, **CommonJS** · discord.js v14 · Prisma 6 (PostgreSQL, `prisma-client-js`) · `@napi-rs/canvas` · ioredis (opcional) · Jest 30 + ts-jest (`tsconfig.test.json`) · ESLint flat config + Prettier 3 · GitHub Actions. Projeto single-package (sem monorepo/Docker).

## Variáveis de ambiente (`.env`; modelo em `.env.example`)

| Variável | Uso |
| --- | --- |
| `DATABASE_URL` | Postgres, obrigatório em runtime |
| `DATABASE_DIRECT_URL` | opcional; endpoint direto para `prisma:push`/verificações (em Neon, `-pooler` é removido automaticamente) |
| `DISCORD_TOKEN` (ou `MAIN_TOKEN`) | obrigatório em runtime e deploy |
| `DISCORD_CLIENT_ID` | obrigatório para `npm run deploy` (numérico) |
| `DISCORD_GUILD_ID` | habilita `/admin`; com ele o deploy registra por servidor (neste e em todos em que o bot está); sem ele, registro global |
| `ADMIN_GUILD_IDS` | outros servidores de staff (vírgula) |
| `REDIS_URL` | opcional (`redis://`/`rediss://`); rate limit compartilhado, com fallback em memória |
| `EMOJI_DENY` / `EMOJI_OK` / `EMOJI_ARROW` | emojis `<:nome:id>`; sem eles usa Unicode |

Validação: `src/security/env.ts`.

## Scripts (`package.json`)

| Script | Função |
| --- | --- |
| `dev` | `tsx watch src/index.ts` |
| `build` | Node 24 + `prisma generate` + `scripts/clean-dist.cjs` (remove JS obsoleto sem fonte) + `tsc` → `dist/` |
| `start` | Node 24 + `node dist/index.js` |
| `deploy` | `tsx src/deploy-commands.ts` — rodar após mudar nome/subcomando/opção de slash command |
| `prisma:push` | `scripts/prisma-push.cjs` (**sem migrations**; `db push`; usa `DATABASE_DIRECT_URL`) |
| `prisma:generate` | `prisma generate` |
| `check` | `typecheck` + `lint` + `docs:check` + `test` (o CI roda os mesmos, mais `format:check`) |
| `docs:check` | `scripts/check-docs.cjs`: confere se AGENTS.md e `docs/topicos/` batem com o código (caminhos citados, slash commands, módulos de `src/`, scripts npm, modelos Prisma; testes só avisam) |
| `typecheck` / `lint` / `format` / `format:check` / `test` | verificações isoladas |
| `economy:initialize` / `verify:economy` | ver [economia-clubes.md](economia-clubes.md) |
| `competitions:prepare` / `competitions:prepare-wizard` / `verify:competition-workflow` | ver [competicoes.md](competicoes.md) |
| `seed:test-players` / `seed:test-match` | catálogo de teste (linha `fdc="1"`) e partida de teste |

Outros em `scripts/`: `career-preview.ts`, `list-active-rp.cjs` (lista jogos ativos, não altera dados), `check-rp-mentions.cjs`, `retry-overview.cjs`, `preview-overview.ts`, `build-club-banners.cjs`, `test-squads.ts`.

## Testes e CI

Jest com ts-jest; **a fonte do total de suítes/testes é a saída de `npm run check`** (não registre contagens aqui — ficam velhas). Motor é puro: funções recebem `random: () => number`. Fixtures em `tests/fixtures.ts` e `tests/helpers/`. Sem teste contra PostgreSQL real (concorrência é simulada; `verify:economy` usa schema temporário). Mapa teste→tópico: seção "Testes" de cada arquivo em `docs/topicos/`.

O `format:check` do CI roda com fim de linha LF: um arquivo fora do padrão do Prettier derruba o CI **e impede os passos seguintes** (`docs:check`, `test`). Para conferir localmente no Windows sem o falso positivo de CRLF: `git -c core.autocrlf=false archive HEAD src tests .prettierrc.json .prettierignore | tar -x -C <pasta-temporária>` e rode `prettier --check src tests` lá.

CI (`.github/workflows/ci.yml`, push em `main` + PR): `npm ci` → `prisma generate` → `typecheck` → `lint` → `format:check` → `docs:check` → `test`.

**Armadilha de testes com relógio falso**: `jest.clearAllTimers()` rebobina o relógio do Jest para a data real da instalação e ignora `setSystemTime`. Para simular reinício do processo sem perder a data simulada, guarde `Date.now()` antes, limpe os timers e restaure (`jest.useFakeTimers(); jest.setSystemTime(antes)`), como em `tests/rp-lifecycle.test.ts` (cenário "falha da resposta Discord → ataque preservado"). Esse teste chegou a falhar em 2026-11-16 por depender da data real; já corrigido na `main`. Outros testes que chamam `clearAllTimers` (`bot-delivery`, `rp-narrated-flow`, `rp-pve-friendly`, `rp-street-flow`) devem seguir o mesmo cuidado se passarem a depender de datas.

## Deploy

- Host: SquareCloud. Manifesto **`squarecloud.app`** (rastreado): `DISPLAY_NAME=DreemyChampionsRoleplay`, `MAIN=./dist/index.js`, **`MEMORY=1024`** (1 GB, confirmado pelo dono em 2026-11-16 e já no repositório desde A-03), `VERSION=24`, `BUILD=npm ci && npm run build`, `START=npm start`. Mínimo medido: **512 MB** — com 128 MB a primeira renderização de imagem encerra o processo. Conferir no painel do host que a instância implantada usa 1 GB. Referências a 128 MB em documentos históricos estão superadas.
- Fluxo: `git pull` → (schema mudou) `npm run prisma:push` no ambiente com o `DATABASE_URL` correto → `npm run build` → reiniciar → `npm run deploy` (se slash command mudou). Menus internos de `/ficha`/`/clube` não exigem novo `deploy`. Schema novo **antes** do código novo que o usa (P2021/P2022 se faltar).
- Estado de ativação por entrega fica no "Registro datado" de cada tópico.

## Cuidados e higiene

- Alta churn (90 dias até 2026-10-09): `commands/economy/matchCommand.ts`, `commands/rp/partidaCommand.ts`, `rp/sheetUi.ts`, `controllers/helpUi.ts`, `events/interactionCreate.ts`.
- Rate limit e timers do amistoso são por processo (reinício zera); `settleIfOverdue` cobre lances vencidos.
- O Jest roda `tests/` **e** `src/_tests/` (`jest.config.js`, `roots`); `src/_tests/` entra no `typecheck` de testes (`tsconfig.test.json` inclui `src/**`) e é excluído do build de produção (`tsconfig.json`).
- Documentos de apoio: `README.md` (instalação, comandos, estrutura — para humanos), `docs/auditoria-beta/` e `plan/` (ver [confiabilidade.md](confiabilidade.md)), `docs/*.md` e `docs/rp/*.md` (entregas pontuais, **históricas**). A pasta antiga de instantâneo do codebase foi removida em 2026-11-20 (está no histórico do git).
- Higiene (2026-11-16): `bot.log` e as estatísticas de sessão de ferramenta em `.github/context-mode` saíram do versionamento e estão no `.gitignore`. Não tinham segredo; o `bot.log` expunha caminhos do servidor e continua no histórico antigo do git. **Cuidado no primeiro `git pull` depois disso**: o git apaga esses arquivos da pasta onde o pull roda. Se o `bot.log` de lá estiver modificado (bot iniciado com a saída redirecionada para ele), o pull para com "Your local changes would be overwritten"; copie o log se quiser guardá-lo, rode `git checkout -- bot.log` e repita o pull. Depois disso o arquivo é ignorado e pode ser recriado à vontade. `.rp-backups/` (backups dos instaladores antigos) foi removida do versionamento em 2026-11-20; segue ignorada e está no histórico do git. Instaladores `.cjs` descritos em `docs/atualizacao-base-36bc700.md` e `docs/correcoes-auditoria.md` já foram aplicados e não são procedimento atual.
- Regras de IA: `AGENTS.md` (fonte), `CLAUDE.md` (importa o AGENTS.md) e `.cursor/rules/dreemy-engineering.mdc` (cópia das regras de engenharia com `alwaysApply: true`). O `docs:check` confere que o `.mdc` não divergiu do bloco de regras do AGENTS.md.
