# Arquitetura, router, workers, convenções e segurança

> Leia antes de: criar comando/componente, mexer em `interactionCreate.ts`, criar worker, ler/gravar JSON do Prisma, mexer em rate limit/blacklist/admin.
> Outros tópicos: [índice no AGENTS.md](../../AGENTS.md).

## Boot (`src/index.ts`)

`validateRuntimeEnvironment()` → handlers de processo (`unhandledRejection` loga; `uncaughtExceptionMonitor` loga sem impedir a saída — o host supervisiona o reinício) → `connect()` (Prisma) → `initializeWallets` → `initializeClubs` → `importLegacyBlacklist` (copia o bloqueio legado para `dreemysecurity_blacklist`, idempotente) → `new DreemyClient({ intents: [Guilds], allowedMentions: { parse: [], repliedUser: false } })` → `cards2client` (catálogo em `client.catalog`) → `loadDiscordEvents("events")` → `loadDiscordCommands("commands")` → `login` → `installShutdown` (SIGTERM/SIGINT: Discord → Redis → banco, 3 s por etapa, saída forçada em 5 s; `shutdown.ts`).

- Eventos e comandos são carregados por varredura de diretório (`.ts` em dev/tsx, `.js` no build); pasta/arquivo com prefixo `_` é ignorado. Não há registro manual. **Cuidado:** todo arquivo em `src/events/` precisa exportar por padrão uma classe de evento com `execute` (o nome do arquivo é o nome do evento); módulo auxiliar ali derruba o boot com "module.default is not a constructor" (aconteceu em 2026-11-17). Utilitários do router ficam em `controllers/`; `tests/events-loader.test.ts` garante a regra. `deploy-commands.ts` faz a mesma varredura (só em `src/commands`).
- Comando = classe que estende `Command` (`controllers/commandStructure.ts`): `super(nome, descrição, permissões?)`, `buildCommand()`, `handleExecution(client, interaction)`, opcional `handleAutocomplete`; `this.guildOnly()` restringe a servidor.
- Intents: só `Guilds`. Nacionalidade consulta membros pela API REST (exige Server Members Intent no Portal, sem mudar os intents do cliente).

## Workers de segundo plano (iniciados em `events/clientReady.ts`)

| Worker | Arquivo | Intervalo | Função |
| --- | --- | --- | --- |
| `startPlayerRoleSync` | `rp/playerRoles.ts` | 15 s | drena a fila `dreemyrp_role_sync` (cargos de ficha, posição, clube, gênero, Promessa e Influencer) |
| `startPayroll` | `economy/payroll.ts` | 60 s | folha semanal (segunda 00h São Paulo), com recuperação de atraso |
| `startCompetitions` | `competitions/runtime.ts` | 15 s | NPC/defesa/efeitos de competições, prazo de 24 h, tabela, e `drainOutbox` (`competitions/outbox.ts`, fila de avisos com tentativas) |
| `startNationalityRoleRetry` | `rp/nationalityRetry.ts` (reexportado por `rp/nationality.ts`) | espera crescente | repete a entrega de cargo de nacionalidade pendente (até 12 vezes) |
| `startStreetBots` | `rp/streetRuntime.ts` | `BOT_ACTION_MS` (15 s) | NPC joga em amistosos, avisos de defesa, W.O. por inatividade |
| `startOverviewPublisher` | `rp/overviewPublisher.ts` | 15 s | publica o overview final das partidas |
| `startGoalPublisher` | `rp/goalPublisher.ts` | 3 s | fila de comemorações de gol (outbox) |

Todos usam `setInterval(...).unref()`; são idempotentes e recuperam estado após reinício. Timers em memória do amistoso (`streetPlay.ts`) se perdem no reinício; o worker recupera.

## Roteamento de interações (`events/interactionCreate.ts`)

Único ponto de entrada. Ordem: autocomplete → slash (confirmação se o comando declara `ack` → blacklist → cooldown → `handleExecution`) → componentes/modais (`routeComponent`).

- `routeComponent` só roteia customIds com prefixo `rp:`, `admin:`, `street:`, `competition:`, `competicao:`, `register:`, `ficha:look`, `money:look`, `clube:contrato:`. Outros IDs pertencem a collectors locais (que têm guarda própria — **não** responder a eles no router).
- Confirmação antecipada por adesão (`controllers/interactionAck.ts`): slash cujo `Command` declara `ack` recebe `deferReply` antes da blacklist; botões com prefixo adiável (hoje só `rp:overview:`) recebem `deferUpdate` após o filtro `routed`. Modais e `register:open` não são confirmados no router.
- Blacklist é verificada nos componentes roteados (inclusive modais). Todo o roteamento está em um único `try/catch` → `safeReplyError` (followUp efêmero se já respondeu; não sobrescreve painel público). Handler pode lançar; o router registra com `describe()`.

| Prefixo / ID | Handler |
| --- | --- |
| `rp:overview:` | `rp/overviewUi.ts` `handleOverview` (abas do overview) |
| `rp:narrate:` | `rp/narrationUi.ts` `handleNarration` (narradores de NPC) |
| `rp:actor:` | `rp/actorSelection.ts` `handleActorSelection` (modal "Quem executará o lance?") |
| `rp:roll:` | `rp/rollFlow.ts` `handleRpRoll` (botão Rolar) |
| `competicao:hub:`, `competicao:help:` | `competitions/playerPanel.ts` (`/competicao`) |
| `competition:` | `competitions/ui.ts` (botões de tabela/jogos publicados) |
| `admin:flow:` | `controllers/competitionWizard.ts` (assistente da staff) |
| `admin:competition:` | `controllers/competitionAdminPanel.ts` (gerenciar competições no `/admin`) |
| `admin:confirm:` / `admin:cancel:` / `admin:modal:` / `admin:select` | `controllers/adminFlow.ts` / `adminButtons.ts` / `adminUi.ts` (`/admin`) |
| `street:*` | `commands/rp/amistosoCommand.ts` `handleStreetComponent` (lobby, convites, defesa, rolar no lugar) |
| `clube:contrato:` | `controllers/clubOfferFlow.ts` `handleClubOffer` (proposta/contraproposta/aceite de contrato, empréstimo e multa; UI em `rp/clubOfferUi.ts`) |
| `register:open`, `register:modal` | `components/registerComponents.ts` |
| `ficha:look`, `money:look` (+ modais) | `rp/sheetLook.ts`, `controllers/moneyUi.ts` |

Collectors locais (`controllers/collectorController.ts`: `allowedUserIds`, `customIds`, `time` 60 s, trava `busy`, `multiple`, `onEnd`): `/admin`, `/match`, `/pack`, `/shop`, `/ficha`, `/elenco`, `/help`, `/obter`, `/time`; `/clube` usa collector próprio. Erro do collector é logado com `customId`, `userId`, `messageId`, `channelId`.

Cooldown de slash: `COMMAND_COOLDOWNS_MS` (`config/economy.ts`; hoje `time` 10 s, `match` 15 s) via `security/rateLimit.redis.ts` (Redis com `REDIS_URL`, senão memória). Falhas antecipadas liberam o cooldown com `await resetCooldown` (`security/rateLimit.ts`), que remove a mesma chave no Redis e na memória.

## Infraestrutura comum

| Arquivo | Papel |
| --- | --- |
| `client.ts` | `DreemyClient` (Client + `prisma` + `slash_commands` + `catalog`); carrega eventos/comandos por varredura |
| `controllers/databaseProvider.ts` | `PrismaClient` singleton (`connect`, `prisma`) |
| `functions/logger.ts`, `pagination.ts`, `random.ts` | log colorido, `pageOf` (paginação), `weightedPick` (sorteio ponderado) |
| `security/audit.ts` | `audit()` → `dreemycards_audit` |
| `shutdown.ts` | `installShutdown(steps)`: encerramento limpo com limite por etapa (A-14) |
| `functions/userError.ts` | `userErrorText(error, contexto)`: o texto mostrado ao jogador nunca é `error.message` cru de erro técnico (A-19) |
| `functions/randomSequence.ts` | sequência aleatória por ação reaproveitada no retry de transação (ver [confiabilidade.md](confiabilidade.md)) |
| `services/` | camada de serviço nova (`lineupService.ts`); `rp/*Service.ts`, `competitions/*Service.ts` e `economy/*` seguem o mesmo contrato |

## Camadas

`commands/*` adapta Discord (lê opções, chama serviço, monta embed/menu) → serviços (`rp/sheetService.ts`, `rp/clubService.ts`, `competitions/*Service.ts`, `economy/*`) recebem `PrismaClient | Tx`, nunca `Interaction`, devolvem dado ou `ServiceResult` → Prisma. Movimento de dinheiro só em `financialTransaction` (`economy/wallet.ts`, Serializable + retry de P2034/P2002, sem efeito Discord dentro). Comandos já refatorados (ficha, clube, campeonato-admin) não chamam `client.prisma.<modelo>.<método>` diretamente.

## Convenções

- Prettier: 4 espaços, `printWidth` 140, aspas duplas, trailing comma; `prisma/` e `assets/` fora. ESLint flat config.
- **CRLF local × CI**: no Windows (`core.autocrlf=true`) `npm run format:check` acusa ~80 arquivos só por fim de linha; no CI (Linux) passa. **Não** rodar `prettier --write` por causa disso.
- Textos de usuário em pt-BR. Mensagem de erro ao jogador: em um `catch`, use `userErrorText(error, contexto)` (nunca `error.message` direto; erro técnico vira texto genérico e vai para o log). Erros: `replyError` (efêmero ❌) / `replySceneError` (embed vermelho com "comando: `/...`") / `replySuccess` — tratam deferred/replied; não usar `interaction.reply` manual para erro.
- Dinheiro: `BigInt` em banco/cálculo; `formatMoney` só para exibição (`ui/theme.ts`).
- JSON do Prisma: escrita com `as unknown as InputJsonValue` (ou `json()` de `competitions/config.ts`); **leitura sempre por leitor** (`competitions/json.ts`, `rp/stateJson.ts`) — veja a seção "Refatoração de arquitetura" abaixo.
- Imports relativos (sem alias); comandos em `commands/<grupo>/<nome>Command.ts`; eventos como classe com `execute()`.
- Cores: `COLORS`/`RARITY_COLORS` em `ui/theme.ts`; competições têm cores próprias em `controllers/competitionHelpUi.ts`.
- Sem migrations: mudança de schema exige `npm run prisma:push` no banco alvo antes de publicar código que use a coluna.

## Segurança

- Blacklist: fonte única `dreemysecurity_blacklist` por Discord ID (vale para quem só tem ficha de RP); `isUserBlacklisted`/`setUserBlacklisted` em `security/authorization.ts`; o campo `dreemycards_users.blacklist` é legado, mantido em dia pela mesma função. Bloqueia todos os comandos e componentes roteados.
- `/admin` e `/campeonato-admin`: só em guild configurada (`DISCORD_GUILD_ID` + `ADMIN_GUILD_IDS`) **e** permissão Administrator (`isAdminInteraction`); resposta efêmera.
- Ações administrativas passam por `audit()` → `dreemycards_audit` (falha de gravação não bloqueia).
- Menções: `allowedMentions` global vazio; NPCs nunca são alvo de menção (`security/rpMentions.ts` `safeRpMentions`).
- Imagens remotas: apenas `https`, com bloqueio de endereço privado, limite de 5 MB/2 Mpx (`ui/remoteImage.ts`); banner da ficha via `parseBannerUrl`.
- Segredos só no `.env` (nunca no código). `DISCORD_CLIENT_ID` validado como numérico.

## Modelo de dados (`prisma/schema.prisma`, sem migrations)

Prefixos: `dreemycards_*` = cartas/legado · `dreemyeconomy_*` = carteiras/finanças · `dreemyrp_*` = roleplay · `dreemycompetitions_*` = competições.

- Cartas: `dreemycards_utils`, `dreemycards_players` (catálogo), `dreemycards_users`, `dreemycards_buttons`, `dreemycards_selectMenu`, `dreemycards_matches`, `dreemycards_audit`.
- Segurança: `dreemysecurity_blacklist` (`discordId`, `actorId`, `createdAt`).
- Economia: `dreemyeconomy_{wallets,ledger,clubs,seasons,salary_awards,contracts,offers,loans}` (ver [economia-clubes.md](economia-clubes.md)).
- RP: `dreemyrp_{sheets,sheet_archive,promise_rolls,role_sync,influencers,clubs,members,invites,fixtures,lives,street_matches}` (ver [ficha.md](ficha.md), [partidas.md](partidas.md)).
- Competições: `dreemycompetitions_{npcs,editions,participants,fixtures,results,entitlements,outbox}` (ver [competicoes.md](competicoes.md)).
- Campos `Json` flexíveis (**leitura só por leitor**): `jogadores`, `vantages`, `functionalities` (look do money), `dice`, `stats` (look/identidade/nacionalidade da ficha), `state` (partidas e amistosos), `details` (audit), `config`/`workflow` (edições), `lineup`/`result` (jogos de competição).

## Testes relacionados

`tests/interaction-resilience.test.ts`, `json-readers.test.ts`, `events-loader.test.ts`, `security.test.ts`, `rate-limit-atomic.test.ts`, `deploy-environment.test.ts`, `remote-image*.test.ts`, `rp-mentions.test.ts`, `blacklist.test.ts`, `shutdown.test.ts`, `transaction-retry.test.ts`, `user-error.test.ts`. O Jest roda `tests/` e `src/_tests/` (ver [confiabilidade.md](confiabilidade.md)).

## Registro datado (regras e decisões)

### Refatoração de arquitetura — 05/11/2026

Regras que valem para qualquer mudança daqui em diante. Ativação: build e reinício; sem schema, sem `prisma:push`, sem `npm run deploy`, sem mudança visual no Discord.

#### Histórico dos passos

1. **Ficha** — `src/rp/sheetService.ts`: `respecPrice`, `respecSheet` (débito da carteira e update da ficha na mesma `financialTransaction`). `fichaCommand.ts` não chama mais métodos Prisma.
2. **Clube** — `src/rp/clubService.ts`: leituras do painel (`clubByName`, `vacantClubs`, `clubFinance`, `pendingOffersFor`) e mutações embrulhadas em `ServiceResult<T>` (`{ ok: true; data } | { ok: false; cause }`) sobre `src/economy/clubs.ts`. A regra financeira continua em `economy/clubs.ts`.
3. **Competições** — fachadas `src/competitions/editionService.ts` (edição, faixas, prêmio, desempate; `resolveZoneDestination` puro), `calendarService.ts` (reexporta `service.ts`) e `resultService.ts` (`adjustPrizeFromText` valida o valor assinado). `campeonatoAdminCommand.ts` só despacha para elas.
4. **Router** — `interactionCreate.ts` envolve todo o roteamento de componentes/modais num único `try/catch`; `safeReplyError` usa `followUp` efêmero quando o componente já foi adiado/respondido (não sobrescreve o painel público) e `replyError` em slash. Logs com `describe()` (`type`, `customId`, `userId`, `guildId`, `channelId`). `collectorController.ts` loga o erro real com `customId`, `userId`, `messageId`, `channelId`. Testes em `tests/interaction-resilience.test.ts`.
5. **Blindagem de JSON** — leitores tipados em tempo de execução para todo campo `Json` lido do Prisma em `src/competitions/`, `src/rp/` e `src/commands/`; cerca de 45 casts substituídos. Testes em `tests/json-readers.test.ts`.

#### Camadas

- `src/commands/*` adapta Discord: lê opções, chama serviço, monta embed/menu. Não chama `client.prisma.<modelo>.<método>` diretamente em comandos já refatorados (ficha, clube, campeonato-admin); passa `client.prisma` ao serviço.
- Serviços (`rp/sheetService.ts`, `rp/clubService.ts`, `competitions/*Service.ts`, `economy/*`) recebem `PrismaClient | Tx`, nunca `Interaction`, e devolvem dado ou `ServiceResult`; textos de erro de regra ficam no serviço.
- Movimento de dinheiro sempre dentro de `financialTransaction` (`Serializable`, retry de P2034/P2002), sem efeito Discord dentro da transação.
- Handler de componente pode lançar: o router responde e registra. Não engolir exceção com `catch {}`; logue o erro e o contexto da interação.

#### Leitores de JSON (obrigatório)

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

#### Contrato de resiliência para um leitor novo

- Recebe `unknown` e um `context` opcional (`"fixture:<uuid>"`, `"street:<uuid>"`, `"lives:<uuid>"`); nunca lança.
- Estado vazio normal do schema (`@default("{}")` ou coluna nullable) devolve o fallback sem aviso. Dado não-objeto, corrompido ou legado incompleto emite `warnJson(reader, motivo, context)` → `console.warn("[jsonReader] <leitor>: <motivo> (<context>)")`, deduplicado por processo (`src/functions/jsonGuards.ts`; `resetJsonWarnings()` nos testes).
- Fallback: valor neutro que não libera efeito (rodada 0, `ready: false`, lado/estado ausente). Se não existe fallback seguro para o agregado inteiro (estado de partida), devolva `null` e trate no chamador com a mensagem de erro já existente.
- Devolva a mesma referência quando o JSON é válido: chamadores mutam o estado e regravam com CAS (`updatedAt`/revisão).
- `as` só dentro do leitor, depois do guard. Exceção aceita: estreitar em memória um valor já tipado (`ctx.state as StreetMatchState` em `rp/rollFlow.ts`, protegido por `"npcRosters" in`/`"homePlayers" in`).
- Teste o leitor em `tests/json-readers.test.ts` com JSON válido, legado/parcial, corrompido e `null`/`undefined`.

#### Fora do escopo desta etapa

- `configOf` (`competitions/config.ts`) ainda mescla com spread e cast; `validateConfig` só roda nas ações de staff.
- `sheets.stats` (lido por `parseSheetLook` e pelos leitores de nacionalidade), `vantages`, `jogadores` e `functionalities` não foram revisados nesta etapa.
- `src/config/economy.ts` já falhava em `prettier --check` no `HEAD`; não foi tocado.


