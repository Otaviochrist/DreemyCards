# AGENTS.md — Contexto do projeto para agentes de IA

> Bot de Discord com **dois sistemas entrelaçados**: (1) economia de cartas de futebol (DreemyCards) e (2) roleplay de futebol ao vivo (DreemyChampions).
> Idioma de usuário: **português (pt-BR)**. Este arquivo é o ponto de partida para qualquer IA trabalhar no repositório.
> Última revisão: 2026-11-05 — refatoração em camadas (serviços de ficha, clube e competição), resiliência do router e blindagem dos JSON do Prisma (seção "Refatoração de arquitetura"). As seções de histórico abaixo registram checkpoints antigos; o inventário atual está nas seções 3, 6 e 12.

---

## 1. Stack

| Camada                 | Tecnologia                                                                                                                                            | Evidência                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Runtime                | Node.js ≥ 24 (`.nvmrc` = 24)                                                                                                                          | `package.json` → `engines`, `.nvmrc`                          |
| Linguagem              | TypeScript 5.9, `strict`, `noImplicitOverride`, target ES2023, **CommonJS**                                                                           | `tsconfig.json`                                               |
| Discord                | discord.js v14 (slash commands, embeds, botões, modais, select menus, autocomplete)                                                                   | `package.json`, `src/controllers/commandStructure.ts`         |
| Banco                  | PostgreSQL via Prisma 6 (`prisma-client-js`)                                                                                                          | `prisma/schema.prisma`, `src/controllers/databaseProvider.ts` |
| Imagens                | `@napi-rs/canvas` (banner de ficha, imagem de campo do `/time`)                                                                                       | `src/ui/canvas.ts`, `src/ui/lineupImage.ts`                   |
| Testes                 | Jest 30 + ts-jest                                                                                                                                     | `package.json`, `jest.config.js`, `tests/`                    |
| Rate limit distribuído | Redis opcional via ioredis; fallback em memória                                                                                                       | `src/security/rateLimit.redis.ts`, `src/security/env.ts`      |
| Lint/format            | ESLint flat config (typescript-eslint + eslint-config-prettier), Prettier 3                                                                           | `eslint.config.mjs`, `.prettierrc.json`                       |
| PaaS | SquareCloud ou outro host Node 24. Confirmar memória e comandos no manifesto do repositório efetivamente implantado; este snapshot não contém `squarecloud.app`. Meta discutida: 1 GB, sem capacidade máxima garantida. | Configuração da instalação de produção |
| CI                     | GitHub Actions (push em `main` + PR)                                                                                                                  | `.github/workflows/ci.yml`                                    |

Não há monorepo, Docker, Kotlin/etc. Projeto single-package.

## 2. Ambiente (`.env`; template em `.env.example`)

- `DATABASE_URL` — Postgres (obrigatório em runtime)
- `DATABASE_DIRECT_URL` — opcional; endpoint direto para operações de schema/verificação, utilizado por `scripts/prisma-push.cjs`
- `DISCORD_TOKEN` (aceita `MAIN_TOKEN` como fallback) — obrigatório em runtime
- `DISCORD_CLIENT_ID` — obrigatório para `npm run deploy`
- `DISCORD_GUILD_ID` — opcional; habilita `/admin`. `npm run deploy` registra os comandos em **todos** os servidores em que o bot está (com `DISCORD_GUILD_ID`, esse servidor entra mesmo se a lista falhar); sem guild, o registro é global
- `ADMIN_GUILD_IDS` — opcional; outros servidores de staff (vírgula)
- `REDIS_URL` — opcional (`redis://` ou `rediss://`); usa Redis para rate limits. Sem Redis, o controle volta para memória local.
- `EMOJI_DENY` / `EMOJI_OK` / `EMOJI_ARROW` — emojis de aplicação `<:nome:id>`; sem eles usa Unicode

`src/security/env.ts` valida `REDIS_URL`, documentada em `.env.example` (A-12). O comentário em `src/config/economy.ts` ainda descreve os cooldowns como apenas em memória.

Intents: **apenas `Guilds`** (`src/index.ts`) — o bot não opera em DM. A nacionalidade consulta membros pela API REST e requer Server Members Intent no Portal.

## 3. Scripts (`package.json`)

| Script                                                                     | O que faz                                                                                                                                           |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                              | `tsx watch src/index.ts` (roda `.ts` direto)                                                                                                        |
| `npm run build`                                                            | Exige Node ≥ 24 (`scripts/require-node24.cjs`) + Prisma generate + remover JS obsoleto sem fonte + tsc → `dist/`                                    |
| `npm start`                                                                | `node scripts/require-node24.cjs && node dist/index.js` |
| `npm run deploy`                                                           | re-registra os slash commands no Discord (rodar após mudar qualquer `buildCommand`)                                                                 |
| `npm run prisma:push`                                                      | `node scripts/prisma-push.cjs` (usa Prisma db push; endpoint direto no Neon) — **o projeto não usa migrations**; schema novo exige db push no banco |
| `npm run seed:test-players` / `seed:test-match`                            | popula catálogo de teste (linha `fdc="1"`) e uma partida de teste                                                                                   |
| `npm test` / `npm run typecheck` / `npm run lint` / `npm run format:check` | os mesmos checks do CI                                                                                                                              |
| `npm run check`                                                            | typecheck + lint + test                                                                                                                             |
| `npm run economy:initialize`                                               | inicializa carteiras e orçamentos uma vez; não concede novamente o bônus                                                                            |
| `npm run verify:economy`                                                   | integração em schema Postgres temporário isolado, descartado ao terminar                                                                            |

## 4. Estrutura

```
squarecloud.app            # manifest de deploy (PaaS)
.nvmrc                     # Node 24
prisma/schema.prisma       # todo o modelo de dados
src/
  index.ts                 # boot: conecta DB → inicializa economia → client → catálogo → eventos → comandos → login
  client.ts                # DreemyClient (Client + prisma + slash_commands + catalog)
  deploy-commands.ts       # `npm run deploy` (PUT REST de comandos)
  events/
    interactionCreate.ts   # ÚNICO ponto de roteamento de interações
    clientReady.ts         # presença + log
  commands/
    admin/                 # /admin efêmero (painel da staff: embed + menu + modais)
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
    packUi.ts / moneyUi.ts # visual de packs e de money (moneyDots, PACK_RULE, looks)
    adminUi.ts / adminFlow.ts # painel /admin: embed+menu, modais por ação e confirmações
    helpUi.ts              # páginas do /help
    databaseProvider.ts    # PrismaClient singleton
  economy/                 # wallet.ts (carteira/ledger), clubs.ts (contratos/folha), payroll.ts (scheduler)
  components/              # handlers do botão/modal de registro
  rp/
    types.ts / dice.ts / engine.ts / matchState.ts  # motor do jogo de bola
    fichaHub.ts            # opções do menu da ficha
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
    rateLimit.redis.ts     # rate limit Redis opcional, fallback em memória
    rateLimit.ts           # libera cooldowns locais em falhas de /time e /match
    env.ts                 # validação do ambiente
    audit.ts               # log de ações administrativas (dreemycards_audit)
  functions/               # logger e paginação
  ui/
    theme.ts               # BRAND, COLORS, MESSAGES, replyError/replySceneError/replySuccess, formatMoney
    canvas.ts / lineupImage.ts / fichaBanner.ts  # geração de imagens; o painel da ficha usa asset próprio
scripts/                   # seeds e squads de teste
tests/                     # suítes Jest; consulte npm test e a seção12 para o inventário atual
brand/                     # conceitos de logo (SVG/PNG) — não afeta o código
docs/                      # documentação; docs/codebase/ tem mapas detalhados
```

## 5. Boot e fluxo de uma interação

1. `src/index.ts` → `connect()` (Prisma) → `initializeWallets`/`initializeClubs` → `new DreemyClient({intents: [Guilds]}, prisma)` → `cards2client` (carrega o catálogo de cartas em `client.catalog`) → `loadDiscordEvents("events")` → `loadDiscordCommands("commands")` → `login`.
2. Cada comando é uma **classe que estende `Command`** (`commandStructure.ts`): `super(name, description, memberPermissions?)`, implementa `buildCommand()` (monta o `SlashCommandBuilder`) e `handleExecution(client, interaction)`; opcional `handleAutocomplete`. `this.guildOnly()` restringe a servidores.
3. Comandos e eventos são carregados por **varredura de diretório** (`.ts` em dev, `.js` no build) — não há registro manual.
4. `events/interactionCreate.ts` roteia tudo:
    - **Autocomplete** → `command.handleAutocomplete`
    - **Slash command** → blacklist check → busca em `client.slash_commands` → cooldown (`COMMAND_COOLDOWNS_MS`, Redis opcional com fallback em memória) → `handleExecution`; erro vira `replyError` efêmero ("Ocorreu um erro ao executar este comando.")
    - **Botões**: `register:open` (modal de registro de time), `street:*` (amistoso de rua — `handleStreetComponent` exportado pelo `amistosoCommand.ts`), `ficha:look`, `money:look`, `admin:*` (confirmações do painel `/admin`)
    - **Modais**: `register:modal`, `ficha:look:modal`, `money:look:modal`, `admin:modal:*` (ações do painel `/admin`)
5. Componentes persistentes (botões/menu em mensagens) usam `collectorController.ts`: `allowedUserIds`, `customIds`, `time` (default 60s), guarda `busy` anti duplo-clique, `multiple`, `onEnd`.

## 6. Mapa de comandos

**Cartas/economia**

- `/registrar` — cria seu time (nome + sigla); sem time, quase nada funciona
- `/pack` — hub de packs; pagos: bronze R$3 mil (3), prata R$6 mil (3), ouro R$10 mil (4), lendário R$15 mil (5); diário grátis (3 cartas/24h)
- `/obter` — 1 carta a cada 1 hora (cooldown em `users.obterCooldown`); repetida → vende na hora
- `/shop` — `mostrar|comprar|vender` com autocomplete (nome ou ID); `SHOP_BLOCKED_NAMES` bloqueia compras específicas
- `/money` — saldo; aparência (cor + banner) configurável por usuário
- `/match @usuario` — partida de cartas PvP: desafio expira em 60s, 1 por vez por usuário, simulação de 90 min (tick 5s = 45s/minuto) com placar editado ao vivo
- `/historico` — últimos resultados
- `/position auto|set` / `/time` — escalação e campo (imagem via canvas)
- `/elenco` — coleção paginada com filtros

**Roleplay (futebol)**

- `/ficha` — painel interativo; menu com **Ver ficha**, **Carreira** (estatísticas oficiais, própria ou de outro jogador), **Atribuir treino** (gasta 5 XP para subir +1 em um atributo), **Treinar** (1 uso por dia: +1 XP em 197/200, +0 em 1/200, +2 em 1/200, lesão de 1 jogo em 1/200) e **Redistribuir**. Cada partida oficial concede 1 XP sem teto diário. Ficha com atributos d12 (padrão 12, máx. 17 treinado), 3 slots treináveis, 1 habilidade e fintas
- `/clube` — painel único, **sem subcomandos** (registrar de novo com `npm run deploy`): embed "Central de gerenciamento" com banner `assets/club-hub-banner.jpg` e menu. Ações: **Clube e elenco** (público, banner e cor do clube), **Assumir clube** (prévia efêmera com banner, menu para trocar e botão confirmar), **Financeiro** (efêmero; staff escolhe o clube), **Propostas** (lista efêmera com botões aceitar/recusar), **Contratar ou renovar**, **Propor transferência**, **Liberar jogador**, **Sair do clube** (confirmação) e **Transferir gestão**. Formulários via modal (UserSelect e valores em texto). Só os 20 da Série A, 1 clube ativo por usuário, até 7 humanos. Menu vale 10 min e só para quem abriu
- `/amistoso desafiado constante` — **amistoso de rua (PvP, sem clube)**: desafio por botão → lobby com convites (UserSelectMenu) e "Pronto" dos capitães → live; vagas vazias viram NPC com a `constante` (0–5)
- `/partida iniciar|status` — inicia a partida agendada do seu clube (PvE vs NPC)
- Na bola: `/passe`, `/correr`, `/dominar`, `/drible`, `/cabeceio`, `/chute`, `/goleiro`, `/bola-parada`; defesa: `/defender` (desarme/bloqueio/carrinho, 3 min para reagir)
- (as ações de staff do RP viraram parte do painel `/admin`)

**Staff geral**: `/admin` — painel efêmero (10 min) com menu de ações: blacklist, dinheiro, cartas, partidas (listar/remover/resetar), RP (agendar/wo/lesão/resetar ficha) e recarregar catálogo; inputs via modal, ações destrutivas pedem confirmação por botão
**Ajuda**: `/help` com menu de páginas (`helpUi.ts`)

## 7. Sistema 1 — Cartas (economia)

- **Catálogo**: linha única `dreemycards_players` com `fdc="1"`; arrays JSON por raridade + `all_players`; índices em memória em `client.catalog` (por ID, por nome normalizado — minúsculas, sem acento). Raridades: bronze, prata, ouro, especial, secreto.
- **Usuário** (`dreemycards_users`): `money` (**legado arquivado; não gastar nem atualizar**), `elenco` (IDs de cartas), `jogadores` (JSON com a escalação congelada), `vantages` (JSON: `premium`/`booster`), cooldowns de pack diário (BigInt ms), `blacklist`.
- **Preços**: `PRICE_TABLE` em `config/economy.ts` por overall (60–99; abaixo de 60 = 0), separando compra/venda. Formatação `formatMoney` = pt-BR em BRL (reais inteiros).
- **Compra/venda**: `economyManager.ts` usa `$transaction` com `Serializable`; conflito P2034 → `{ok:false, reason:"conflict"}` (o comando pede para tentar de novo). Vender remove a carta da escalação (`clearPlayerFromLineup`).
- **Match de cartas** (`matchCommand.ts` + `matchController.ts` + `matchLock.ts`): quem tem mais habilidade soma os pontos do time (`totalSkill`); chance do time 1 ter o lance = `skill^2.5` normalizada (floor 25%, cap 75%); eventos gol/falha/falta com placar editado a cada 5s; desfecho persistido em `dreemycards_matches`.

## 8. Sistema 2 — Roleplay de futebol

- **Ficha** (`dreemyrp_sheets`): atributos d12 (12 → 17), `trained` (≤ 3 slots), `skillId` (`RP_SKILLS`), `fintas` (2★ em 1–4, 3★ em 5–8, 4★ em 9–11 e 5★ em 12 no d12 de criação ou reset), XP de partidas (+1 por jogo oficial, sem teto diário) e XP de treino (1 uso por dia: +1 XP em 197/200, +0 em 1/200, +2 em 1/200, ou +1 jogo de lesão em 1/200); cada aumento de dado custa 5 XP e preserva o excedente. Inclui lesões e `stats` JSON (guarda também o "look": `bannerUrl` https + `embedColor`, editáveis pelo botão "Visual"). `dailyTrainingDay` guarda o último dia treinado.
- **Clubes** (`dreemyrp_clubs` + `dreemyrp_members`): nome único (Série A), `ownerId`, `npcConst`; membros com `role` (owner/player) e `leftAt` (saída).
- **Partidas PvE atuais:** staff agenda pelo painel `/admin` → dono inicia `/partida iniciar` → motor compartilhado em `dreemyrp_street_matches`, com ponte de compatibilidade em `dreemyrp_lives`. Jogos legados existentes mantêm controle de revisão no saveMatch; não salvar snapshots antigos sem comparar a revisão original.
- **Amistoso de rua (PvP)**: `dreemyrp_street_matches` (status `lobby` → `live` → `done`/`cancelled`); lobby com convites e botões `street:*`; `STREET_SIDE_MAX` vagas por lado, sobras = NPC; `liveForUser` faz o bridge: live de rua tem `liveId` prefixado (`isStreetLiveId`/`rawStreetId` em `streetMatch.ts`) e é persistida em `street_matches.state` em vez de `lives`.
- **Motor do jogo** (`engine.ts` + `matchState.ts` + `dice.ts` + `templates.ts`):
    - 21 ações ofensivas por tempo, setores 1–7 (chute válido em 5/6/7; colocado só no 5), kickoff no setor 4
    - rolagem = `d(dice)` + `bonus`; fora da posição perde 2 (piso 11); `npcDie(atk, const)` = `12 + const + (dieDoAtacante-12)/2`; bônus de habilidade por `skillBonus`
    - mínimos em `MINIMA`; bloqueio de passe, defesa de goleiro (`resolveGk`: empate = escanteio), duelos de drible com reroll de empate (teto 32, atacante vence)
    - W.O. após 24h sem ação ofensiva (`WO_MS`); lesão pós-jogo (8%, `INJURY_TABLE`); fitness ao entrar (`applyFitnessOnJoin`)
    - narração: `narrate()` = `**placar** · T1 x/21 · setor n/7 · posse ...` + linha do lance
- **Defesa PvP**: o defensor humano do setor é escolhido por `streetDefenderFor` (goleiro para chutes; senão melhor posição no setor); tem 3 min (`STREET_REACTION_MS`) para `/defender`; se expirar, botão "Rolar no lugar" para o time. O resultado aguarda clique humano, sem resolução automática da oposição humana. Timers em memória e worker recuperam o aviso após reinício.

## 9. Modelo de dados (Prisma → `prisma/schema.prisma`)

- `dreemycards_utils`, `dreemycards_players` (catálogo), `dreemycards_users`, `dreemycards_buttons`, `dreemycards_selectMenu`, `dreemycards_matches`, `dreemycards_audit`
- `dreemyrp_sheets` (inclui `dailyTrainingDay`), `dreemyrp_role_sync` (fila de cargos), `dreemyrp_clubs`, `dreemyrp_members`, `dreemyrp_invites`, `dreemyrp_fixtures`, `dreemyrp_lives`, `dreemyrp_street_matches`
- Prefixos: `dreemycards_*` = cartas/legado; `dreemyeconomy_*` = carteiras/finanças; `dreemyrp_*` = roleplay; `dreemycompetitions_*` = competições (ver seção17).
- JSON flexível em: `jogadores`, `vantages`, `functionalities` (look do money), `dice`, `stats` (look da ficha), `state` (partidas e amistosos), `details` (audit).

## 10. Convenções

- **Prettier**: 4 espaços, `printWidth` 140, aspas duplas, trailing comma. `prisma/` e `assets/` ficam fora.
- **⚠️ CRLF local × CI**: com `core.autocrlf=true` (Windows), o `npm run format:check` local acusa ~80 arquivos só por fim de linha (Prettier quer LF; o checkout do Windows escreve CRLF). No CI (Linux, LF) passa. **Não "corrija" o repositório rodando `prettier --write` por causa disso** — não há mudança de conteúdo (git enxerga o conteúdo idêntico após normalização).
- **Textos**: todas as mensagens de usuário em pt-BR; erros de cena usam `replySceneError` (embed vermelho com "comando: `/...`") ou `replyError` (efêmero com ❌).
- **Dinheiro**: sempre `BigInt` em banco/cálculo; `formatMoney` só para exibição.
- **JSON do Prisma — escrita**: casts `as unknown as InputJsonValue` (ou `json()` em `competitions/config.ts`).
- **JSON do Prisma — leitura (obrigatório)**: proibido `as` direto em campo `Json` lido do banco (`row.state as MatchState`, `f.lineup as FixtureLineup`, `r.result as {...}` etc.). Use sempre um leitor de `src/competitions/json.ts` ou `src/rp/stateJson.ts`; campo novo ganha leitor próprio e teste em `tests/json-readers.test.ts`. Detalhes na seção "Refatoração de arquitetura".
- **Imports** relativos (sem alias); comandos em `commands/<grupo>/<nome>Command.ts` (PascalCase + sufixo `Command`); eventos como classe com `execute()`; arquivos/pastas com `_` prefixo são ignorados pelos loaders.
- **`replyError`/`replySuccess`/`replySceneError`** tratam deferred/replied — use-os em vez de `interaction.reply` manual para erros.
- **Mensagem de erro ao jogador**: em um `catch`, o texto mostrado vem de `userErrorText(error, contexto)` (`src/functions/userError.ts`), nunca de `error.message` direto. Erro de regra é `Error` comum com texto em pt-BR; erro técnico (Prisma, Discord, rede) vira texto genérico e vai para o log (A-19).
- Cores de embed: `COLORS` (`theme.ts`); raridades: `RARITY_COLORS`.

## 11. Segurança

- Blacklist (`users.blacklist`) bloqueia todos os comandos (check no `interactionCreate` e no collector).
- `/admin`: somente em guild de staff (`DISCORD_GUILD_ID` + `ADMIN_GUILD_IDS`) **e** com permissão Administrator (`isAdminInteraction`, aceita comandos, botões, selects e modais); a resposta é efêmera.
- Anti-spam: `rateLimit.redis.ts` usa Redis compartilhado quando `REDIS_URL` está definido; sem Redis ou diante de falha, usa memória local. Comando Redis tem limite de 500 ms, conexão de 1 s e disjuntor de 5 s; o Redis só entra no caminho com a conexão pronta (A-04). Cooldowns configurados: `/time` 10s e `/match` 15s; falhas antecipadas liberam o cooldown local via `rateLimit.ts`.
- Ações administrativas passam por `audit()` → `dreemycards_audit` (falha de gravação não bloqueia a ação).
- Banner da ficha: apenas URL `https` (`parseBannerUrl`).
- Nenhum segredo em código; `allowedMentions` global vazio (sem pings por menção).

## 12. Testes e CI

- Jest 30 com ts-jest (`tsconfig.test.json`); o resultado de `npm run check` da entrega é a fonte do total de suítes e testes. Em 05/11/2026 (Node 24) typecheck, lint e `npm test` aprovaram 627 testes em 63 suítes, incluindo `tests/interaction-resilience.test.ts` e `tests/json-readers.test.ts`. Em 04/11/2026 `npm run check` aprovou 585 testes em 61 suítes. Em 03/11/2026 `npm test` aprovou 508 testes em 54 suítes (inclui `tests/career.test.ts`). A validação de 29/10/2026 aprovou 432 testes em 48 suítes. A auditoria inicial aprovava 408 testes em 43 suítes; foram acrescentadas regressões de PvE, entrega, concorrência legada, fila de gols e configuração de deploy.
- Motor é **puro**: funções recebem `random: () => number` para testes determinísticos.
- CI (`.github/workflows/ci.yml`): `npm ci` → `prisma generate` → `typecheck` → `lint` → `format:check` → `test`.

## 13. Deploy (produção)

- **Hospedagem:** `squarecloud.app` declara `MEMORY=1024` desde 12/11/2026 (achado A-03 da auditoria beta: com 128 MB a primeira renderização de imagem encerra o processo; o mínimo medido é 512 MB). Confirmar no painel do host que a instância implantada usa esse valor e que o plano comporta 1 GB. Os scripts atuais de build/start estão no package.json; não alterar a memória de produção apenas pela documentação antiga.
- Fluxo após mudanças: `git pull` → (se mudou o schema) `npm run prisma:push` no ambiente com o `DATABASE_URL` correto → `npm run build` → reiniciar → `npm run deploy` quando mudar a definição de um slash command (nome, subcomando ou opção). Menu interno de `/ficha` e de `/clube` não exige novo registro. `build` e `start` recusam Node abaixo de 24.

## 14. Cuidados antes de mexer

- **Alta churn** (últimos 90 dias, reavaliado em 2026-10-09): `commands/economy/matchCommand.ts` (13×), `commands/rp/partidaCommand.ts` (10×), `rp/sheetUi.ts` (9×), `controllers/helpUi.ts` e `events/interactionCreate.ts` (8× cada); confira a seção de churn do histórico antes de mexer em fluxos próximos.
- **Fallback de rate limit**: sem `REDIS_URL` ou se Redis falhar, o limite é por processo e reinício do bot zera os registros. Timers do amistoso de rua (`streetPlay.ts`) também ficam em memória; `settleIfOverdue` cobre lances vencidos no próximo comando.
- **Sem migrations**: toda mudança de schema exige `npm run prisma:push` no banco alvo antes de publicar código que leia/escreva a coluna nova. O schema atual inclui `dailyTrainingDay`; banco sem essa coluna causa Prisma P2022 ao buscar fichas.
- **Catálogo em uma linha** (`fdc="1"`): scripts de seed upsertam nela; o painel `/admin` ("Recarregar catálogo") recarrega o `client.catalog`.
- **Comentário de configuração desatualizado**: `src/config/economy.ts` descreve cooldowns em memória embora `interactionCreate` use o wrapper Redis com fallback.
- Coesão de partida: "uma partida por vez" vale para match de cartas (`matchLock`) e para o RP (`busyElsewhere` nos street matches).
- `package.json` aponta o repo `flaxeeydeveloper/DreemyCards`, mas o remote atual é `Otaviochrist/DreemyCards` — projeto de colaboração (ajuda lista os dois: flaxeey + christ).

## 15. Referências (evidência)

- Boot/fluxo: `src/index.ts`, `src/client.ts`, `src/events/interactionCreate.ts`
- Comandos base: `src/controllers/commandStructure.ts`, `src/controllers/collectorController.ts`
- Economia: `src/config/economy.ts`, `src/controllers/economyManager.ts`, `src/commands/economy/matchCommand.ts`, `src/controllers/formationController.ts`, `src/controllers/playersManager.ts`
- RP: `src/config/rp.ts`, `src/config/serieA.ts`, `src/rp/engine.ts`, `src/rp/matchState.ts`, `src/rp/dice.ts`, `src/rp/streetEngine.ts`, `src/rp/streetMatch.ts`, `src/rp/streetPlay.ts`, `src/rp/store.ts`, `src/rp/fichaHub.ts`, `src/rp/sheetUi.ts`, `src/rp/sheetLook.ts`, `src/commands/rp/amistosoCommand.ts`, `src/commands/rp/clubeCommand.ts`, `src/commands/rp/partidaCommand.ts`, `src/commands/rp/fichaCommand.ts`
- UI/tema: `src/ui/theme.ts`, `src/controllers/packUi.ts`, `src/controllers/moneyUi.ts`, `src/controllers/helpUi.ts`
- Segurança: `src/security/authorization.ts`, `src/security/rateLimit.redis.ts`, `src/security/rateLimit.ts`, `src/security/env.ts`, `src/security/audit.ts`
- Dados: `prisma/schema.prisma`
- Mapa detalhado do codebase: `docs/codebase/STACK.md`, `STRUCTURE.md`, `ARCHITECTURE.md`, `CONVENTIONS.md`, `INTEGRATIONS.md`, `TESTING.md`, `CONCERNS.md`
- Tooling/CI: `package.json`, `tsconfig.json`, `eslint.config.mjs`, `.prettierrc.json`, `jest.config.js`, `.github/workflows/ci.yml`, `squarecloud.app`, `.env.example`

## 16. Reforma monetária de 2026-10-09

- Plano e continuidade: `plan/feature-economia-clubes-v1.md`. Leia o registro de progresso antes de continuar. Mudanças locais anteriores de ficha/treino/assets foram preservadas.
- Checkpoint em 2026-10-13: implementação finalizada, build/typecheck/lint e integração em banco isolado aprovados. Em 2026-10-09 o schema foi aplicado e 5 carteiras inicializadas (R$50.000 totais naquele momento). Discord ainda não teve comandos registrados ou processo reiniciado por esta implementação. O plano registra os passos de ativação.
- Carteira: `dreemyeconomy_wallets` por Discord ID, `balance` BigInt em reais inteiros, R$10.000 iniciais **uma vez**, `legacyMoney` guarda o dinheiro antigo. Todos os gastos/receitas passam por `src/economy/wallet.ts` e ledger transacional; não usar `dreemycards_users.money` para lógica atual. RP recebe sem registrar time de cartas. Consultar `/money` de outra pessoa não cria carteira.
- `src/config/economy.ts`: preços atuais de compra; revenda1%; obter1h; packs3k/6k/10k/15k. `RESPEC_BASE_PRICE`10k, primeira grátis.
- `src/config/clubEconomy.ts`: faixas da Série A2026, verba única1m/750k/500k/300k; tetos semanais60k/45k/30k/20k; dono≤40%. Clube assume livremente, até sozinho.
- Salário **não** consome saldo de transferências: teto semanal controla contratos, sistema emite só folha devida, sobra não acumula. Temporada manual, sem máximo de semanas nem requisito de atividade; sem salário entre temporadas. Risco aprovado: emissão máxima685k/semana; staff controla duração.
- `src/economy/clubs.ts`: ofertas persistidas72h, contrato por temporada; transferência exige três partes, janela da staff e saldo no aceite final. Vendedor recebe80%;20% fica em `expenseReserve`, liquidada ao fechar temporada. Verba inicial/aporte isentos.
- `dreemyeconomy_clubs` usa nome real como chave: orçamento e saldo sobrevivem a reset/clubes vagos, sem renovar verba. Reset da ficha fecha contratos; sucessor com salário acima40% precisa renegociar.
- Folha: `src/economy/payroll.ts` no ready e a cada minuto; segunda00h São Paulo (03UTC), `nextPayrollAt` persistido; períodos históricos de contratos/membros determinam pagamentos atrasados; chave única usuário/semana impede duplo pagamento. Transações Serializable com retries.
- `/clube` → **Financeiro**: membros veem resumo, dono/staff veem contratos/lançamentos. Propostas, aceites e recusas ficam em **Propostas**, sem digitar ID; convites antigos `dreemyrp_invites` não contratam nem concedem salário.
- `/admin`: Temporada financeira (abrir/encerrar com confirmação), Janela, Aporte com motivo, Relatório econômico. Ajuste pessoal de dinheiro exige motivo e usa carteira nova.
- Boot inicializa carteiras/clubes idempotentemente. Operação explícita: `npm run economy:initialize`. Após schema usar Node24, prisma:push, initialize, build, reiniciar, deploy. Wrapper prisma:push usa DATABASE_DIRECT_URL opcional ou remove -pooler em hosts Neon; runtime mantém DATABASE_URL.
- `npm run verify:economy`: teste em schema aleatório do mesmo Postgres, via endpoint direto; apaga apenas esse schema ao terminar. Não usar esse script para gerar dados no schema ativo.
- Campeonatos, tabela, bilheteria e prêmios ainda não implementados por decisão do usuário. Parcela salarial de receitas futuras deverá afetar teto da próxima temporada; calibrar essa fase quando campeonatos forem criados.

- Recompensas de cartas: `awardCardsWithStatus` integra entrega, venda de repetidas, débito e cooldown em transação única. `/obter` salva a carta antes da mensagem; o botão Manter só confirma e Vender usa `sellPlayer`, sem pagar repetidas novamente. Falha de Discord/reinício não perde a recompensa já gravada.
- Fechamento financeiro reavalia vencimentos dentro da transação e liquida a folha antes de encerrar. Reset de ficha anuncia e registra o encerramento do contrato de sucessor acima de 40% no resultado e no ledger.

## 17. Clubes e competições — implementação de 2026-10-13

- Plano/continuidade: `plan/feature-competicoes-clubes-v1.md`; operação: `docs/competicoes-operacao.md`; decisões: `docs/competicoes-decisoes.md`. Visual em `docs/previews/dreemy-classificacao-v1.png` foi aprovado; dados são exemplos, não seeds.
- Implementação autorizada pelo usuário (“foi”). Schema de competições já aplicado neste banco com7 modelos `dreemycompetitions_*`; coluna nullable/única `street_matches.competitionFixtureId`. Nenhum saldo resetado, edição criada, comando registrado ou processo reiniciado pelo agente.
- `/campeonato`: listar/ver/jogos/jogo/escalar/vagas/ordem-penaltis/penalti; autocomplete por nome. `/campeonato-admin`: criação, NPC, participantes/regras/faixas/prêmios, prévias, publicação, calendário/resultados, fases, encerramento, vagas/revisão, reinício de jogo e ajuste financeiro. `/admin` tem18 ações; Competições inclui criar, gerenciar/atalhos e NPC. `/help` tem9 páginas.
- Clubes brasileiros administráveis continuam os20; estrangeiros são cadastro NPC separado com escudo, sem orçamento. Cada edição tem2–20 participantes; liga, copa ou grupos→copa. Grupos iguais com mínimo2; turnos/pernas1/2; força NPC0–5 por lado/edição.
- `src/competitions/service.ts/schedule.ts/standings.ts`: rascunho/sorteio persistido, prévias exigidas antes de confirmar publicação/fase/encerramento, classificação3/1/0 (vitórias/saldo/gols pró), empate completo resolvido por staff, faixas sem sobreposição e destinos futuros. Direitos ficam pendentes se destino não existir; entrada na fase0/1 de rascunho de destino; rebaixamento não apaga clube.
- `live.ts/penalties.ts/settlement.ts`: até7 humanos por lado, NPC completam, elenco/fichas/capitães congelados; lesão impede entrada e usuário não joga duas partidas simultâneas. Jogos usam street bridge oficial, com npcConst por lado, períodos21/21 ou prorrogação7/7, disputa5+alternadas separada do placar. Goleiro sai apenas do lado próprio, em atualização concorrente segura.
- XP+1/lesão só dos escalados, recuperação dos lesionados não escalados; chaves pessoa/fixture impedem repetir efeitos. W.O. staff3–0 sem efeitos. Prontidão10min, defesa3min exclusivos e depois companheiro pode clicar para rolar, sem rolagem humana automática; abandono24h avisa staff sem encerrar automaticamente. Deadline recuperado após restart.
- Prêmios integrais em transferências, sem reserva20% e sem mexer no teto salarial; só clubes com dono no encerramento. Pós-premiação: revisão explícita, sem outro pagamento automático; ajuste assinado com motivo/ref única. Resultado versionado e fases dependentes canceladas antes de correção. Reiniciar volta antes de alterar ida do mata-mata; liga não usa agregado.
- `runtime.ts` no ready/a cada15s: resolve NPC/defesa/efeitos e outbox persistente, coalescendo atualizações da tabela. `ui.ts/competitionTable.ts`: tabela na mesma mensagem, botões de grupos/jogos e escudos permanentes; copa mostra confrontos em embed. Avisos de negociação não expõem valores; detalhes restritos às partes/staff.
- Outro banco: `npm run competitions:prepare` antes de `prisma:push` prepara vínculo/índice sem ignorar alertas genericamente. Build limpa somente JS obsoleto sem fonte com `scripts/clean-dist.cjs` (removidos os antigos rp-admin/reloadplayers). Validar schema antes do runtime novo.
- Build/tipos/lint/formatação e builders verificados; 27 slash commands,18 ações /admin,9 páginas de ajuda. Testes automatizados de competições não executados/adicionados; Discord ao vivo e deploy/reinício pendentes. Suites existentes continuam9/89 do último teste da reforma monetária, não representam cobertura nova de competições.

- Passes: `/passe destino` ou companheiro automático; recebedor persistido nos duelos e passe de cabeça/lateral/lançamento também usam companheiro. Transferir bola após lance próprio é permitido para evitar rodízio travado. Competições exigem a bola parada correta para lateral/falta/pênalti; faltas de carrinho na área geram pênalti. Relógio não reabre períodos encerrados e restaura kickoff ao mudar tempo.

### Complemento: painel completo de competições (2026-10-13)

- `/admin` → Gerenciar competições contém todas as 23 ações de `/campeonato-admin`, com seleção de edição, formulários de até cinco campos por etapa, revisão completa dos dados e botão de confirmação. Consulta auxiliar lista participantes, jogos e vagas com IDs.
- `src/controllers/competitionAdminPanel.ts`: menu, sessões por autor/guild com TTL de 10 minutos, etapas, autorização/blacklist e confirmação. `interactionCreate.ts` roteia `admin:competition:*` antes dos handlers administrativos genéricos.
- Executor compartilhado exportado por `src/commands/admin/campeonatoAdminCommand.ts`: `executeCompetitionAdmin`; painel usa interface explícita de opções/respostas, sem duplicar operações de serviço. Alterações no builder aparecem automaticamente no submenu/formulário.
- Sem alteração de schema/registro de slash commands: ativação por build e reinício. Fluxo Discord ao vivo não verificado neste complemento.

### Molde das ações de RP e teste individual (2026-10-13)

- `src/rp/actionUi.ts` centraliza apresentação dos comandos de bola/defesa: emoji por ação, título, narração contextual por setor, atributo, dado efetivo e bônus, mínima real das constantes, resultado e orientação baseada no estado posterior. Citação/itálico contínuos, linhas vazias com `> ㅤ`. Não inventa rolagens: o campo Roll mostra o dado do atributo; resultado conserva o texto real do motor.
- `persistAndReply` cobre PvE; `streetAct` cobre lances contra NPC ou aguardando humano; `resolvePending` mostra a defesa e resultado do duelo; saída do goleiro oficial também usa o molde. Sem mudança de probabilidades/minimas do motor.
- `/partida testar setor situacao forca` cria sessão individual contra NPC, sem clube e sem gravar partida, XP, fitness ou lesão; ficha existente obrigatória. `src/rp/testSession.ts`: sessão por guild/usuário, snapshot da ficha, TTL1h, máximo500; guarda estado apenas em memória. Rodízio individual liberado no teste. `/partida encerrar-teste` remove. Reinício descarta sessões. Partida real ativa tem prioridade e impede abertura do teste; uma partida encerrada não impede. `/partida status` consulta o teste.
- Usar setor6/7 para chute normal,5 para colocado; situação receive/aerial para domínio/cabeceio, defense para defender, fk/pen/throwin/goalkick para bola parada. Reabrir testar reposiciona. Ações públicas; abertura/encerramento privados. Requer build, deploy dos comandos (/partida ganhou subcomandos) e reinício habitual.

### Embeds e rolagem por botão (2026-10-13; substitui automação anterior)

- Ações/defesas usam `rpActionEmbed`, mantendo citação/itálico dentro do embed público. `src/rp/rollFlow.ts` intercepta comandos de bola e `/campeonato penalti`: intenção validada e anunciada, botão Rolar pessoal, execução só após clique. Saída do goleiro e lateral não lançam dados e continuam sem botão de rolagem.
- Sessões de rolagem têm autor/guild, TTL10min, máximo500, trava por partida, impressão do estado e bloqueio de duplo clique/blacklist. Reinício descarta botões ainda não rolados: reenviar comando. `RP_ROLL_PREFIX` é roteado em interactionCreate. Defesa por botão primeiro escolhe a abordagem e depois mostra botão Rolar.
- `rollRandom.ts` usa AsyncLocalStorage para reaproveitar o sorteio do clique no motor, sem estado aleatório global compartilhado. Ataque PvP guarda `pendingAction.attackSample` no JSON persistido; a defesa não sorteia novamente o ataque. O resultado só é emitido após a oposição humana clicar. NPC rola automaticamente (decisão explícita do usuário); teste solo também.
- Retirada resolução automática da defesa humana aos5min: após3min, companheiro pode clicar para rolar no lugar. Recuperação após reinício mantém lance aguardando oposição. Na disputa de pênaltis, humanos também precisam clicar; não há cobrança/defesa humana automática por ausência. NPC e ordens continuam automatizados conforme configuração.
- `competitions/live.ts`: NPC joga uma ação por ciclo, mostra embed e guarda ataque antes de pedir defesa. Outbox aceita embeds no runtime. Pênaltis humanos usam mesmo fluxo de botão, exibindo dado, resultado real e próximo cobrador/goleiro. Nenhuma alteração de schema: campo novo é JSON. Build e reinício ativam (não mudou definição de slash commands nesta etapa).

### Exclusividade de participação — correção de 2026-10-27

- Uma pessoa só pode estar em uma partida por vez, incluindo narração de NPC. `src/rp/participation.ts` centraliza identificação de jogadores, desafios/convites de lobby e atribuições manuais de narração. Lobby expira em10min; partida live permanece ocupada até encerrar, sem liberar por24h de inatividade. Estado phase ended deixa de ocupar a pessoa mesmo se status ficou live.
- `assertFreeForMatch` valida no mesmo Serializable da criação/entrada e usa advisory lock transacional por DiscordID (ordem estável), incluindo iniciação de jogos agendados e competições. `mutateStreetMatch` verifica novos participantes antes de gravar a alteração, na mesma transação: cobre aceite de convite de jogador/narrador. Nenhuma atribuição anterior é removida automaticamente.
- `busyElsewhere` e `liveStreetMatchFor` agora reconhecem narração manual. `chooseActor` ignora estados encerrados; vínculos múltiplos antigos recebem mensagem privada com IDs e orientação para remover a atribuição extra, sem permitir escolher entre jogos ativos. Nenhum reset ou alteração de dados do banco executado nesta correção.
- Ativação: build e reinício, sem mudança de schema ou slash commands.


## Correções da auditoria de partidas — 29/10/2026

- Oposição depende da ação e da bola parada: passe na cobrança de falta não exige defensor. `oppositionAttr(action, state)` é usado pela seleção de defesa e pela automação; não duplicar a exceção apenas em um chamador.
- `saveMatch` legado recebe o estado original, compara a revisão semântica e usa CAS por updatedAt. Retenta somente a persistência quando a concorrência foi de entrega; não rerrola o motor para resolver conflito. Confirmações de publicação são preservadas.
- Ataques automáticos guardam `botDelivery` no JSON junto do lance. O worker recupera anúncio pendente sem rerrolar; inicia a janela da defesa após confirmar a entrega e reconcilia o envio quando perde a confirmação. Pendências novas não entregues não podem ser respondidas ou vencer o prazo.
- Fila de comemorações percorre páginas em ordem estável de UUID e aplica elegibilidade antes de consumir o lote de envio. A ordem dos gols dentro da partida é preservada.
- DISCORD_CLIENT_ID é normalizado e validado como identificador numérico antes de chamar o Discord.
- Sem alteração de schema ou regras de premiação. Build e reinício ativam estas correções; deploy só é necessário se ainda faltam as novas opções de /goleiro e /defender dos pacotes anteriores.

## Decisões pendentes de sistemas — 30/10/2026

- Transferências: usuário aprovou duas janelas (rodadas18–21; última partida da temporada até3ª da seguinte), saída após10 jogos ou antes com janela aberta, capitão rescinde com motivo, sem rescisão antes10 com janela fechada, empréstimos somente com janela aberta, máximo3 trocas por jogador/temporada e rescisão por outro clube a125% do valor do jogador. Registrar como regra desejada, não como implementação verificada. Plano de revisão econômica e lacunas: plan/feature-economia-clubes-v1.md, seção “Pendente — adequar economia ao sistema de transferências aprovado”.
- Lesões: saída imediata e sem retorno na partida em que ocorrer a lesão; faixas do d20 definem afastamento futuro. Ainda pendente alterar o sorteio pós-jogo e definir gatilho/frequência dos8%. Registro: plan/feature-competicoes-clubes-v1.md, seção “Pendente — lesão durante a partida”.


## Overview premium — checkpoint 2026-10-30

- Implementação Canvas modular em `src/ui/overview*.ts`, com fachada/cache preservados em `matchMomentum.ts`; abas em `src/rp/overviewUi.ts`. Resumo1600×1320, estatísticas960×1480 e eventos960×1040–1860 (8/página). Sem site, schema ou pacote novo de runtime.
- Continuidade: `plan/feature-overview-premium-v1.md`; operação: `docs/overview-rp.md`; evidências: `docs/overview-premium-validacao.md`. Prévia implementada em `docs/previews/overview-premium/normal-summary.png`, dados ilustrativos.
- 501 testes/53 suítes; build e checks locais. Ativação pendente: reiniciar instância após build e conferir no Discord. Nenhum deploy, banco, commit ou push nesta entrega. Regras de lesão não alteradas.

## Painel /competicao e carreira — 03/11/2026

- **Fluxo do painel** (`src/competitions/playerPanel.ts`): a edição escolhida fica na sessão; trocar de ação no menu reabre a mesma edição sem pedir a competição. Para trocar de edição use **Competições** (limpa a edição). **Voltar** de tabela/rankings/calendário/vagas vai para o início. Menu e botões sem emojis.
- **Classificação**: mensagem só com o embed da tabela (sem banner do painel, sem título/descrição, sem aviso de desempate provisório).
- **Calendário e rodadas**: embed só com a imagem `src/ui/roundPoster.ts` (1 rodada por página, Anterior/Próxima, select da partida). Abre na rodada atual: `workflow.activeRound` (versão 1) → primeira rodada com jogo não concluído → última. Voltar do jogo mantém a rodada. Placar gravado aparece entre os escudos; sem placar mostra só "x". Arte segue a referência aprovada (1024×576 a 2×): fundo `assets/competition/rodada-bg.jpg` (gerado), ícone `assets/competition/dreemy-player-icon.png`, fontes `BarlowCondensed-Black/BlackItalic` (OFL), escudos convertidos para branco monocromático, nomes curtos (Bragantino, Athletico-PR, Atlético-MG, Vasco).
- **Detalhe da partida** no painel: apenas botão Voltar (sem menu, Início ou atalhos de pênaltis).
- **Liga**: edição `format === "league"` esconde Ordem dos pênaltis e Disputa de pênaltis do menu (`leagueOnly` na sessão).
- **Cores dos embeds seguem a imagem exibida** (`src/controllers/competitionHelpUi.ts`): `COMPETITION_PANEL_COLOR` 0xc89b3c (banner dourado do painel e assistente da staff); `COMPETITION_TABLE_COLOR` 0x055d38 (tabela, rodada, mata-mata, lista de jogos, lances NPC e pênaltis de competição). `rpActionEmbed(text, color?)` aceita cor; lances humanos de `/chute`, `/passe` etc. em competição ainda usam a cor padrão do RP.
- **Carreira** (`/ficha` → Carreira; `src/competitions/career.ts`, `src/rp/careerUi.ts`): só jogos oficiais de competição concluídos e escalados (`lineup.sheets`); W.O. e disputa de pênaltis não contam; NPC nunca. Abre na temporada mais recente, com navegação por ano e Total. Números: jogos, V/E/D, gols, assistências, participações por jogo, precisão de passe, conversão (gols/chutes), dribles vencidos, desarmes certos, defesas do goleiro (só goleiro), jogos sem sofrer gol (goleiro e zagueiro). Porcentagem sempre com total, ex. `75% (3/4)`, vazio `— (0/0)`. Seletor de usuário abre a carreira de outro jogador; opção disponível após configurar a ficha.
- **Coleta por jogador**: `recordAction` (`src/rp/matchOverview.ts`) grava `overview.players[discordId]` (passes, completedPasses, shots, dribbles, wonDribbles, tackles, wonTackles, shotsFaced, saves). Desarme tentado = qualquer lance não-chute/não-domínio em que o humano é o defensor; certo = `resolution.recovered`. `settleFixture` congela `playerActions` (somente escalados) no JSON do resultado; correção da staff sem estado preserva o `playerActions` anterior. Sem mudança de schema.
- **Prévia de carreira**: `scripts/career-preview.ts seed <guildId> <discordId>` cria edições fechadas "Prévia de carreira (teste)" (2025 e 2026, 10 jogos, `createdBy = "career-preview"`); `remove <guildId>` apaga só elas. Em 03/11/2026 foi semeado no guild `1553889922467897386` para o usuário `851423710350409759`; a prévia foi removida em 04/11/2026.
- Ativação: build + reinício; não exige deploy de slash commands nem `prisma:push`.


## Continuidade — nacionalidades e carreira (03/11/2026)

- Leia `docs/continuidade-carreira-nacionalidades-2026-11-03.md` antes de continuar estas alterações. O arquivo reúne decisões, arquivos modificados, intervenção restrita na prévia de teste, validações e pendências.
- Nacionalidades: 40 seleções/IDs reais em `src/config/nationalities.ts`; criação nome e gênero → nacionalidade → posição → habilidade, permanente, sem bônus, exibida com bandeira/nome. Entregar cargo e remover outros países individualmente; fichas antigas não são migradas.
- Limite de 25 conta TODOS os membros com o cargo no Discord. Consulta REST paginada requer Server Members Intent no Portal, sem alterar Gateway intents do cliente. Falha na contagem bloqueia conclusão; falha na entrega preserva ficha e avisa cargo pendente; o bot tenta de novo sozinho com espera crescente, até 12 vezes, e só então deixa para a staff (`startNationalityRoleRetry`, A-10).
- Persistência em `sheets.stats`, sem schema novo. A consulta de vagas ao Discord roda antes da transação e vale por 10 s; a conclusão entra numa fila por seleção e o banco completa a conta com `nationalityRoleDeliveredAt` (A-09). Concorrência protegida por lock transacional e reserva de entrega antes das chamadas de cargo; ficha deve estar confirmada antes de qualquer efeito Discord. Preservar identidade/reserva no reset e em edição de aparência.
- A prévia de carreira de 2025/2026 foi removida do banco de teste. Consulte o registro de continuidade para o escopo da limpeza.


## Ficha, cargos e prévia de contratação — 04/11/2026

- `/ficha` pede nome e Homem/Mulher no mesmo modal. `stats.playerGender` é preservado pelo reset comum e volta pré-selecionado na reconfiguração. O campo ainda não concede cargo de gênero. Carreira exige ficha configurada.
- O menu de nacionalidade usa o banner `assets/position-banners/ficha-nationality.png`, agrupa seleções por continente e oculta as lotadas, exceto para quem já tem o cargo. O aceite revalida o limite.
- A listagem passou para `/admin` em **Listar IDs de cargos** ou **Listar IDs de países**. O primeiro inclui `@everyone`. A resposta e os arquivos TXT são privados.
- `src/rp/playerRoles.ts` sincroniza 46 cargos de registro, posição, habilidade, fintas e clube no servidor configurado em `src/config/playerRoles.ts`. Enfileira na transação da criação, do reset ou da mudança de vínculo, tenta depois do commit e retoma pendências no ready e a cada 15 segundos. Abrir a ficha sem configuração também agenda a atualização. Não há sincronização retroativa. Nacionalidade usa a entrega separada em `src/rp/nationality.ts`.
- A tabela `dreemyrp_role_sync` já foi aplicada ao banco de runtime usado nesta sessão após o erro P2021. Em outros bancos, use `npm run prisma:push` antes do build e reinício. Falhas de entrega preservam a pendência. A versão do registro protege contra a remoção de uma atualização posterior.
- `/clube` → **Contratar ou renovar** revisa salário e camisa em privado antes de publicar. Proposta, contraproposta e aceite são entregues pela fila no canal de origem. Cada revisão só pode ser aceita por quem recebeu os termos. Contratos anuais mantêm o vencimento entre temporadas financeiras, com pagamento semanal nas temporadas abertas. Propostas e contratos antigos preservam o regime por temporada. `/previa-contratacao` continua disponível para simulação.
- Compra definitiva, empréstimo e contratação pela multa usam o mesmo fluxo público de revisão. O jogador pode pagar a multa da própria carteira ao confirmar a saída. Outro clube pode pagar a multa integral ao clube de origem durante a janela, com aceite do jogador.
- Empréstimos duram de um a seis meses dentro do contrato anual de origem. As partes aprovam a divisão do salário original. O clube de origem reserva vaga e o salário original no teto para garantir o retorno. A folha registra a divisão e o bot restaura o vínculo de origem no vencimento.
- Para ativar a contratação real, aplicar o schema com `npm run prisma:push` antes de compilar e reiniciar. Rodar `npm run deploy` para retirar o slash antigo de IDs dos registros do Discord.


## Refatoração de arquitetura — 05/11/2026

Regras que valem para qualquer mudança daqui em diante. Ativação: build e reinício; sem schema, sem `prisma:push`, sem `npm run deploy`, sem mudança visual no Discord.

### Histórico dos passos

1. **Ficha** — `src/rp/sheetService.ts`: `respecPrice`, `respecSheet` (débito da carteira e update da ficha na mesma `financialTransaction`). `fichaCommand.ts` não chama mais métodos Prisma.
2. **Clube** — `src/rp/clubService.ts`: leituras do painel (`clubByName`, `vacantClubs`, `clubFinance`, `pendingOffersFor`) e mutações embrulhadas em `ServiceResult<T>` (`{ ok: true; data } | { ok: false; cause }`) sobre `src/economy/clubs.ts`. A regra financeira continua em `economy/clubs.ts`.
3. **Competições** — fachadas `src/competitions/editionService.ts` (edição, faixas, prêmio, desempate; `resolveZoneDestination` puro), `calendarService.ts` (reexporta `service.ts`) e `resultService.ts` (`adjustPrizeFromText` valida o valor assinado). `campeonatoAdminCommand.ts` só despacha para elas.
4. **Router** — `interactionCreate.ts` envolve todo o roteamento de componentes/modais num único `try/catch`; `safeReplyError` usa `followUp` efêmero quando o componente já foi adiado/respondido (não sobrescreve o painel público) e `replyError` em slash. Logs com `describe()` (`type`, `customId`, `userId`, `guildId`, `channelId`). `collectorController.ts` loga o erro real com `customId`, `userId`, `messageId`, `channelId`. Testes em `tests/interaction-resilience.test.ts`.
5. **Blindagem de JSON** — leitores tipados em tempo de execução para todo campo `Json` lido do Prisma em `src/competitions/`, `src/rp/` e `src/commands/`; cerca de 45 casts substituídos. Testes em `tests/json-readers.test.ts`.

### Camadas

- `src/commands/*` adapta Discord: lê opções, chama serviço, monta embed/menu. Não chama `client.prisma.<modelo>.<método>` diretamente em comandos já refatorados (ficha, clube, campeonato-admin); passa `client.prisma` ao serviço.
- Serviços (`rp/sheetService.ts`, `rp/clubService.ts`, `competitions/*Service.ts`, `economy/*`) recebem `PrismaClient | Tx`, nunca `Interaction`, e devolvem dado ou `ServiceResult`; textos de erro de regra ficam no serviço.
- Movimento de dinheiro sempre dentro de `financialTransaction` (`Serializable`, retry de P2034/P2002), sem efeito Discord dentro da transação.
- Handler de componente pode lançar: o router responde e registra. Não engolir exceção com `catch {}`; logue o erro e o contexto da interação.

### Leitores de JSON (obrigatório)

| Leitor | Local | Assinatura | Ausente / vazio | Corrompido ou legado |
| --- | --- | --- | --- | --- |
| `readWorkflow` | `src/competitions/json.ts` | `(value: unknown, context?) => Workflow` | `{}`/`null` → padrão (`confirmed: []`, contadores 0), sem aviso | campo inválido volta ao padrão com aviso; chaves desconhecidas preservadas |
| `readLineup` | `src/competitions/json.ts` | `(value, context?) => FixtureLineup` | `{}`/`null` → `{}` sem aviso | lado sem `sheets` válidas descartado; lado só com fichas completado (`ready: false`, `captain: ""`, `players` das fichas) com aviso |
| `readMatchResult` | `src/competitions/json.ts` | `(value, context?) => StoredFixtureResult \| null` | `null` | número/booleano inválido omitido com aviso; chaves `playerStatistics`/`playerActions` só existem se estavam no JSON (preserva `Object.hasOwn`) |
| `readMatchState` | `src/rp/stateJson.ts` | `(value, context?) => MatchState \| null` | `null` sem aviso | campos centrais (`sector`, `humanGoals`, `npcGoals`, `half`, `possession`, `phase`) inválidos → `null` com aviso; `overview` corrompido é descartado e o resto preservado |
| `readStreetState` | `src/rp/stateJson.ts` | `(value, context?) => StreetMatchState \| null` | lobby (sem `matchType`) → `null` sem aviso | elenco/capitães inválidos → `null` com aviso |
| `readStreetRecord` | `src/rp/stateJson.ts` | `(value, context?) => StreetRecord \| null` | `null` | não-objeto → `null` com aviso; uso só para campos opcionais lidos com `?.` (lobby, convites, narração, guild) |
| `readDiceState` | `src/rp/stateJson.ts` | `(value, context?) => DiceMap` | `undefined` → padrão d12 | atributo inválido volta ao padrão com aviso; `chuteColocado` legado fundido em `chute` |

Aliases mantidos: `parseDice` e `parseState` (`rp/store.ts`), `workflowOf` (`competitions/workflowState.ts`), `streetStateOf(row)` (`rp/streetMatch.ts`, delega a `readStreetState`). `isStreetState(state)` é o type guard para estreitar `MatchState` em memória.

### Contrato de resiliência para um leitor novo

- Recebe `unknown` e um `context` opcional (`"fixture:<uuid>"`, `"street:<uuid>"`, `"lives:<uuid>"`); nunca lança.
- Estado vazio normal do schema (`@default("{}")` ou coluna nullable) devolve o fallback sem aviso. Dado não-objeto, corrompido ou legado incompleto emite `warnJson(reader, motivo, context)` → `console.warn("[jsonReader] <leitor>: <motivo> (<context>)")`, deduplicado por processo (`src/functions/jsonGuards.ts`; `resetJsonWarnings()` nos testes).
- Fallback: valor neutro que não libera efeito (rodada 0, `ready: false`, lado/estado ausente). Se não existe fallback seguro para o agregado inteiro (estado de partida), devolva `null` e trate no chamador com a mensagem de erro já existente.
- Devolva a mesma referência quando o JSON é válido: chamadores mutam o estado e regravam com CAS (`updatedAt`/revisão).
- `as` só dentro do leitor, depois do guard. Exceção aceita: estreitar em memória um valor já tipado (`ctx.state as StreetMatchState` em `rp/rollFlow.ts`, protegido por `"npcRosters" in`/`"homePlayers" in`).
- Teste o leitor em `tests/json-readers.test.ts` com JSON válido, legado/parcial, corrompido e `null`/`undefined`.

### Fora do escopo desta etapa

- `configOf` (`competitions/config.ts`) ainda mescla com spread e cast; `validateConfig` só roda nas ações de staff.
- `sheets.stats` (lido por `parseSheetLook` e pelos leitores de nacionalidade), `vantages`, `jogadores` e `functionalities` não foram revisados nesta etapa.
- `src/config/economy.ts` já falhava em `prettier --check` no `HEAD`; não foi tocado.

## Ciclo de vida da ficha — 09/11/2026

- Decisão do usuário: Promessa é uma oportunidade por **personagem**, não por conta. Reabrir o cadastro não altera o resultado pendente. Redistribuir não cria outro personagem nem renova descontos.
- **Resetar ficha** apaga definitivamente a ficha, sem snapshot, e permite cadastro completo com novo sorteio. **Encerrar personagem** guarda snapshot para consulta da staff e também permite novo personagem com novo sorteio. Essa regra substitui a restrição histórica de consumo por conta após arquivamento.
- `src/rp/sheetService.ts` → `resetCharacter` coordena as mutações em `financialTransaction`, sem receber interação Discord. Mantém UUID esperado, bloqueio de participação, contratos, sucessão, ledger e fila de cargos na mesma transação. O painel apenas autoriza, confirma e apresenta.
- `getOrCreatePromiseRoll` preserva sorteio não consumido e renova marca antiga consumida somente na ausência de ficha ativa. Reset/arquivamento apagam o marcador do personagem anterior.
- Router verifica blacklist dos componentes persistentes e modais, inclusive aparência. Collectors locais mantêm sua guarda própria; não adicionar uma segunda resposta do router aos seus IDs.
- Reset e W.O. usam leitores de estado; jogos já encerrados não são cancelados novamente ao fechar clube. `uncaughtExceptionMonitor` registra falha fatal sem impedir a saída padrão do Node; o host deve supervisionar o reinício.
- Continuidade: `docs/auditoria-arquitetura-2026-11-09.md`. Sem schema ou definição nova de slash command; ativação exige build e reinício. Esta entrega é local, sem deploy ou alteração de dados de produção.
- Validação local deste lote: `npm run check` aprovou typecheck, lint e 650 testes em 65 suítes; formatação dos arquivos TypeScript alterados aprovada.

## W.O. de amistoso por inatividade — 09/11/2026

- `engine.ts` verifica expiração antes de validar/executar a ação: W.O. retorna estado encerrado persistível, inclusive em drible/domínio, em vez de somente uma mensagem de erro com estado ativo.
- `streetPlay.ts` → `settleIfOverdue` encerra partidas de rua sem competição após `WO_MS`, com releitura e atualização concorrente em `mutateStreetMatch`. Limpa defesa, timers e anúncio ofensivo pendente. Retorna `true` quando conclui o encerramento.
- `streetRuntime.ts` verifica W.O. antes de entrega de anúncio e antes de aguardar jogador humano. Recupera também registros `status=live` cujo estado já contém `endedReason=wo`; o próximo ciclo após ativação libera os participantes. Prazo conta de `lastActionAt`, não da criação ou atualização da linha.
- A regra das competições permanece: após 24h, aviso à staff e jogo pendente; sem W.O. automático.
- Regressões em `tests/rp-engine.test.ts` e `tests/rp-street-flow.test.ts`: drible expirado, liberação dos dois participantes, defesa/anúncio pendentes, recuperação idempotente, limite de 24h, retomada concorrente e exclusão de competição. `npm run check`: 657 testes em 65 suítes, typecheck e lint aprovados. Sem schema ou registro de comandos novo; ativação exige build/reinício. Nenhum dado de produção foi alterado nesta correção.

## Validação conectada de partidas — 09/11/2026

- Matriz e limites: `docs/validacao-ciclos-partidas-2026-11-09.md`. `tests/rp-lifecycle.test.ts` percorre 12 cenários com os serviços reais e fronteiras Prisma/Discord simuladas. Inclui amistoso e liga completos, falha de conclusão oficial, carreira, recuperação de lesão/XP, retomada de prorrogação/pênaltis, W.O., defesa após reinício e status. Não há teste contra PostgreSQL real; usuário pediu para não acessar produção.
- `liveForUser` não retorna pontes ou estados encerrados como partida ativa. `/partida status` ordena os registros legados e identifica encerramento na apresentação.
- `engine.ts` aplica expiração também a defesa, saída do goleiro e defesa de cabeceio. `mutateStreetMatch` normaliza estados encerrados para status terminal e limpa oposições pendentes, preservando cancelamento explícito. Não remover esse comportamento supondo que todos os handlers fornecem `status`.
- `npm run check`: typecheck, lint e 672 testes em 66 suítes aprovados; compilação TypeScript e formatação dos arquivos alterados aprovadas. Ativação: build/reinício, sem schema ou novo registro de comandos. Sem deploy nesta entrega.

## Regras de confiabilidade (SRE) — 12/11/2026

Valem para qualquer código novo ou alterado. Origem: auditoria beta de 12/11/2026 (`docs/auditoria-beta/`, achados A-01 a A-19). Ao propor uma mudança, diga como ela se comporta com o serviço externo lento ou fora do ar e qual o custo de memória e de event loop.

### 1. Caminho triste primeiro

- Nunca presuma que Discord, PostgreSQL ou Redis estão rápidos ou disponíveis.
- Toda chamada externa tem limite de tempo explícito. Redis: 500 ms a 1 s, com queda imediata para o limite em memória (A-04).
- Filas e workers tratam falha definitiva (canal apagado, permissão perdida, registro removido) com contador de tentativas, espera crescente e descarte do item. Um item que falha nunca pode segurar os seguintes nem ser repetido para sempre (A-02).
- A falha de um registro não derruba o lote: isole, registre, avise a staff e siga (A-06).

### 2. Limite de 3 segundos do Discord

- Toda interação precisa ser confirmada em 3 s. Nenhum trecho síncrono pode chegar perto disso; a meta de confirmação é p99 abaixo de 2 s.
- É proibido bloquear o event loop principal. Trabalho pesado (imagem no Canvas, cálculo longo) exige `deferReply` antes e, se passar de 100 ms de CPU, cache, `worker_threads` ou processamento em segundo plano (A-05).
- Não faça chamada externa antes da confirmação da interação sem limite de tempo curto.

### 3. Visão sistêmica

- Antes de apagar ou encerrar um registro (jogador saindo do clube, reset de ficha, clube sem dono), verifique dependências em outras tabelas: empréstimos, contratos, folha, propostas, partidas.
- Ações de staff alcançam qualquer Discord ID, tenha a pessoa time de cartas, ficha de RP ou os dois (A-01).
- Escrita concorrente usa transação segura (`financialTransaction`, `Serializable`) e está preparada para conflito e deadlock: P2034, P2002 e o erro 40P01 do PostgreSQL, que chega sem código do Prisma (A-07).
- Não mantenha transação aberta enquanto espera o Discord (A-09, A-15).

### 4. Memória

- Produção tem de 512 MB a 1 GB. Abaixo de 512 MB o processo não sustenta a renderização de imagens (A-03).
- Evite carregar módulo pesado na inicialização; use carregamento tardio (`await import`) quando couber.
- Use cache em memória com TTL e tamanho máximo para poupar idas ao banco e re-renderizações no Canvas. Cache sem limite é vazamento.

## Fila de avisos de competição — correção do A-02 (12/11/2026)

- `src/competitions/outbox.ts` concentra a fila `dreemycompetitions_outbox`: `drainOutbox` (um ciclo), `deliverOutboxItem` (envio ao Discord), `classifyDeliveryError` e `retryDelayMs`. `runtime.ts` só chama `drainOutbox`.
- Colunas novas: `attempts`, `nextAttemptAt`, `lastError`, com índice `[status, nextAttemptAt]`. **Exige `npm run prisma:push` antes do build e reinício**; as linhas existentes recebem os padrões e são tentadas normalmente.
- Cada reivindicação soma uma tentativa. Falha transitória reagenda com espera de 30 s dobrando até 30 min; a oitava tentativa marca `failed`. Entrega sem resposta é cortada em 20 s.
- Falha definitiva marca `failed` na hora. Canal apagado, servidor removido ou bot sem acesso/permissão (10003, 10004, 50001, 50013, canal não enviável) descartam todos os avisos pendentes daquele canal. Payload inválido ou edição apagada (P2025) descartam só o próprio aviso.
- Linhas `failed` ficam no banco com `lastError`. Para reenviar depois de consertar o canal: `status = 'pending'`, `attempts = 0`, `nextAttemptAt = now()`.
- Regressões em `tests/competition-outbox.test.ts`, com a fila simulada em memória. Sem mudança de slash commands.

## Blacklist por Discord ID — correção do A-01 (12/11/2026)

- Fonte única do bloqueio: tabela `dreemysecurity_blacklist` (`discordId`, `actorId`, `createdAt`). **Exige `npm run prisma:push`.** `isUserBlacklisted` lê só essa tabela; não depende de time de cartas, ficha ou carteira.
- `setUserBlacklisted(prisma, targetId, bloquear, actorId)` em `src/security/authorization.ts` grava a tabela e mantém `dreemycards_users.blacklist` em dia na mesma transação. `/admin` → Blacklist usa essa função e aceita qualquer Discord ID válido.
- `importLegacyBlacklist` roda na inicialização (`src/index.ts`) e copia bloqueios antigos do campo legado; é idempotente. Não escreva mais no campo legado diretamente.
- O bloqueio barra interações; não encerra contrato nem suspende salário.
- Regressões em `tests/blacklist.test.ts`.

## Continuidade das correções do beta

Andamento, pendências, decisões e passos de ativação da branch `fix/beta-blockers` ficam em `docs/auditoria-beta/correcoes.md`. Leia esse arquivo antes de continuar e atualize-o a cada commit.

## Pôster da rodada sem bloquear o processo — correção do A-05 (12/11/2026)

- `src/ui/roundPoster.ts`: `roundPoster` e `preseasonPoster` passam por `cachedPoster` (chave por rodada, clubes, URLs de escudo e placares; TTL de 10 min; até 24 entradas) e por uma fila que renderiza uma imagem por vez. Placar novo gera chave nova.
- A codificação usa `canvas.encode` (fora do event loop). **Não volte a usar `canvas.toBuffer` em imagem grande.** O pôster da rodada sai em JPEG (`ROUND_POSTER_FILE = "rodada.jpg"`); a pré-temporada continua em PNG.
- Escudos brancos (`preparedCrest`, até 96) e o fundo com título (`drawRoundBase`) ficam em memória. `clearPosterCache()` esvazia tudo; use nos testes.
- Medido em 1 CPU: de 2,1 s de bloqueio por abertura para cerca de 50 ms (rodada nova) e 0 ms (repetida). Números e limites em `docs/auditoria-beta/correcoes.md`.
- Sem `worker_threads`, sem schema e sem mudança de slash commands. Regressões em `tests/round-poster.test.ts`.
- Pendente: repetir o ensaio de carga de 15 minutos com o pôster no perfil antes de tratar o limite de 22 usuários como validado.

- Overview (A-05, item 10): a imagem sai por `canvas.encode`, com a fila e o cache de `matchMomentum.ts`; `handleOverview` confirma com `deferUpdate` antes de consultar banco ou Discord. Não volte a `toBuffer`.
