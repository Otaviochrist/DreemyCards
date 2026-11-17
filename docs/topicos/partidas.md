# Partidas do RP: motor, amistoso, PvE, ações, defesa, narradores, overview

> Leia antes de: mexer em `/amistoso`, `/partida`, comandos de bola (`/passe` `/correr` `/dominar` `/drible` `/cabeceio` `/chute` `/goleiro` `/bola-parada` `/defender`), motor, rolagem por botão, W.O., participação, narradores, gols ou overview.
> Partidas oficiais de competição reaproveitam este motor: [competicoes.md](competicoes.md). Ficha/atributos: [ficha.md](ficha.md).

## Mapa de arquivos

**Motor (puro, recebe `random: () => number`)**

| Arquivo | Papel |
| --- | --- |
| `rp/engine.ts` | regras de cada ação, mínimas, bloqueio de passe, `resolveGk`, duelos de drible, W.O. (verifica expiração antes de validar a ação), lesão |
| `rp/matchState.ts`, `rp/types.ts` | `MatchState`, `StreetMatchState`, `SheetView`, tipos de ação |
| `rp/dice.ts` | dados, `npcDie`, bônus de habilidade (`skillBonus`) |
| `rp/discipline.ts` | faltas e cartões (`FOUL_CHANCES`), expulsão, texto |
| `rp/streetEngine.ts` | motor de amistoso/oficial: defensor humano (`streetDefenderFor`), `STREET_REACTION_MS` 3 min, defesa/rolar no lugar |
| `rp/stateJson.ts`, `rp/stateRevision.ts` | leitores de JSON (`readMatchState`, `readStreetState`, `readStreetRecord`, `readDiceState`) e impressão semântica para CAS |

**Persistência e fluxo**

| Arquivo | Papel |
| --- | --- |
| `rp/streetMatch.ts` | `dreemyrp_street_matches`: `createStreetMatch`, `mutateStreetMatch` (CAS + normaliza estado encerrado), `liveStreetMatchFor`, `STREET_LOBBY_MS` 10 min, `STREET_SIDE_MAX` 7 |
| `rp/streetPlay.ts` | execução de lances (`streetAct`, `streetDefend`, `resolvePending`), botões de defesa/"Rolar no lugar", `settleIfOverdue` (W.O.) |
| `rp/streetRoster.ts`, `rp/streetBots.ts`, `rp/streetRuntime.ts` | vagas NPC (`withStreetBots`), política dos NPCs, worker de NPC/avisos/W.O. |
| `rp/play.ts`, `rp/live.ts`, `rp/store.ts` | caminho legado `dreemyrp_lives` (`persistAndReply`, `liveForUser`, `saveMatch` com CAS por `updatedAt`) |
| `rp/scheduledMatch.ts`, `rp/settlement.ts` | início de jogo agendado (PvE por `/partida iniciar`), encerramento (`settleScheduledStreet`, `settleLegacyMatch`, `recoverMatchEffects`) |
| `rp/participation.ts` | `assertFreeForMatch` (lock advisory por Discord ID): uma pessoa por partida, incluindo narração |
| `rp/botDelivery.ts` | entrega persistida de lance automático sem rerrolar o motor |

**Interação e apresentação**

| Arquivo | Papel |
| --- | --- |
| `rp/rollFlow.ts`, `rp/rollRandom.ts` (+ `functions/randomSequence.ts`) | rolagem por botão (`rp:roll:`); contexto aleatório da ação (AsyncLocalStorage) reaproveitado no retry da transação para repetir os mesmos sorteios |
| `rp/actorSelection.ts`, `rp/actorContext.ts` | seleção de personagem (humano × NPC) para narradores (`rp:actor:`) |
| `rp/narration.ts`, `rp/narrationUi.ts` | narradores de NPC: convite, aceite, controle por personagem (`rp:narrate:`) |
| `rp/actionUi.ts`, `rp/actionBanners.ts`, `rp/defenseUi.ts`, `rp/templates.ts` | embed/molde das ações e defesas, banners, narração (`narrate()`) |
| `rp/goalPublisher.ts`, `rp/goalUi.ts` | fila durável de comemorações de gol (um gol por vez; imagem do placar com `canvas.encode`; falha ao gerar a imagem mantém o gol pendente) |
| `rp/matchOverview.ts`, `rp/overviewPublisher.ts`, `rp/overviewUi.ts`, `ui/overview*.ts`, `ui/matchMomentum.ts` | overview final (Canvas: resumo 1600×1320, estatísticas 960×1480, eventos 960×1040–1860, 8 por página); `recordAction` grava `overview.players[discordId]` |
| `rp/testSession.ts` | `/partida testar` (sessão individual em memória, TTL 1 h, máx. 500) |

**Comandos**: `commands/rp/amistosoCommand.ts` (+ `handleStreetComponent`), `partidaCommand.ts` (`iniciar|status|testar|encerrar-teste`), `passeCommand.ts`, `correrCommand.ts`, `dominarCommand.ts`, `dribleCommand.ts`, `cabeceioCommand.ts`, `chuteCommand.ts`, `goleiroCommand.ts`, `bolaParadaCommand.ts`, `defenderCommand.ts`.

Tabelas: `dreemyrp_street_matches` (status `lobby` → `live` → `done`/`cancelled`; amistoso e oficial), `dreemyrp_lives` (legado/ponte), `dreemyrp_fixtures` (partida agendada), `dreemyrp_clubs`, `dreemyrp_members`.

## Regras vigentes

- 21 ações ofensivas por tempo, setores 1–7 (chute válido em 5/6/7; colocado só no 5), kickoff no setor 4; rolagem = `d(dado)` + bônus; fora da posição perde 2 (piso 11); NPC: `npcDie(atk, const) = 12 + const + (dieDoAtacante−12)/2`; mínimas em `MINIMA`; defesa de goleiro empata = escanteio; drible reroll de empate (teto 32, atacante vence).
- Narração: `narrate()` (`rp/templates.ts`) = `**placar** · T1 x/21 · setor n/7 · posse …` + linha do lance. Fitness ao entrar: `applyFitnessOnJoin` (`rp/play.ts`, `FITNESS_THRESHOLD`/`FITNESS_MISS_OFFICIALS`).
- Constantes: `WO_MS` 24 h, `INJURY_CHANCE` 8 % pós-jogo (`INJURY_TABLE`), `FITNESS_*`, `STUCK_MS` 10 min, `STREET_REACTION_MS` 3 min, lobby 10 min.
- **Amistoso**: `/amistoso desafiado constante` → desafio por botão → lobby (convites por UserSelect, "Pronto" dos capitães) → live; vagas vazias viram NPC com a `constante` (0–5). Live de rua tem `liveId` prefixado (`isStreetLiveId`/`rawStreetId`).
- **PvE agendado**: staff agenda no `/admin` → dono do clube `/partida iniciar` → motor compartilhado em `street_matches` com ponte em `lives`. Jogos legados mantêm controle de revisão em `saveMatch`: não salvar snapshot antigo sem comparar a revisão original.
- **Rolagem por botão**: comando valida e anuncia a intenção → botão **Rolar** pessoal → executa. Sessões: autor/guild, TTL 10 min, máx. 500, trava por partida; reinício descarta botões não rolados. NPC rola automaticamente. Ataque PvP grava `pendingAction.attackSample`; a defesa não sorteia o ataque de novo; resultado só após o clique da oposição humana. Saída do goleiro e lateral não rolam.
- **Defesa PvP**: humano do setor escolhido por `streetDefenderFor`; 3 min para `/defender`; depois, companheiro pode clicar "Rolar no lugar". Sem resolução automática de oposição humana.
- **Uma pessoa, uma partida** (inclui narração): `assertFreeForMatch` valida no mesmo Serializable da criação/entrada; `mutateStreetMatch` verifica novos participantes antes de gravar. Lobby expira em 10 min. Nada é removido automaticamente.
- **W.O. de amistoso** (sem competição): após `WO_MS` sem ação ofensiva, `settleIfOverdue`/worker encerram e liberam participantes. Em **competição** não há W.O. automático (24 h só avisa a staff). *Nota: `docs/rp/partida-unica.md` diz que amistosos ativos não encerram por tempo — superado por este item.*
- `oppositionAttr(action, state)` define se há oposição (passe em cobrança de falta não exige defensor) — usado pela seleção de defesa **e** pela automação; não duplicar a exceção.
- `mutateStreetMatch` normaliza estados encerrados para status terminal e limpa oposições pendentes (preserva cancelamento explícito); não remover supondo que todos os handlers informam `status`. `liveForUser` não retorna pontes/estados encerrados.
- Narradores: só capitão do time e admin atribuem; convite no canal por 10 min; um narrador pode ter vários NPCs, cada NPC um narrador; atribuições ficam no JSON da partida. NPC aliado não age sozinho se o time está em modo manual.
- Teste solo (`/partida testar setor situacao forca`): sem clube, sem gravar partida/XP/lesão; setor 6/7 chute normal, 5 colocado; partida real ativa tem prioridade.

## Testes

`tests/rp-engine.test.ts`, `rp-street-flow.test.ts`, `rp-lifecycle.test.ts` (12 cenários ponta a ponta com fronteiras simuladas), `street-engine.test.ts`, `rp-pve-friendly.test.ts`, `rp-regressions.test.ts`, `rp-match-fixes.test.ts`, `rp-participation.test.ts`, `rp-narration.test.ts`, `rp-narrated-flow.test.ts`, `rp-actor-selection.test.ts`, `rp-bot-policy.test.ts`, `rp-defense-ui.test.ts`, `rp-discipline.test.ts`, `rp-live-selection.test.ts`, `rp-scheduled-start.test.ts`, `rp-settlement-atomic.test.ts`, `rp-reforma.test.ts`, `legacy-revision.test.ts`, `bot-delivery.test.ts`, `goal-*.test.ts`, `goalkeeper-possession.test.ts`, `pass-tiebreak.test.ts`, `match-overview.test.ts`, `match-momentum.test.ts`, `overview-*.test.ts`, `auditoria-pve.test.ts`.

## Docs relacionados

`docs/rp/` (faltas-cartoes, defesa-npc, desempate-passes, reposicao-defensor, mencoes-npc, partida-unica, reforma-partida, comemoracao-gol, correcoes-auditoria-partidas), `docs/narradores-rp.md`, `docs/overview-rp.md`, `docs/overview-premium-validacao.md`, `docs/validacao-ciclos-partidas-2026-11-09.md` (matriz dos 12 cenários e limites; sem teste contra PostgreSQL real).

## Registro datado

### Passes (13/10/2026)

- Passes: `/passe destino` ou companheiro automático; recebedor persistido nos duelos e passe de cabeça/lateral/lançamento também usam companheiro. Transferir bola após lance próprio é permitido para evitar rodízio travado. Competições exigem a bola parada correta para lateral/falta/pênalti; faltas de carrinho na área geram pênalti. Relógio não reabre períodos encerrados e restaura kickoff ao mudar tempo.

#### Molde das ações de RP e teste individual (2026-10-13)

- `src/rp/actionUi.ts` centraliza apresentação dos comandos de bola/defesa: emoji por ação, título, narração contextual por setor, atributo, dado efetivo e bônus, mínima real das constantes, resultado e orientação baseada no estado posterior. Citação/itálico contínuos, linhas vazias com `> ㅤ`. Não inventa rolagens: o campo Roll mostra o dado do atributo; resultado conserva o texto real do motor.
- `persistAndReply` cobre PvE; `streetAct` cobre lances contra NPC ou aguardando humano; `resolvePending` mostra a defesa e resultado do duelo; saída do goleiro oficial também usa o molde. Sem mudança de probabilidades/minimas do motor.
- `/partida testar setor situacao forca` cria sessão individual contra NPC, sem clube e sem gravar partida, XP, fitness ou lesão; ficha existente obrigatória. `src/rp/testSession.ts`: sessão por guild/usuário, snapshot da ficha, TTL1h, máximo500; guarda estado apenas em memória. Rodízio individual liberado no teste. `/partida encerrar-teste` remove. Reinício descarta sessões. Partida real ativa tem prioridade e impede abertura do teste; uma partida encerrada não impede. `/partida status` consulta o teste.
- Usar setor6/7 para chute normal,5 para colocado; situação receive/aerial para domínio/cabeceio, defense para defender, fk/pen/throwin/goalkick para bola parada. Reabrir testar reposiciona. Ações públicas; abertura/encerramento privados. Requer build, deploy dos comandos (/partida ganhou subcomandos) e reinício habitual.

#### Embeds e rolagem por botão (2026-10-13; substitui automação anterior)

- Ações/defesas usam `rpActionEmbed`, mantendo citação/itálico dentro do embed público. `src/rp/rollFlow.ts` intercepta comandos de bola e `/campeonato penalti`: intenção validada e anunciada, botão Rolar pessoal, execução só após clique. Saída do goleiro e lateral não lançam dados e continuam sem botão de rolagem.
- Sessões de rolagem têm autor/guild, TTL10min, máximo500, trava por partida, impressão do estado e bloqueio de duplo clique/blacklist. Reinício descarta botões ainda não rolados: reenviar comando. `RP_ROLL_PREFIX` é roteado em interactionCreate. Defesa por botão primeiro escolhe a abordagem e depois mostra botão Rolar.
- `rollRandom.ts` usa AsyncLocalStorage para reaproveitar o sorteio do clique no motor, sem estado aleatório global compartilhado. Ataque PvP guarda `pendingAction.attackSample` no JSON persistido; a defesa não sorteia novamente o ataque. O resultado só é emitido após a oposição humana clicar. NPC rola automaticamente (decisão explícita do usuário); teste solo também.
- Retirada resolução automática da defesa humana aos5min: após3min, companheiro pode clicar para rolar no lugar. Recuperação após reinício mantém lance aguardando oposição. Na disputa de pênaltis, humanos também precisam clicar; não há cobrança/defesa humana automática por ausência. NPC e ordens continuam automatizados conforme configuração.
- `competitions/live.ts`: NPC joga uma ação por ciclo, mostra embed e guarda ataque antes de pedir defesa. Outbox aceita embeds no runtime. Pênaltis humanos usam mesmo fluxo de botão, exibindo dado, resultado real e próximo cobrador/goleiro. Nenhuma alteração de schema: campo novo é JSON. Build e reinício ativam (não mudou definição de slash commands nesta etapa).

#### Exclusividade de participação — correção de 2026-10-27

- Uma pessoa só pode estar em uma partida por vez, incluindo narração de NPC. `src/rp/participation.ts` centraliza identificação de jogadores, desafios/convites de lobby e atribuições manuais de narração. Lobby expira em10min; partida live permanece ocupada até encerrar, sem liberar por24h de inatividade. Estado phase ended deixa de ocupar a pessoa mesmo se status ficou live.
- `assertFreeForMatch` valida no mesmo Serializable da criação/entrada e usa advisory lock transacional por DiscordID (ordem estável), incluindo iniciação de jogos agendados e competições. `mutateStreetMatch` verifica novos participantes antes de gravar a alteração, na mesma transação: cobre aceite de convite de jogador/narrador. Nenhuma atribuição anterior é removida automaticamente.
- `busyElsewhere` e `liveStreetMatchFor` agora reconhecem narração manual. `chooseActor` ignora estados encerrados; vínculos múltiplos antigos recebem mensagem privada com IDs e orientação para remover a atribuição extra, sem permitir escolher entre jogos ativos. Nenhum reset ou alteração de dados do banco executado nesta correção.
- Ativação: build e reinício, sem mudança de schema ou slash commands.


### Correções da auditoria de partidas — 29/10/2026

- Oposição depende da ação e da bola parada: passe na cobrança de falta não exige defensor. `oppositionAttr(action, state)` é usado pela seleção de defesa e pela automação; não duplicar a exceção apenas em um chamador.
- `saveMatch` legado recebe o estado original, compara a revisão semântica e usa CAS por updatedAt. Retenta somente a persistência quando a concorrência foi de entrega; não rerrola o motor para resolver conflito. Confirmações de publicação são preservadas.
- Ataques automáticos guardam `botDelivery` no JSON junto do lance. O worker recupera anúncio pendente sem rerrolar; inicia a janela da defesa após confirmar a entrega e reconcilia o envio quando perde a confirmação. Pendências novas não entregues não podem ser respondidas ou vencer o prazo.
- Fila de comemorações percorre páginas em ordem estável de UUID e aplica elegibilidade antes de consumir o lote de envio. A ordem dos gols dentro da partida é preservada.
- DISCORD_CLIENT_ID é normalizado e validado como identificador numérico antes de chamar o Discord.
- Sem alteração de schema ou regras de premiação. Build e reinício ativam estas correções; deploy só é necessário se ainda faltam as novas opções de /goleiro e /defender dos pacotes anteriores.


### Decisões pendentes — lesões (30/10/2026)

- Lesões: saída imediata e sem retorno na partida em que ocorrer a lesão; faixas do d20 definem afastamento futuro. Ainda pendente alterar o sorteio pós-jogo e definir gatilho/frequência dos8%. Registro: plan/feature-competicoes-clubes-v1.md, seção “Pendente — lesão durante a partida”.

### Overview premium — checkpoint 2026-10-30

- Implementação Canvas modular em `src/ui/overview*.ts`, com fachada/cache preservados em `matchMomentum.ts`; abas em `src/rp/overviewUi.ts`. Resumo1600×1320, estatísticas960×1480 e eventos960×1040–1860 (8/página). Sem site, schema ou pacote novo de runtime.
- Continuidade: `plan/feature-overview-premium-v1.md`; operação: `docs/overview-rp.md`; evidências: `docs/overview-premium-validacao.md`. Prévia implementada em `docs/previews/overview-premium/normal-summary.png`, dados ilustrativos.
- 501 testes/53 suítes; build e checks locais. Ativação pendente: reiniciar instância após build e conferir no Discord. Nenhum deploy, banco, commit ou push nesta entrega. Regras de lesão não alteradas.


### W.O. de amistoso por inatividade — 09/11/2026

- `engine.ts` verifica expiração antes de validar/executar a ação: W.O. retorna estado encerrado persistível, inclusive em drible/domínio, em vez de somente uma mensagem de erro com estado ativo.
- `streetPlay.ts` → `settleIfOverdue` encerra partidas de rua sem competição após `WO_MS`, com releitura e atualização concorrente em `mutateStreetMatch`. Limpa defesa, timers e anúncio ofensivo pendente. Retorna `true` quando conclui o encerramento.
- `streetRuntime.ts` verifica W.O. antes de entrega de anúncio e antes de aguardar jogador humano. Recupera também registros `status=live` cujo estado já contém `endedReason=wo`; o próximo ciclo após ativação libera os participantes. Prazo conta de `lastActionAt`, não da criação ou atualização da linha.
- A regra das competições permanece: após 24h, aviso à staff e jogo pendente; sem W.O. automático.
- Regressões em `tests/rp-engine.test.ts` e `tests/rp-street-flow.test.ts`: drible expirado, liberação dos dois participantes, defesa/anúncio pendentes, recuperação idempotente, limite de 24h, retomada concorrente e exclusão de competição. `npm run check`: 657 testes em 65 suítes, typecheck e lint aprovados. Sem schema ou registro de comandos novo; ativação exige build/reinício. Nenhum dado de produção foi alterado nesta correção.

### Validação conectada de partidas — 09/11/2026

- Matriz e limites: `docs/validacao-ciclos-partidas-2026-11-09.md`. `tests/rp-lifecycle.test.ts` percorre 12 cenários com os serviços reais e fronteiras Prisma/Discord simuladas. Inclui amistoso e liga completos, falha de conclusão oficial, carreira, recuperação de lesão/XP, retomada de prorrogação/pênaltis, W.O., defesa após reinício e status. Não há teste contra PostgreSQL real; usuário pediu para não acessar produção.
- `liveForUser` não retorna pontes ou estados encerrados como partida ativa. `/partida status` ordena os registros legados e identifica encerramento na apresentação.
- `engine.ts` aplica expiração também a defesa, saída do goleiro e defesa de cabeceio. `mutateStreetMatch` normaliza estados encerrados para status terminal e limpa oposições pendentes, preservando cancelamento explícito. Não remover esse comportamento supondo que todos os handlers fornecem `status`.
- `npm run check`: typecheck, lint e 672 testes em 66 suítes aprovados; compilação TypeScript e formatação dos arquivos alterados aprovadas. Ativação: build/reinício, sem schema ou novo registro de comandos. Sem deploy nesta entrega.

