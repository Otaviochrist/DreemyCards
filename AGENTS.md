# AGENTS.md — Contexto do projeto para agentes de IA

> Bot de Discord com **dois sistemas entrelaçados**: (1) economia de cartas de futebol (DreemyCards) e (2) roleplay de futebol ao vivo (DreemyChampions).
> Idioma de usuário: **português (pt-BR)**. Este arquivo é o ponto de partida para qualquer IA trabalhar no repositório.
> Última atualização: 2026-10-02 (commit `27abfaf`).

---

## 1. Stack

| Camada | Tecnologia | Evidência |
| --- | --- | --- |
| Runtime | Node.js ≥ 24 (`.nvmrc` = 24) | `package.json` → `engines`, `.nvmrc` |
| Linguagem | TypeScript 5.9, `strict`, `noImplicitOverride`, target ES2023, **CommonJS** | `tsconfig.json` |
| Discord | discord.js v14 (slash commands, embeds, botões, modais, select menus, autocomplete) | `package.json`, `src/controllers/commandStructure.ts` |
| Banco | PostgreSQL via Prisma 6 (`prisma-client-js`) | `prisma/schema.prisma`, `src/controllers/databaseProvider.ts` |
| Imagens | `@napi-rs/canvas` (banner de ficha, imagem de campo do `/time`) | `src/ui/canvas.ts`, `src/ui/lineupImage.ts` |
| Testes | Jest 29 + ts-jest | `jest.config.js`, `tests/` |
| Lint/format | ESLint flat config (typescript-eslint + eslint-config-prettier), Prettier 3 | `eslint.config.mjs`, `.prettierrc.json` |
| PaaS | **SquareCloud** (manifest `squarecloud.app`: 128 MB, `BUILD=npm install && npm run build`, `START=npm start`, display name `DreemyChampionsRoleplay`) | `squarecloud.app` |
| CI | GitHub Actions (push em `main` + PR) | `.github/workflows/ci.yml` |

Não há monorepo, Docker, Kotlin/etc. Projeto single-package.

## 2. Ambiente (`.env`; template em `.env.example`)

- `DATABASE_URL` — Postgres (obrigatório)
- `DISCORD_TOKEN` (aceita `MAIN_TOKEN` como fallback) e `DISCORD_CLIENT_ID` — obrigatórios
- `DISCORD_GUILD_ID` — opcional; registra comandos por servidor em `npm run deploy` **e** habilita `/admin` e `/rp-admin`
- `ADMIN_GUILD_IDS` — opcional; outros servidores de staff (vírgula)
- `EMOJI_DENY` / `EMOJI_OK` / `EMOJI_ARROW` — emojis de aplicação `<:nome:id>`; sem eles usa Unicode

Intents: **apenas `Guilds`** (`src/index.ts`) — o bot não opera em DM nem lê membros.

## 3. Scripts (`package.json`)

| Script | O que faz |
| --- | --- |
| `npm run dev` | `tsx watch src/index.ts` (roda `.ts` direto) |
| `npm run build` | `prisma generate && tsc` → `dist/` |
| `npm start` | `node dist/index.js` |
| `npm run deploy` | re-registra os slash commands no Discord (rodar após mudar qualquer `buildCommand`) |
| `npm run prisma:push` | `prisma db push` — **o projeto não usa migrations**; schema novo exige db push no banco |
| `npm run seed:test-players` / `seed:test-match` | popula catálogo de teste (linha `fdc="1"`) e uma partida de teste |
| `npm test` / `npm run typecheck` / `npm run lint` / `npm run format:check` | os mesmos checks do CI |
| `npm run check` | typecheck + lint + test |

## 4. Estrutura

```
squarecloud.app            # manifest de deploy (PaaS)
.nvmrc                     # Node 24
prisma/schema.prisma       # todo o modelo de dados
src/
  index.ts                 # boot: conecta DB → client → catálogo → eventos → comandos → login
  client.ts                # DreemyClient (Client + prisma + slash_commands + catalog)
  deploy-commands.ts       # `npm run deploy` (PUT REST de comandos)
  events/
    interactionCreate.ts   # ÚNICO ponto de roteamento de interações
    clientReady.ts         # presença + log
  commands/
    admin/                 # /admin (painel da staff: embed + menu + modais)
    economy/               # /match, /money, /pack, /shop, /historico
    rp/                    # /ficha, /clube, /amistoso, /partida + comandos de bola
    utils/                 # /registrar, /time, /position, /elenco, /obter, /help
    (pastas com "_" são ignoradas pelo loader)
  controllers/
    commandStructure.ts    # classe-base Command
    collectorController.ts # collectButtons/collectSelect (botões persistentes com permissão)
    economyManager.ts      # buy/sell com transação Serializable
    matchController.ts     # chance de lance por habilidade (k=2,5)
    matchLock.ts           # 1 partida de cartas por vez por usuário
    matchHistory.ts        # /historico
    formationController.ts # escalação (Jogadores: p[2], ca, mc[3], gol, zag[4])
    playersManager.ts      # catálogo em memória (cards2client)
    packUi.ts / moneyUi.ts # visual de packs e de money (euroDots, PACK_RULE, looks)
    adminUi.ts / adminFlow.ts # painel /admin: embed+menu, modais por ação e confirmações
    helpUi.ts              # páginas do /help
    databaseProvider.ts    # PrismaClient singleton
  rp/
    types.ts / dice.ts / engine.ts / matchState.ts  # motor do jogo de bola (PvE e PvP)
    streetEngine.ts / streetMatch.ts / streetPlay.ts # amistoso de rua (PvP, lobby, times)
    live.ts / play.ts / store.ts                     # live lookup, execução de lances, persistência
    sheetUi.ts / sheetLook.ts                        # embed da ficha + aparência (banner/cor)
    templates.ts                                       # narração (scoreboard + linha do lance)
  config/
    economy.ts             # preços, packs, chances, cooldowns
    rp.ts                  # atributos, posições, mínimas, habilidades, constantes do RP
    serieA.ts              # os 20 clubes da Série A + autocomplete
  security/
    authorization.ts       # blacklist + guilds de admin
    rateLimit.ts           # cooldown em memória (time 10s, match 15s)
    audit.ts               # log de ações administrativas (dreemycards_audit)
  ui/
    theme.ts               # BRAND, COLORS, MESSAGES, replyError/replySceneError/replySuccess, formatMoney
    canvas.ts / lineupImage.ts / fichaBanner.ts  # geração de imagens
scripts/                   # seeds e squads de teste
tests/                     # 7 suites / 76 testes
brand/                     # conceitos de logo (SVG/PNG) — não afeta o código
docs/                      # documentações (inclui esta varredura)
```

## 5. Boot e fluxo de uma interação

1. `src/index.ts` → `connect()` (Prisma) → `new DreemyClient({intents: [Guilds]}, prisma)` → `cards2client` (carrega o catálogo de cartas em `client.catalog`) → `loadDiscordEvents("events")` → `loadDiscordCommands("commands")` → `login`.
2. Cada comando é uma **classe que estende `Command`** (`commandStructure.ts`): `super(name, description, memberPermissions?)`, implementa `buildCommand()` (monta o `SlashCommandBuilder`) e `handleExecution(client, interaction)`; opcional `handleAutocomplete`. `this.guildOnly()` restringe a servidores.
3. Comandos e eventos são carregados por **varredura de diretório** (`.ts` em dev, `.js` no build) — não há registro manual.
4. `events/interactionCreate.ts` roteia tudo:
   - **Autocomplete** → `command.handleAutocomplete`
   - **Slash command** → blacklist check → busca em `client.slash_commands` → cooldown (`COMMAND_COOLDOWNS_MS`) → `handleExecution`; erro vira `replyError` efêmero ("Ocorreu um erro ao executar este comando.")
   - **Botões**: `register:open` (modal de registro de time), `street:*` (amistoso de rua — `handleStreetComponent` exportado pelo `amistosoCommand.ts`), `ficha:look`, `money:look`, `admin:*` (confirmações do painel `/admin`)
   - **Modais**: `register:modal`, `ficha:look:modal`, `money:look:modal`, `admin:modal:*` (ações do painel `/admin`)
5. Componentes persistentes (botões/menu em mensagens) usam `collectorController.ts`: `allowedUserIds`, `customIds`, `time` (default 60s), guarda `busy` anti duplo-clique, `multiple`, `onEnd`.

## 6. Mapa de comandos

**Cartas/economia**
- `/registrar` — cria seu time (nome + sigla); sem time, quase nada funciona
- `/pack` — hub de packs; pagos: bronze €15M (3), prata €30M (3), ouro €50M (4), lendário €75M (5); diários: diário (grátis/24h), assinante (`premium`), booster (`booster`)
- `/obter` — 1 carta a cada 30 min (cooldown em `users.obterCooldown`); repetida → vende na hora
- `/shop` — `mostrar|comprar|vender` com autocomplete (nome ou ID); `SHOP_BLOCKED_NAMES` bloqueia compras específicas
- `/money` — saldo; aparência (cor + banner) configurável por usuário
- `/match @usuario` — partida de cartas PvP: desafio expira em 60s, 1 por vez por usuário, simulação de 90 min (tick 5s = 45s/minuto) com placar editado ao vivo
- `/historico` — últimos resultados
- `/position auto|set` / `/time` — escalação e campo (imagem via canvas)
- `/elenco` — coleção paginada com filtros

**Roleplay (futebol)**
- `/ficha criar|ver|treinar|redistribuir` — ficha com 14 atributos d12 (padrão 12, máx. 17 treinado), 3 slots treináveis, 1 habilidade, estrelas/fintas
- `/clube ver|assumir|convidar|aceitar|liberar|passar-dono` — clubes: só os 20 da Série A brasileira, 1 clube ativo por usuário, até 7 humanos
- `/amistoso desafiado constante` — **amistoso de rua (PvP, sem clube)**: desafio por botão → lobby com convites (UserSelectMenu) e "Pronto" dos capitães → live; vagas vazias viram NPC com a `constante` (0–5)
- `/partida iniciar|status` — inicia a partida agendada do seu clube (PvE vs NPC)
- Na bola: `/passe`, `/correr`, `/dominar`, `/drible`, `/cabeceio`, `/chute`, `/goleiro`, `/bola-parada`; defesa: `/defender` (desarme/bloqueio/carrinho, 3 min para reagir)
- (as ações de staff do RP viraram parte do painel `/admin`)

**Staff geral**: `/admin` — painel público (10 min) com menu de ações: blacklist, dinheiro, cartas, partidas (listar/remover/resetar), RP (agendar/wo/lesão/resetar ficha) e recarregar catálogo; inputs via modal, ações destrutivas pedem confirmação por botão
**Ajuda**: `/help` com menu de páginas (`helpUi.ts`)

## 7. Sistema 1 — Cartas (economia)

- **Catálogo**: linha única `dreemycards_players` com `fdc="1"`; arrays JSON por raridade + `all_players`; índices em memória em `client.catalog` (por ID, por nome normalizado — minúsculas, sem acento). Raridades: bronze, prata, ouro, especial, secreto.
- **Usuário** (`dreemycards_users`): `money` (**BigInt**), `elenco` (IDs de cartas), `jogadores` (JSON com a escalação congelada), `vantages` (JSON: `premium`/`booster`), cooldowns de pack diário (BigInt ms), `blacklist`.
- **Preços**: `PRICE_TABLE` em `config/economy.ts` por overall (60–99; abaixo de 60 = 0), separando compra/venda. Formatação `formatMoney` = pt-BR em EUR.
- **Compra/venda**: `economyManager.ts` usa `$transaction` com `Serializable`; conflito P2034 → `{ok:false, reason:"conflict"}` (o comando pede para tentar de novo). Vender remove a carta da escalação (`clearPlayerFromLineup`).
- **Match de cartas** (`matchCommand.ts` + `matchController.ts` + `matchLock.ts`): quem tem mais habilidade soma os pontos do time (`totalSkill`); chance do time 1 ter o lance = `skill^2.5` normalizada (floor 25%, cap 75%); eventos gol/falha/falta com placar editado a cada 5s; desfecho persistido em `dreemycards_matches`.

## 8. Sistema 2 — Roleplay de futebol

- **Ficha** (`dreemyrp_sheets`): 14 atributos d12 (12 → 17), `trained` (≤ 3 slots), `skillId` (14 habilidades, `RP_SKILLS`), `fintas` (2–4★ por rolagem d12 na criação), XP (2 por jogo, teto 6/dia), lesões, `stats` JSON (guarda também o "look": `bannerUrl` https + `embedColor`, editáveis pelo botão "Visual").
- **Clubes** (`dreemyrp_clubs` + `dreemyrp_members`): nome único (Série A), `ownerId`, `npcConst`; membros com `role` (owner/player) e `leftAt` (saída).
- **Partidas PvE**: staff agenda pelo painel `/admin` (ação "Agendar jogo") → `dreemyrp_fixtures` (status `open`) → dono do clube faz `/partida iniciar` → `dreemyrp_lives` (1 por fixture) com `state` JSON (`MatchState`).
- **Amistoso de rua (PvP)**: `dreemyrp_street_matches` (status `lobby` → `live` → `done`/`cancelled`); lobby com convites e botões `street:*`; `STREET_SIDE_MAX` vagas por lado, sobras = NPC; `liveForUser` faz o bridge: live de rua tem `liveId` prefixado (`isStreetLiveId`/`rawStreetId` em `streetMatch.ts`) e é persistida em `street_matches.state` em vez de `lives`.
- **Motor do jogo** (`engine.ts` + `matchState.ts` + `dice.ts` + `templates.ts`):
  - 21 ações ofensivas por tempo, setores 1–7 (chute válido em 5/6/7; colocado só no 5), kickoff no setor 4
  - rolagem = `d(dice)` + `bonus`; fora da posição perde 2 (piso 11); `npcDie(atk, const)` = `12 + const + (dieDoAtacante-12)/2`; bônus de habilidade por `skillBonus`
  - mínimos em `MINIMA`; bloqueio de passe, defesa de goleiro (`resolveGk`: empate = escanteio), duelos de drible com reroll de empate (teto 32, atacante vence)
  - W.O. após 24h sem ação ofensiva (`WO_MS`); lesão pós-jogo (8%, `INJURY_TABLE`); fitness ao entrar (`applyFitnessOnJoin`)
  - narração: `narrate()` = `**placar** · T1 x/21 · setor n/7 · posse ...` + linha do lance
- **Defesa PvP**: o defensor humano do setor é escolhido por `streetDefenderFor` (goleiro para chutes; senão melhor posição no setor); tem 3 min (`STREET_REACTION_MS`) para `/defender`; se expirar, botão "Rolar no lugar" para o time e rolagem automática (+2 min, `STREET_AUTO_MS`) — **timers em memória**, mas `settleIfOverdue` re-resolve em todo comando subsequente.

## 9. Modelo de dados (Prisma → `prisma/schema.prisma`)

- `dreemycards_utils`, `dreemycards_players` (catálogo), `dreemycards_users`, `dreemycards_buttons`, `dreemycards_selectMenu`, `dreemycards_matches`, `dreemycards_audit`
- `dreemyrp_sheets`, `dreemyrp_clubs`, `dreemyrp_members`, `dreemyrp_invites`, `dreemyrp_fixtures`, `dreemyrp_lives`, `dreemyrp_street_matches`
- Prefixos: `dreemycards_*` = cartas/economia; `dreemyrp_*` = roleplay.
- JSON flexível em: `jogadores`, `vantages`, `functionalities` (look do money), `dice`, `stats` (look da ficha), `state` (partidas e amistosos), `details` (audit).

## 10. Convenções

- **Prettier**: 4 espaços, `printWidth` 140, aspas duplas, trailing comma. `prisma/` e `assets/` ficam fora.
- **⚠️ CRLF local × CI**: com `core.autocrlf=true` (Windows), o `npm run format:check` local acusa ~80 arquivos só por fim de linha (Prettier quer LF; o checkout do Windows escreve CRLF). No CI (Linux, LF) passa. **Não "corrija" o repositório rodando `prettier --write` por causa disso** — não há mudança de conteúdo (git enxerga o conteúdo idêntico após normalização).
- **Textos**: todas as mensagens de usuário em pt-BR; erros de cena usam `replySceneError` (embed vermelho com "comando: `/...`") ou `replyError` (efêmero com ❌).
- **Dinheiro**: sempre `BigInt` em banco/cálculo; `formatMoney` só para exibição.
- **JSON do Prisma**: casts `as unknown as InputJsonValue`.
- **Imports** relativos (sem alias); comandos em `commands/<grupo>/<nome>Command.ts` (PascalCase + sufixo `Command`); eventos como classe com `execute()`; arquivos/pastas com `_` prefixo são ignorados pelos loaders.
- **`replyError`/`replySuccess`/`replySceneError`** tratam deferred/replied — use-os em vez de `interaction.reply` manual para erros.
- Cores de embed: `COLORS` (`theme.ts`); raridades: `RARITY_COLORS`.

## 11. Segurança

- Blacklist (`users.blacklist`) bloqueia todos os comandos (check no `interactionCreate` e no collector).
- `/admin`: somente em guild de staff (`DISCORD_GUILD_ID` + `ADMIN_GUILD_IDS`) **e** com permissão Administrator (`isAdminInteraction`, aceita comandos, botões, selects e modais).
- Anti-spam em memória (`rateLimit.ts`): `/time` 10s, `/match` 15s; `resetCooldown` quando o comando falha cedo.
- Ações administrativas passam por `audit()` → `dreemycards_audit` (falha de gravação não bloqueia a ação).
- Banner da ficha: apenas URL `https` (`parseBannerUrl`).
- Nenhum segredo em código; `allowedMentions` global vazio (sem pings por menção).

## 12. Testes e CI

- Jest com ts-jest (`tsconfig.test.json`); `tests/` = 7 suites / 76 testes: `rp-engine`, `street-engine`, `matchController`, `economy`, `formation`, `players`, `security`.
- Motor é **puro**: funções recebem `random: () => number` para testes determinísticos.
- CI (`.github/workflows/ci.yml`): `npm ci` → `prisma generate` → `typecheck` → `lint` → `format:check` → `test`.

## 13. Deploy (produção)

- **SquareCloud** (`squarecloud.app`): build `npm install && npm run build`, start `npm start`, 128 MB.
- Fluxo após mudanças: `git pull` → (se mudou o schema) `npx prisma db push` → `npm run build` → reiniciar → (se mudou assinatura de comando) `npm run deploy`.

## 14. Cuidados antes de mexer

- **Alta churn** (last 90d): `commands/economy/matchCommand.ts` (12×), `controllers/packUi.ts` (6×), `events/interactionCreate.ts`, `controllers/collectorController.ts`, `commands/utils/positionCommand.ts` (5× cada).
- **Estado em memória**: cooldowns (`rateLimit.ts`) e timers do amistoso de rua (`streetPlay.ts`) — reinício do bot perde; `settleIfOverdue` cobre lances vencidos no próximo comando.
- **Sem migrations**: toda mudança de schema exige `prisma db push` no banco de produção.
- **Catálogo em uma linha** (`fdc="1"`): scripts de seed upsertam nela; o painel `/admin` ("Recarregar catálogo") recarrega o `client.catalog`.
- Coesão de partida: "uma partida por vez" vale para match de cartas (`matchLock`) e para o RP (`busyElsewhere` nos street matches).
- `package.json` aponta o repo `flaxeeydeveloper/DreemyCards`, mas o remote atual é `Otaviochrist/DreemyCards` — projeto de colaboração (ajuda lista os dois: flaxeey + christ).

## 15. Referências (evidência)

- Boot/fluxo: `src/index.ts`, `src/client.ts`, `src/events/interactionCreate.ts`
- Comandos base: `src/controllers/commandStructure.ts`, `src/controllers/collectorController.ts`
- Economia: `src/config/economy.ts`, `src/controllers/economyManager.ts`, `src/commands/economy/matchCommand.ts`, `src/controllers/formationController.ts`, `src/controllers/playersManager.ts`
- RP: `src/config/rp.ts`, `src/config/serieA.ts`, `src/rp/engine.ts`, `src/rp/matchState.ts`, `src/rp/dice.ts`, `src/rp/streetEngine.ts`, `src/rp/streetMatch.ts`, `src/rp/streetPlay.ts`, `src/rp/store.ts`, `src/rp/sheetUi.ts`, `src/rp/sheetLook.ts`, `src/commands/rp/amistosoCommand.ts`, `src/commands/rp/clubeCommand.ts`, `src/commands/rp/partidaCommand.ts`, `src/commands/rp/rpAdminCommand.ts`
- UI/tema: `src/ui/theme.ts`, `src/controllers/packUi.ts`, `src/controllers/moneyUi.ts`, `src/controllers/helpUi.ts`
- Segurança: `src/security/authorization.ts`, `src/security/rateLimit.ts`, `src/security/audit.ts`
- Dados: `prisma/schema.prisma`
- Tooling/CI: `package.json`, `tsconfig.json`, `eslint.config.mjs`, `.prettierrc.json`, `jest.config.js`, `.github/workflows/ci.yml`, `squarecloud.app`, `.env.example`
