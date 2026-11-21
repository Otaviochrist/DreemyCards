# Confiabilidade (SRE): auditoria beta, correções A-xx e pacote cirúrgico

> Leia antes de: mexer em fila/outbox, rate limit/Redis, transações e retry, encerramento do processo, renderização de imagem, mensagens de erro ao jogador, blacklist, capacidade/memória do host, ou ao continuar o pacote cirúrgico do beta.
> As **regras** obrigatórias (TDD, camadas, 300 linhas, tipagem, SRE) estão no topo do [AGENTS.md](../../AGENTS.md); este tópico guarda o **estado do código** que as regras produziram e o que ainda falta.

## Mapa de arquivos

| Arquivo | Papel |
| --- | --- |
| `economy/wallet.ts` | `financialTransaction` com retry (até 6 tentativas) de P2034, P2002 e deadlock 40P01, espera aleatória até 400 ms (A-07, A-08); repete a sequência aleatória da ação via `replayRandomSequence` |
| `functions/randomSequence.ts`, `rp/rollRandom.ts` | contexto aleatório por ação (AsyncLocalStorage): o retry de uma transação reproduz os mesmos sorteios; só o commit avança o cursor externo (A22 do pacote cirúrgico) |
| `functions/userError.ts` | `userErrorText(error, contexto)`: erro de regra (texto pt-BR) passa; erro técnico (Prisma, Discord, rede) vira texto genérico e vai para o log (A-19) |
| `shutdown.ts` | `installShutdown`: SIGTERM/SIGINT encerram Discord → Redis → banco, cada etapa com limite de 3 s e saída forçada em 5 s (A-14); instalado em `index.ts` |
| `security/rateLimit.redis.ts` | Redis com limite de 500 ms por comando e 1 s para conectar, sem fila offline nem reenvio, disjuntor de 5 s, reconexão em segundo plano; sem Redis ou em falha, memória local (A-04) |
| `security/authorization.ts` | blacklist por Discord ID na tabela `dreemysecurity_blacklist`; `setUserBlacklisted`, `importLegacyBlacklist` (A-01) |
| `competitions/outbox.ts` | fila `dreemycompetitions_outbox`: `drainOutbox`, `deliverOutboxItem`, `classifyDeliveryError`, `retryDelayMs` (A-02) |
| `economy/loans.ts` | `processLoans` isola cada empréstimo vencido; `LoanInconsistencyError` deixa só aquele pendente (A-06) |
| `rp/nationality*.ts` | consulta de vagas fora da transação, retrato de 10 s, fila por seleção, nova tentativa automática do cargo (A-09, A-10) |
| `ui/roundPoster.ts`, `ui/matchMomentum.ts`, `ui/competitionTable.ts` | pôster da rodada com cache + fila + `canvas.encode` (A-05); overview com fila/cache e `deferUpdate` antes de consultar (item 10) |
| `controllers/collectorController.ts` | só o callback que adquiriu a trava `busy` a libera; confirmação (defer) antes da consulta à blacklist (A02 do pacote cirúrgico) |
| `services/lineupService.ts` | `/position` e editor do `/time` usam o mesmo serviço transacional (A01 do pacote cirúrgico); ver [cartas.md](cartas.md) |
| `scripts/audit-beta/` | reprodutores contra **PostgreSQL real** (`authz`, `delivery`, `economy`, `nationality`, `participation`, `settlement`, `competitions`, `ratelimit*`, `render`, `load`, `run-curve.sh`); cada um cria e apaga um schema `audit_*` |

## Regras de SRE detalhadas (12/11/2026, origem: auditoria beta)

Complementam o bloco de regras do AGENTS.md. Ao propor mudança, diga como ela se comporta com serviço externo lento/fora do ar e o custo de memória e de event loop.

1. **Caminho triste primeiro.** Toda chamada externa tem limite de tempo explícito. Filas e workers tratam falha definitiva (canal apagado, permissão perdida, registro removido) com contador de tentativas, espera crescente e descarte do item; item que falha nunca segura os seguintes. A falha de um registro não derruba o lote (isole, registre, avise a staff, siga).
2. **3 segundos do Discord.** Confirmar a interação antes de I/O; meta de confirmação p99 < 2 s. Trabalho pesado (Canvas, cálculo longo) exige `deferReply` e, acima de 100 ms de CPU, cache/`worker_threads`/segundo plano.
3. **Visão sistêmica.** Antes de apagar/encerrar registro (saída de clube, reset de ficha, clube sem dono) verifique empréstimos, contratos, folha, propostas e partidas. Ações de staff alcançam qualquer Discord ID. Escrita concorrente usa `financialTransaction` e está pronta para P2034/P2002/40P01. Nunca manter transação aberta esperando o Discord (A-09, A-15).
4. **Memória.** Produção tem de 512 MB a 1 GB; abaixo de 512 MB o processo morre na primeira imagem pesada (A-03). Carregamento tardio (`await import`) quando couber; cache sempre com TTL e tamanho máximo.

## Correções feitas (achados A-xx de `docs/auditoria-beta/`)

| Achado | Resumo do que o código faz hoje | Ativação |
| --- | --- | --- |
| A-01 Blacklist | tabela `dreemysecurity_blacklist` por Discord ID (vale para quem só tem ficha de RP); legado copiado na inicialização; bloqueio barra interações, não encerra contrato nem suspende salário | `prisma:push` |
| A-02 Fila de avisos | colunas `attempts`, `nextAttemptAt`, `lastError`; transitória reagenda 30 s dobrando até 30 min, 8ª tentativa vira `failed`; canal apagado/sem permissão (10003, 10004, 50001, 50013) descarta todos os avisos daquele canal; envio cortado em 20 s. Reenviar: `status='pending'`, `attempts=0`, `nextAttemptAt=now()` | `prisma:push` |
| A-03 Memória | `squarecloud.app` com `MEMORY=1024` | conferir no painel do host |
| A-04 Redis fora do ar | ver `rateLimit.redis.ts` acima; limite: durante a queda cada processo conta sozinho (um uso extra de `/time`/`/match` na transição) | build + reinício |
| A-05 Pôster | cache (chave por rodada, clubes, escudos, placares; TTL 10 min; 24 entradas), fila de uma imagem por vez, JPEG (`ROUND_POSTER_FILE`; pré-temporada segue PNG), `clearPosterCache()` para testes; ~2,1 s de bloqueio → ~50 ms | build + reinício |
| A-06 Empréstimo inconsistente | pendência registrada uma vez em log e em `dreemycards_audit` (`loan.blocked`); relatório econômico do `/admin` lista vencidos há mais de 5 min; erro de banco ainda interrompe o ciclo (de propósito, para a folha não avançar sem o retorno). Reparo manual: marcar `returnedAt` no empréstimo e `endedAt` no contrato de destino | build + reinício |
| A-07/A-08 Deadlock/conflito | retry em `financialTransaction` (acima) | — |
| A-09/A-10 Nacionalidade | ver [ficha.md](ficha.md) | `prisma:push` não necessário |
| A-12 Higiene / A-13 `npm audit` | saída acidental e zip saíram do versionamento (`bot.log` só em 2026-11-16, ver [ambiente-deploy](ambiente-deploy.md)); discord.js 14.28.1 e undici 6.29.1 | — |
| A-14 Encerramento limpo | `shutdown.ts` | build + reinício |
| A-19 Mensagem técnica | `userErrorText` nos nove pontos que repassavam `error.message` | — |

Não corrigidos por decisão ou por serem débito aceitável: A-15 (transação aberta durante chamada ao Discord, refatoração gradual), A-18 (aviso público repetido após falha), e as decisões de produto A-11 (privacidade dos contratos), A-16 (regras de 30/10) e A-17 (renda de quem não tem clube).

## Capacidade medida (12/11/2026, harness isolado, Discord simulado)

Estável até 32 usuários simultâneos em 2 min; reprovado em 64. Ensaios de 15 min: **com** o pôster (código antes da A-05) reprovou a 22 e 32 usuários (p99 de confirmação 2,4 s contra meta de 2,0 s); **sem** o pôster passou (p99 0,22 s, RSS ~300–314 MB). RSS com 22 usuários ~443–497 MB. **O novo ensaio de 15 min com o pôster corrigido ainda não foi feito**: o limite de 22 usuários continua estimativa. Detalhes em `docs/auditoria-beta/capacidade.md`.

## Pacote cirúrgico do beta (`plan/beta-cirurgico-2026-11-13.md`)

Numeração própria (A01, A02, A22, R01…R12), de outra rodada de auditoria (`plan/process-auditoria-beta-v1.md`); **não confundir com os A-xx acima**. Fluxo: Red → aprovação → Green → refactor, um commit por grupo, `npm run check` com saída 0 sem `--forceExit`.

- **Grupo 1 — feito** (`8b0fdc0`): A01 `services/lineupService.ts`; A02 trava do collector; A22 `randomSequence.ts`. Testes em `src/_tests/beta/` (`position`, `collector`, `roll-random`), incluídos nos `roots` do Jest e excluídos do build.
- **Grupo 2 — feito** (2026-11-17, branch `fix/beta-grupo2`): A05 confirmação por adesão no router (`controllers/interactionAck.ts`: `Command.ack` e prefixos de botão adiáveis; hoje só `/position` e `rp:overview:`), blacklist num único ponto com erro de consulta logado e mensagem segura; A06 `competitions/runtime.ts` isola erro por partida e por lobby e sempre drena a outbox; A20 `resetCooldown` (`security/rateLimit.ts`) libera a mesma chave Redis/memória que o router consome (antes limpava outro mapa e não tinha efeito). Testes `router-ack`, `competition-runtime`, `cooldown`. Não testado ao vivo.
- **Grupo 3 — feito** (2026-11-17): `ui/renderCache.ts` é o cache único de imagens (TTL, entradas, bytes; fila de uma renderização por vez para o processo inteiro), usado pelo pôster e pela tabela; `competitionTable.ts` usa `canvas.encode("png")`. `cavarFalta`/`cavador_falta` ocultos das escolhas novas (A24; ver [ficha.md](ficha.md)). Testes `render-cache`, `competition-table`, `hidden-choices`. Não testado ao vivo.
- **Grupo 4 — feito** (2026-11-17): as reproduções da auditoria completa (`docs/auditoria-completa-2026-11-13.md`) foram integradas à suíte. Só testes e documentação.
  - Corrigidas (a reprodução original foi substituída pelo teste que comprova a correção): R01 → `src/_tests/beta/collector.test.ts`; R03 → `router-ack.test.ts`; R04 → `competition-runtime.test.ts`; R06 → `cooldown.test.ts`; R10 → `roll-random.test.ts`; R12 → `position.test.ts`.
  - **Defeitos conhecidos** (afirmam o defeito que continua; quem corrigir inverte o teste junto), em `src/_tests/beta/known-defects/`: R02 → `collector-router.test.ts` (handler já iniciado roda após o fim do collector); R05 e R14 → `competitions.test.ts` (worker sem paginação deixa o 101º jogo sem visita; aviso de lobby expirado se perde se a outbox falha); R07 e R09 → `match-engine.test.ts` (drible vence no desempate abaixo da mínima; leitor aceita estado parcial e o contador vira NaN); R08 → `outbox.test.ts` (timeout não cancela o envio que completa depois); R11 e R13 → `config-catalog.test.ts` (JSON de configuração inválido derruba os defaults; carta fora do catálogo geral some da coleção).
  - o script render.cjs da auditoria (medição de renderização da tabela) não foi trazido: media a tabela sem cache e sem fila, e com o `renderCache` as chamadas iguais deixam de renderizar, então o número não significa mais o mesmo.
- Não faz parte do pacote: demais achados, recalibrar economia, regras de drible, migrations, deploy, dados de produção.

## Pendências de confiabilidade

- `ui/matchMomentum.ts` (overview) ainda tem cache e slot de renderização próprios, fora do `ui/renderCache.ts`: overview e pôster/tabela podem renderizar ao mesmo tempo. Migrar quando o arquivo for alterado.
- Conferência visual do pôster no Discord (passou de PNG para JPEG); ensaio com Redis real; novo ensaio de carga.

## Dívida conhecida em relação às regras (retrato de 2026-11-16)

As regras do AGENTS.md valem para código **novo e alterado** (decisão de 2026-11-16, delegada pelo dono); o código anterior a elas não foi refatorado e é ajustado quando for tocado. Ordem, método e decisões pendentes para pagar essa dívida: `plan/divida-regras-engenharia-2026-11-16.md`. Retrato medido neste dia (reveja com `wc -l`/`grep`, não com este texto):

- **Arquivos com mais de 300 linhas em `src/`**: 17 (`commands/rp/fichaCommand.ts`, `rp/nationality.ts`, `rp/sheetUi.ts` e `controllers/adminFlow.ts` foram divididos em 2026-11-20), os maiores `controllers/competitionWizard.ts` (935), `competitions/service.ts` (784), `rp/engine.ts` (727), `economy/clubs.ts` (727). Regra: dividir o módulo **antes** de acrescentar a ele.
- **Casts**: 27 `as unknown as` em `src/` (a maioria escrevendo JSON no Prisma; 41 usos de `InputJsonValue`). Zero `any` explícito. Para escrita de JSON use o helper `json()` de `competitions/config.ts` (um único cast auditado) em vez de novo cast inline; para **leitura** use os leitores de `competitions/json.ts` e `rp/stateJson.ts`.
- **Handlers com Prisma direto**: comandos fora de ficha, clube e campeonato-admin ainda consultam o Prisma (ex.: partes de `/pack`, `/shop`, `/match`, `/obter`); novos fluxos devem ir para `services/`.
- **`toBuffer` síncrono**: nenhum em `src/` desde 2026-11-17 (`rp/goalUi.ts` em 16/11; `ui/competitionTable.ts` no Grupo 3 do pacote).

## Docs relacionados

`docs/auditoria-beta/` (`relatorio`, `prioridades`, `correcoes` = andamento e passos de ativação, `capacidade`, `cobertura`, `evidencias/`), `plan/beta-cirurgico-2026-11-13.md`, `plan/process-auditoria-beta-v1.md`.

## Testes

`tests/blacklist.test.ts`, `competition-outbox.test.ts`, `round-poster.test.ts`, `shutdown.test.ts`, `transaction-retry.test.ts`, `user-error.test.ts`, `rate-limit-atomic.test.ts`, `src/_tests/beta/*.test.ts` e `src/_tests/beta/known-defects/*.test.ts` (defeitos conhecidos: o teste afirma o defeito e deve ser invertido por quem o corrigir).

## Registro datado

- 2026-11-12: auditoria beta; correções A-03, A-02, A-01, A-05, A-04, A-06, A-09, A-10, A-19, A-07/A-08, A-14, A-12, A-13 (branch `fix/beta-blockers`, integrada à `main`).
- 2026-11-13: overview fora do event loop (item 10); copa e grupos validados em PostgreSQL real (item 11); ensaio de 15 min a 22 e 32 usuários; regras unificadas (AGENTS.md/CLAUDE.md/Cursor); pacote cirúrgico grupo 1.
- 2026-11-15: lockfile completo (`@emnapi/core`, `@emnapi/runtime`) para instalação limpa.
- 2026-11-16: imagem do placar do gol (`rp/goalUi.ts`) codificada com `canvas.encode("png")` em vez de `toBuffer` síncrono (item 4.1 de `plan/divida-regras-engenharia-2026-11-16.md`). Sem fila nem cache novos: a fila de comemorações (`rp/goalPublisher.ts`) já publica um gol por vez e cada imagem é única e enviada uma vez. Se a codificação falhar, nada é enviado, o gol continua pendente e a tentativa seguinte entrega (`tests/goal-celebration.test.ts`). Ativação: build → reiniciar; não implantado; aparência no Discord não conferida ao vivo.
- 2026-11-17: pacote cirúrgico grupo 2 (A05, A06, A20), com Red aprovado pelo dono e confirmação por **adesão** (opt-in): o router só confirma comandos com `ack` e botões de prefixo listado em `controllers/interactionAck.ts`. Adicionar um novo exige que o handler tenha guarda `!deferred && !replied`, não abra modal e não varie a visibilidade por subcomando. Candidatos não feitos: `/time`, `/obter`, `/pack`, `/money`, `rp:roll:`, `competicao:`. `consumeCooldown` removido. Roteiro: `plan/beta-grupos-2-4-roteiro-2026-11-17.md`. Ativação: build → reiniciar; não implantado; não testado ao vivo.
- 2026-11-17: pacote cirúrgico grupo 3. Fila/cache de `roundPoster.ts` extraídos para `ui/renderCache.ts` (uma fila para o processo; pôster 10 min/24/48 MB, tabela 10 min/24/32 MB); a tabela deixa o `toBuffer`, e o horário "ATUALIZADO" não entra na chave (a imagem em cache mostra quando foi desenhada). `cavarFalta`/`cavador_falta` ocultos das escolhas, sem reembolso. Divisão de `fichaCommand.ts`/`sheetUi.ts` adiada para o item 4.5 da dívida (só identificadores trocados). Ativação: build → reiniciar; não implantado; aparência da tabela no Discord não conferida ao vivo.
