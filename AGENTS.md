# Diretrizes de Engenharia, Arquitetura e Confiabilidade (DreemyCards)

Estas regras são obrigatórias em todas as sessões de desenvolvimento, refatoração ou correção de bugs neste repositório.

## 1. Fluxo de Trabalho: Spec-Driven + TDD
- **Especificação Antes do Código:** Nunca implemente uma mecânica nova direto em TypeScript. Apresente primeiro um plano curto contendo: impacto no `schema.prisma`, estados possíveis dos registros e comportamento em caso de erro ou cancelamento. Só escreva código após aprovação.
- **TDD em Regras de Negócio (`services/`):**
  1. **Red (Testes Primeiro):** Crie ou atualize o arquivo `.test.ts` cobrindo o fluxo principal, limites de borda e cenários de erro/concorrência *antes* da implementação. Rode os testes para confirmar a falha e aguarde aprovação.
  2. **Green (Implementação):** Escreva o código mínimo para passar nos testes. **É proibido apagar, comentar ou afrouxar asserções de testes** para fazê-los passar.
  3. **Refactor:** Limpe a estrutura mantendo a suíte verde.

## 2. Arquitetura e Controle de Complexidade
- **Separação Estrita de Camadas:**
  - **Handlers (`commands/`, `interactions/`):** Apenas validam entrada/permissões, confirmam a interação (`deferReply` / `deferUpdate`), chamam um **Service** e montam a resposta. É proibido colocar queries do Prisma, regras de economia ou renderização de Canvas diretamente nos handlers.
  - **Services (`services/`):** Concentram regras de negócio puras e orquestração de transações.
- **Limite de Tamanho:** Mantenha arquivos com **no máximo 300 linhas** e responsabilidade única. Se uma alteração ultrapassar esse limite ou misturar domínios, divida o módulo antes de continuar.
- **Reuso Obrigatório:** Antes de criar filas, caches, formatadores ou wrappers de banco, pesquise em `src/` se já existe abstração semelhante (ex.: fila e cache de renderização). Não duplique infraestrutura.
- **Tipagem Estrita:** Zero `any` (explícito ou implícito) e zero casts inseguros (`as Tipo` ou `as unknown as Tipo`) para silenciar o compilador. Valide entradas externas em tempo de execução.

## 3. Confiabilidade, Concorrência e SRE
- **Janela de 3s do Discord:** Toda interação que consulta banco, Redis ou rede externa deve executar `deferReply` ou `deferUpdate` imediatamente antes de qualquer operação de I/O.
- **Event Loop e Canvas:** Nunca bloqueie a thread principal. Use sempre `canvas.encode("png")` de forma assíncrona combinado com fila sequencial e cache. **É proibido usar `canvas.toBuffer()`** (síncrono).
- **Transações e Banco de Dados:**
  - **Nunca mantenha uma `$transaction` do Prisma aberta** enquanto aguarda resposta da API do Discord, Redis ou geração de imagem.
  - Operações financeiras, de inventário ou progresso sob disputa devem ser idempotentes e contar com repetição (*retry*) em caso de deadlock ou conflito de escrita.
- **Resiliência e Infraestrutura:**
  - Considere falhas de serviços externos (Redis fora do ar, canal deletado/403/404 no Discord) como cenários normais; aplique fallback ou descarte controlado sem travar filas globais.
  - Preserve o encerramento limpo (`SIGTERM` / `SIGINT`) e respeite o teto de memória do ambiente de hospedagem (buffers de imagem em cache devem ter limite/expiração).

## 4. Portão de Qualidade (Definition of Done)
- Nenhuma tarefa está concluída enquanto `typecheck`, `lint` e a suíte completa de testes (`npm run check`) não passarem sem erros.
- Nunca exponha stack traces ou erros crus do Prisma/Discord ao usuário final; retorne mensagens seguras e registre o detalhe técnico nos logs.

---

# Índice do projeto (DreemyCards + DreemyChampions)

> Bot de Discord com dois sistemas entrelaçados: **(1) DreemyCards** (economia de cartas de futebol) e **(2) DreemyChampions** (roleplay de futebol ao vivo, clubes, competições). Idioma de usuário: **pt-BR**.
> Última revisão: 2026-11-16 · base `a302918` · coerência com o código checada por `npm run docs:check`.

## Como usar este índice (economiza tokens)

1. As regras acima valem sempre. 2. Ache o assunto na tabela abaixo. 3. Abra **apenas** o tópico correspondente em `docs/topicos/`: mapa de arquivos, regras vigentes, armadilhas, testes e o registro datado das decisões. 4. Só então abra o código. Não leia `docs/codebase/*.md` (instantâneo antigo), `plan/` nem `docs/auditoria-beta/` a menos que o tópico mande.

## Quero mexer em… → leia

| Assunto | Tópico | Código principal |
| --- | --- | --- |
| Boot, router de interações, workers, camadas, convenções, segurança, leitores de JSON, modelo de dados | [arquitetura](docs/topicos/arquitetura.md) | `src/index.ts`, `src/events/interactionCreate.ts`, `src/controllers/collectorController.ts`, `src/competitions/json.ts`, `src/rp/stateJson.ts` |
| Fila/outbox, rate limit e Redis, retry de transação, encerramento, erro ao jogador, blacklist, capacidade/memória, auditoria beta, pacote cirúrgico, dívida vs. regras | [confiabilidade](docs/topicos/confiabilidade.md) | `src/economy/wallet.ts`, `src/shutdown.ts`, `src/competitions/outbox.ts`, `src/security/`, `docs/auditoria-beta/` |
| Cartas, packs, loja, `/obter`, escalação, `/match` de cartas, catálogo | [cartas](docs/topicos/cartas.md) | `src/controllers/*Manager.ts`, `src/services/lineupService.ts`, `src/commands/economy/`, `src/config/economy.ts` |
| Carteira, ledger, clubes, contratos, mercado (transferência, empréstimo, multa), folha, temporada, `/clube`, `/money` | [economia-clubes](docs/topicos/economia-clubes.md) | `src/economy/`, `src/rp/clubService.ts`, `src/rp/clubOfferUi.ts`, `src/config/clubEconomy.ts` |
| Ficha, treino/XP, Promessa, reset/encerrar, nacionalidade, cargos Discord, carreira | [ficha](docs/topicos/ficha.md) | `src/commands/rp/fichaCommand.ts`, `src/rp/sheet*.ts`, `store.ts`, `promise.ts`, `nationality.ts`, `playerRoles.ts` |
| Motor de partida, amistoso, PvE, ações de bola, defesa, rolagem por botão, W.O., narradores, gols, overview | [partidas](docs/topicos/partidas.md) | `src/rp/engine.ts`, `street*.ts`, `rollFlow.ts`, `narration*.ts`, `src/config/rp.ts` |
| Campeonatos, `/competicao`, `/campeonato-admin`, assistente da staff, pênaltis, rankings, prêmios | [competicoes](docs/topicos/competicoes.md) | `src/competitions/`, `src/controllers/competition*.ts` |
| `/admin`, `/help`, tema/embeds, Canvas, assets | [admin-ui](docs/topicos/admin-ui.md) | `src/controllers/admin*.ts`, `helpUi.ts`, `src/ui/`, `assets/` |
| `.env`, scripts, testes/CI, build/deploy, host, higiene do repositório | [ambiente-deploy](docs/topicos/ambiente-deploy.md) | `package.json`, `scripts/`, `squarecloud.app`, `.github/workflows/ci.yml`, `prisma/schema.prisma` |
| Linha do tempo (data → decisão → onde está) | [linha-do-tempo](docs/topicos/linha-do-tempo.md) | — |

Para humanos: `README.md` (instalação e visão geral).

## Mapa de slash commands (28)

| Grupo | Comandos → arquivo (`src/commands/…`) | Tópico |
| --- | --- | --- |
| Cartas/economia | `/pack` `/shop` `/match` `/historico` `/money` → `economy/*Command.ts`; `/registrar` `/obter` `/elenco` `/position` `/time` → `utils/*Command.ts` | cartas |
| Ficha/clube | `/ficha` `/clube` `/previa-contratacao` → `rp/` | ficha, economia-clubes |
| Partidas | `/amistoso` `/partida` `/passe` `/correr` `/dominar` `/drible` `/cabeceio` `/chute` `/goleiro` `/bola-parada` `/defender` → `rp/` | partidas |
| Competições | `/competicao` → `rp/` (ações do jogador em `rp/campeonatoCommand.ts`, que **não** é slash command); `/campeonato-admin` → `admin/` | competicoes |
| Staff/ajuda | `/admin` → `admin/`; `/help` → `utils/` | admin-ui |

Mudou nome/subcomando/opção de algum deles → `npm run deploy` (e atualize `/help`).

## Stack e comandos essenciais

Node ≥ 24 · TypeScript 5.9 strict (CommonJS) · discord.js v14 · Prisma 6/PostgreSQL · `@napi-rs/canvas` · Redis opcional · Jest 30. `npm run dev` · `npm run check` (typecheck+lint+docs:check+test) · `npm run build` · `npm run deploy` · `npm run prisma:push` (**sem migrations**). Lista completa, variáveis de ambiente e host (1 GB): [ambiente-deploy](docs/topicos/ambiente-deploy.md).

## Regras específicas deste projeto (complementam as regras de engenharia acima)

1. **Pastas das regras na prática**: "handlers (`commands/`, interactions/)" = `commands/`, `events/`, `components/` e `controllers/`; "services" = `services/`, `rp/*Service.ts`, `competitions/*Service.ts` e `economy/*` (recebem `PrismaClient | Tx`, nunca `Interaction`; erros de regra em `ServiceResult`). Comandos de ficha, clube e campeonato-admin já seguem a separação; os demais ainda têm Prisma direto (dívida em [confiabilidade](docs/topicos/confiabilidade.md)): novo código **não** repete isso.
2. **JSON do Prisma — leitura**: proibido `as` direto em campo `Json` lido do banco. Use leitor de `src/competitions/json.ts` ou `src/rp/stateJson.ts`; campo novo ganha leitor próprio + teste em `tests/json-readers.test.ts`. **Escrita**: helper `json()` de `competitions/config.ts`, sem novo cast inline.
3. **Dinheiro**: `BigInt`; todo gasto/receita via `src/economy/wallet.ts` dentro de `financialTransaction` (Serializable, retry de P2034/P2002/deadlock); nunca `dreemycards_users.money` (legado). `formatMoney` só para exibição.
4. **Router**: customIds novos precisam de prefixo roteado (`rp:`, `admin:`, `street:`, `competition:`, `competicao:`, `register:`, `clube:contrato:`…) ou de collector local. Não responder duas vezes a IDs de collector. Não engolir exceção com `catch {}` — o router responde e loga; ao jogador, só `userErrorText(error, contexto)`.
5. **Uma partida por pessoa** (inclui narração): `assertFreeForMatch`; estado de partida só muda por `mutateStreetMatch`/CAS (nunca regravar snapshot antigo).
6. **Rolagem de dado só no clique** do botão Rolar (NPC rola sozinho); a defesa não sorteia de novo o ataque.
7. **Schema**: mudou `prisma/schema.prisma` → `npm run prisma:push` no banco alvo **antes** de publicar o código (P2021/P2022 se faltar); depois de puxar mudança de schema, rode `npx prisma generate` (senão o typecheck acusa modelo inexistente).
8. **Textos em pt-BR**; erros via `replyError`/`replySceneError`/`replySuccess` (`src/ui/theme.ts`).
9. **Prettier no Windows**: `format:check` acusa CRLF em dezenas de arquivos; é falso positivo (CI usa LF). Não rode `prettier --write` por causa disso.
10. **Não acessar nem alterar dados de produção** sem pedido explícito; `verify:economy` e `scripts/audit-beta/` só em banco/schema de teste.

## Manter a documentação atualizada (obrigatório)

Toda mudança de código só está pronta quando a documentação acompanha. Antes de finalizar, rode `npm run docs:check` (também parte de `npm run check` e do CI): falha se um slash command, módulo de `src/`, tabela Prisma, script npm ou caminho citado estiver sem documentação ou não existir mais, e se o `.cursor/rules/dreemy-engineering.mdc` divergir do bloco de regras deste arquivo.

| Se você… | Atualize |
| --- | --- |
| criou/removeu/renomeou um slash command | mapa de comandos deste arquivo (e o número no título), página de `/help` (`helpUi.ts`), tópico do assunto; lembrar `npm run deploy` |
| criou um arquivo em `src/` | mapa de arquivos do tópico correspondente |
| mudou regra, constante ou tomou decisão com o usuário | "Regras vigentes" do tópico **e** uma entrada datada em "Registro datado" **e** uma linha em [linha-do-tempo](docs/topicos/linha-do-tempo.md) |
| mudou o schema Prisma | "Modelo de dados" em [arquitetura](docs/topicos/arquitetura.md) e o tópico do assunto; lembrar `prisma:push` |
| criou worker, prefixo de customId ou handler | tabelas de [arquitetura](docs/topicos/arquitetura.md) |
| corrigiu achado de confiabilidade ou mexeu em fila/Redis/transação/memória | [confiabilidade](docs/topicos/confiabilidade.md) (e `docs/auditoria-beta/correcoes.md` se for do pacote do beta) |
| mudou script npm, variável de ambiente, CI ou host | [ambiente-deploy](docs/topicos/ambiente-deploy.md) e `.env.example` |
| mudou as regras de engenharia (bloco acima) | o `.cursor/rules/dreemy-engineering.mdc` (mesmo texto; `CLAUDE.md` já importa este arquivo) |
| criou/renomeou teste | seção "Testes" do tópico |

Como escrever: cada fato mora em **um** tópico (os demais apontam); este arquivo continua curto; datas absolutas (`AAAA-MM-DD`) e, quando uma decisão nova substitui uma antiga, corrija "Regras vigentes" e marque o registro antigo como superado (vale o mais recente); sem contagem de testes/linhas/arquivos (envelhecem — `npm run check`), exceto as que o `docs:check` valida; diga "não implementado", "não testado ao vivo" ou "a confirmar" quando for o caso, e nunca afirme que algo foi implantado sem confirmação; armadilha descoberta entra em "Cuidados" do tópico. Documentos de entrega pontual em `docs/*.md`, `docs/rp/` e `plan/` são históricos, não o estado atual.

## Ativação de uma entrega

Padrão: build → reiniciar. Acrescente `npm run deploy` se mudou definição de slash command; `npm run prisma:push` se mudou schema. Cada tópico registra o estado de ativação das entregas passadas. Nada deste repositório é implantado automaticamente.

## Pendências conhecidas

- **Dívida em relação às regras de engenharia** (arquivos > 300 linhas, casts, Prisma em handlers; `toBuffer` zerado em 2026-11-17). As regras valem para código novo e alterado; o antigo é ajustado quando tocado: retrato em [confiabilidade](docs/topicos/confiabilidade.md); plano de execução em `plan/divida-regras-engenharia-2026-11-16.md`.
- **Pacote cirúrgico do beta**: grupos 1–4 feitos (`plan/beta-cirurgico-2026-11-13.md`); os defeitos conhecidos da auditoria completa (R02, R05, R07, R08, R09, R11, R13, R14) estão afirmados em `src/_tests/beta/known-defects/` até serem corrigidos.
- Regras de transferência de 30/10 (janelas automáticas, 125 %, máx. 3 trocas) e lesão durante a partida: aprovadas, **não implementadas**.
- Novo ensaio de carga com o pôster corrigido, ensaio com Redis real e conferência visual no Discord: **não feitos** (o limite de 22 usuários segue estimativa).
- Higiene: `docs/codebase/*.md` é instantâneo antigo.
- `configOf` (`competitions/config.ts`), `sheets.stats`, `vantages`, `jogadores`, `functionalities` ainda sem leitor tipado.
