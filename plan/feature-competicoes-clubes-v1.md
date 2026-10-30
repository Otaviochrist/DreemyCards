---
goal: Integrar clubes, competições, classificação visual e destinos entre edições
version: 1
date_created: 2026-10-13
last_updated: 2026-10-13
owner: Otavio e Codex
status: Completed
tags: [roleplay, clubes, competicoes, continuidade]
---

# Introduction

![Status: Completed](https://img.shields.io/badge/status-Completed-brightgreen)

Plano consolidado pela entrevista grilling. O usuário aprovou a prévia visual e respondeu sim às regras finais Q46–Q49. Usuário confirmou o entendimento com “foi”; implementação concluída no workspace. Nenhuma edição foi criada/publicada e o bot não foi reiniciado pelo agente. Outra IA deve ler este arquivo e `docs/competicoes-decisoes.md`, conferir o workspace e continuar sem repetir decisões aprovadas.

## 1. Requirements & Constraints

- **REQ-001**: Staff cria competições e define participantes/regras. Capitães administram clubes e confirmam escalações. Cada edição tem 2–20 participantes distintos.
- **REQ-002**: Formatos: liga, mata-mata, grupos seguidos de mata-mata. Liga/grupos podem ter turno único ou ida e volta; mata-mata pode ter jogo único ou ida e volta.
- **REQ-003**: Brasileiro administrável continua no catálogo dos 20 clubes atuais. Staff pode cadastrar estrangeiro NPC com nome e escudo, sem dono, orçamento ou carteira. Cadastro amplo de novos clubes brasileiros administráveis fica para depois.
- **REQ-004**: Staff define força NPC de 0–5 por clube e por edição, inclusive NPC que preenchem clubes humanos. Valor visível antes da publicação e fixo durante a edição.
- **REQ-005**: Criação em rascunho: mostrar participantes, sorteio, regras, faixas, destinos, calendário e prêmios antes de confirmar publicação. Sem jogos abertos/avisos de participantes antes disso.
- **REQ-006**: Staff escolhe canal por competição para calendário/resultados/classificação. Canal separado para negociações; detalhes financeiros completos restritos às partes e à staff. Avisos de proposta, aceite e jogos devem acompanhar as ações persistidas.
- **REQ-007**: Liga: vitória 3 pontos, empate 1, derrota 0. Desempate por vitórias, saldo de gols, gols marcados; igualdade persistente exige decisão registrada da staff, não desempate arbitrário por nome.
- **REQ-008**: Staff define grupos e vagas; bot sorteia participantes e apresenta prévia. Mata-mata sorteado com byes quando necessário. Cruzamentos após grupos evitam revanche de grupo na primeira fase quando possível; incompatibilidade exige ajuste/confirmacão explícita na prévia.
- **REQ-009**: Bot gera confrontos; staff ajusta datas e prazos. Staff informa resultados NPC contra NPC. Resultados disputados alimentam tabela automaticamente.
- **REQ-010**: Clubes humanos usam motor PvP adaptado a oficial; humano contra NPC usa fluxo oficial compatível. Escalação congelada ao iniciar: até 7 por lado, lesionados impedidos, NPC preenchem ausências. Clube com capitão e NPC pode começar; sem humano no prazo, staff remarca ou aplica W.O.
- **REQ-011**: Clube pode disputar várias competições, mas um jogador não entra em dois jogos simultâneos. Transferência válida permite jogar pelo novo clube nos jogos futuros da mesma edição; não altera elenco congelado de jogo já iniciado.
- **REQ-012**: Staff escolhe prorrogação na criação. Prorrogação: 2 tempos de 7 ações ofensivas, preservando participantes, placar e efeitos. Sem prorrogação habilitada, empate decisivo vai direto a pênaltis.
- **REQ-013**: Pênaltis: 5 cobranças alternadas/lado, encerramento antecipado quando definido, depois alternadas até desempatar. Capitão confirma ordem dos escalados incluindo NPC; repetir só depois de todos da lista. Usar atributos existentes penalti/defesaPenalti. Sem resposta, resolver automaticamente após prazo 3+2 minutos. Disputa exige resolução própria, sem escanteio.
- **REQ-014**: Ida e volta inverte mandos; desempate só no segundo jogo pelo agregado, sem gol fora. Gols da prorrogação integram resultado; disputa de pênaltis fica em placar separado e não soma ao saldo.
- **REQ-015**: Prontidão 10 minutos. Defesa 3 minutos exclusivos e mais 2 antes da rolagem automática. Após 24h sem ação ofensiva avisar staff e manter pendente; não encerrar por W.O. automático em jogo de competição. Prazo e retomada devem sobreviver a reinício.
- **REQ-016**: W.O. confirmado por staff: 3–0, sem XP, lesão ou recuperação. Se ambos faltam, staff decide resultado/remarcação.
- **REQ-017**: Apenas humanos da escalação confirmada recebem 1 XP e sorteio de lesão, ainda que não executem lance; não premiar todos os membros atuais. Lesionado fora da escalação recupera 1 jogo em partida oficial efetivamente disputada pelo clube. Sem efeitos em W.O. Resultados/recompensas são aplicados uma vez.
- **REQ-018**: Staff corrige resultado com motivo; recalcula tabela. Fase seguinte iniciada exige cancelamento explícito dos jogos afetados antes de alterar classificados. Bot prepara próxima fase após conclusão, mas staff confirma abertura.
- **REQ-019**: Staff define prêmios por colocação; pagamento uma vez ao confirmar encerramento, integralmente na verba de transferências, sem reserva de 20% e sem aumento salarial. Estrangeiros/NPC sem administrador não recebem; clube com dono no encerramento recebe. Nunca pagar ao capitão pessoalmente.
- **REQ-020**: Correção depois de premiação exige ação especial, motivo, conferência dos valores e ajuste auditado. Não emitir automaticamente outra premiação nem retirar dinheiro sem ação explícita de ajuste.
- **REQ-021**: Visual aprovado: `docs/previews/dreemy-classificacao-v1.png`, inspirado na referência do usuário. Logo atual e nome Dreemy Champions, verde/amarelo, escudos, título, rodada, PTS/J/V/SG, posições coloridas. Dados da prévia são ilustrativos; dados reais vêm de resultados. Atualizar imagem na mesma mensagem, com botões para rodadas/jogos.
- **REQ-022**: Staff configura qualquer faixa com nome, cor e intervalo de posições, sem sobreposição; permitir posições sem faixa. Aplicar por grupo quando houver grupos. Nomes/cores editáveis; mudança de vagas exige confirmação antes da fase de destino iniciar.
- **REQ-023**: Faixas podem ter destino: Libertadores, Pré-Libertadores, Sul-Americana, divisão inferior ou outra competição/fase cadastrada. O nome não determina a regra; armazenar vínculo de destino configurado. Destinos normalmente para próxima temporada, com edição escolhida pela staff. Durante campeonato situação provisória; aplicar apenas após prévia e confirmação de encerramento.
- **REQ-024**: Destino não criado: registrar direito à vaga para vincular depois, sem inserir em edição errada. Rebaixamento por enquanto é registro para próxima temporada; não apagar membros, contratos ou orçamento.
- **SEC-001**: Autorizar staff/capitão em cada mutação, não apenas no comando inicial. Freeze de elenco, idempotência de resultado/XP/lesão/prêmio/vaga, saldo não negativo, transação financeira Serializable e ledger com origem explícita.
- **CON-001**: Usar stack atual TS/discord.js/Prisma/Postgres e canvas. Sem migrations; schema novo exige db push antes do runtime novo. Preservar carteira e regras da reforma financeira já finalizada.
- **CON-002**: Não reutilizar dados fictícios/temporários da imagem como catálogo permanente. Escudos/logo usados na prévia estão em /tmp; obter assets permanentes configuráveis para implementação.

## 2. Implementation Steps

### Implementation Phase 1 — Persistência e configuração

- **GOAL-001**: Representar edições, participantes, regras, fases, partidas, resultados e destinos sem perder histórico.

| Task     | Description                                                                                                                                                                                                                                                                                     | Completed | Date       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------- |
| TASK-001 | Criar plano e consolidar decisões em docs/competicoes-decisoes.md; obter confirmação final do entendimento antes de implementar                                                                                                                                                                 | ✅        | 2026-10-13 |
| TASK-002 | Estender prisma/schema.prisma com edições, participantes snapshot, fases/grupos, fixtures com dois lados, resultados/versionamento, faixas/destinos e vagas conquistadas. Valores monetários BigInt; chaves idempotentes para settlement/premiação/destino; preservar fixtures e street legados | ✅        | 2026-10-13 |
| TASK-003 | Criar src/competitions/config.ts e service.ts: rascunho, participantes 2–20, NPC estrangeiro sem vínculo econômico, regras validadas, faixas sem sobreposição, prévia e publicação autorizada. Depende de TASK-002                                                                              | ✅        | 2026-10-13 |

### Implementation Phase 2 — Calendário e classificação

- **GOAL-002**: Gerar rodadas/chaves e recalcular tabela por resultados confirmados.

| Task     | Description                                                                                                                                                                                | Completed | Date       |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ---------- |
| TASK-004 | Criar src/competitions/schedule.ts: liga round-robin, grupos e chave com byes; mandos invertidos em ida/volta; prévia persistida sem alterar sorteio após confirmação. Depende de TASK-003 | ✅        | 2026-10-13 |
| TASK-005 | Criar src/competitions/standings.ts: estatísticas PTS/J/V/E/D/GP/GC/SG, critérios aprovados, empate pendente de staff; destinos/faixas por grupo. Depende de TASK-002 e TASK-004           | ✅        | 2026-10-13 |

### Implementation Phase 3 — Motor oficial e finalização

- **GOAL-003**: Dois lados oficiais com elenco congelado, prorrogação, pênaltis e efeitos idempotentes.

| Task     | Description                                                                                                                                                                                                                                                                                                    | Completed | Date       |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------- |
| TASK-006 | Adaptar src/rp/matchState.ts, engine.ts, streetEngine.ts, streetPlay.ts e templates.ts para dois lados oficiais, npcConst por lado, períodos parametrizados 21/21 e 7/7, seleção elegível congelada, bloqueio de simultaneidade e deadlines persistidos. Preservar amistoso existente. Depende de TASK-003/004 | ✅        | 2026-10-13 |
| TASK-007 | Criar resolvedor de disputa de pênaltis independente do lance normal; persistir ordem, cobranças, fase alternada, deadlines e resultado separado. Depende de TASK-006                                                                                                                                          | ✅        | 2026-10-13 |
| TASK-008 | Criar src/competitions/settlement.ts e integrar src/rp/play.ts: resultado+XP+lesões/recuperação por elenco, uma vez; W.O. manual sem efeitos; correções versionadas e proteção de fases seguintes. Depende de TASK-005/006/007                                                                                 | ✅        | 2026-10-13 |

### Implementation Phase 4 — Financeiro, destinos e Discord

- **GOAL-004**: Publicar painéis, avisos e tabela, ligando resultados a prêmios e vagas futuras.

| Task     | Description                                                                                                                                                                                                                                                     | Completed | Date       |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------- |
| TASK-009 | Implementar encerramento com prévia, pagamento idempotente integral via src/economy/wallet.ts ledger e orçamento do clube, direitos de vaga/rebaixamento, ajuste especial pós-premiação e abertura confirmada da fase seguinte. Depende de TASK-008             | ✅        | 2026-10-13 |
| TASK-010 | Implementar painel público de competições e ações staff integradas a src/controllers/adminUi.ts/adminFlow.ts; capitães confirmam escalações; permissões em handlers; comandos novos prontos para registro por npm run deploy. Depende de TASK-003/008/009       | ✅        | 2026-10-13 |
| TASK-011 | Criar src/ui/competitionTable.ts via canvas no visual aprovado; assets permanentes; mensagem persistente e atualização após resultado, botões de rodadas/jogos, zonas/destinos personalizados; avisos e detalhes financeiros restritos. Depende de TASK-005/010 | ✅        | 2026-10-13 |

### Implementation Phase 5 — Entrega e continuidade

- **GOAL-005**: Deixar mudanças reviewáveis, operação documentada e limitações explícitas.

| Task     | Description                                                                                                                                                                                                                                                                                               | Completed | Date       |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ---------- |
| TASK-012 | Verificar build, tipos, lint e serialização de comandos/embeds; documentar integração real e requisitos de schema/registro/reinício. Atualizar plano e AGENTS com progresso concreto. Testes automatizados adicionais dependem de solicitação de verificação do usuário. Depende de TASK-002 até TASK-011 | ✅        | 2026-10-13 |

## 3. Alternatives

- **ALT-001**: Todas as faixas apenas decorativas foi substituído por destinos reais entre competições/divisões; posições sem destino permanecem possíveis.
- **ALT-002**: W.O. automático após 24h foi rejeitado para competições; deve avisar staff.
- **ALT-003**: Cadastro de estrangeiros administráveis/com orçamento não faz parte desta versão. Serão NPC sem orçamento.
- **ALT-004**: Aumentar verba salarial com prêmios nesta versão foi rejeitado; prêmios entram integralmente em transferências.

## 4. Dependencies

- **DEP-001**: Confirmação recebida do usuário (“foi”) antes de implementar, conforme a skill grilling.
- **DEP-002**: Banco com reforma financeira já aplicada e Node24. Nesta entrevista não houve novos resets ou mutações no banco.
- **DEP-003**: Assets permanentes de escudos e logo; canal e permissões Discord configurados pela staff.

## 5. Files

- **FILE-001**: prisma/schema.prisma, src/competitions/* — persistência e regras do campeonato.
- **FILE-002**: src/rp/{matchState,engine,streetEngine,streetPlay,play,templates}.ts e fluxos de partida — reutilização controlada do motor e settlement.
- **FILE-003**: src/ui/competitionTable.ts, comandos públicos/staff, adminUi/adminFlow e interactionCreate — visual e interações.
- **FILE-004**: docs/competicoes-decisoes.md, plan/feature-competicoes-clubes-v1.md, AGENTS.md — continuidade e operação.

## 6. Testing

- **TEST-001**: Critérios de revisão: confrontos sem duplicata, tabela consistente, fase não abre sem confirmação, faixa não sobrepõe, destino não aplica prematuramente.
- **TEST-002**: Critérios do motor: força por lado, lesão impede entrada, elenco congelado, prorrogação 2x7, disputa sem alterar gols do jogo, falta/abandono sem W.O. automático.
- **TEST-003**: Critérios financeiros: resultado/recompensa/prêmio/vaga uma vez, estrangeiro sem orçamento, clube vago sem prêmio, correção com auditoria sem segundo pagamento.
- **TEST-004**: Build/typecheck/lint e limites dos builders Discord; não afirmar validação ao vivo se não executada. Cobertura automatizada e integração temporária só devem ser adicionadas/executadas quando autorizadas como verificação.

## 7. Risks & Assumptions

- **RISK-001**: Motor atual não possui prorrogação ou disputa de pênaltis e usa npcConst compartilhado. Precisa extensão, não apenas novos comandos.
- **RISK-002**: finishMatch atual ignora street e PvE recompensa membros atuais, inclusive W.O., sem settlement idempotente. Não reutilizar esse efeito como finalização de competição.
- **RISK-003**: Correções após avanço/premiação podem invalidar jogos e valores já usados. Confirmar consequências e preservar versões/audit.
- **RISK-004**: Prêmios emitem verba adicional de clubes; mostrar total previsto na prévia e origem de todo pagamento. Temporada salarial continua controlada separadamente pela staff.
- **ASSUMPTION-001**: Os exemplos Libertadores/Pré/Sul-Americana são destinos configuráveis, não justificam cadastrar automaticamente competições, prêmios ou participantes.
- **ASSUMPTION-002**: Grupo/chave incompatíveis devem falhar na configuração e pedir ajuste antes da publicação; não alterar silenciosamente vagas, participantes ou destinos.

## 8. Related Specifications / Further Reading

- plan/feature-economia-clubes-v1.md — reforma monetária finalizada.
- docs/competicoes-decisoes.md — registro da entrevista.
- docs/previews/dreemy-classificacao-v1.png — visual aprovado; resultados demonstrativos.

### Checkpoint — 2026-10-13

Entrevista concluída quanto às decisões registradas. Usuário confirmou Q46–Q49 (XP/lesões, prazos, ordem de pênaltis, ida e volta) com sim. Plano aguardando confirmação final do entendimento compartilhado. Nenhum schema de competições, comando, motor ou pagamento foi alterado. Próxima ação: apresentar resumo e pedir essa confirmação; após recebê-la, iniciar TASK-002 e atualizar o plano a cada etapa. Não reiniciar o levantamento econômico nem perguntar novamente as opções já aprovadas.

### Início autorizado — 2026-10-13

Usuário confirmou o plano com “foi”. TASK-001 concluída. Schema adicional em implementação (TASK-002); ainda não aplicado ao banco. Trabalho local de economia/UI preservado.

### Entrega concreta — 2026-10-13

TASK-001 a TASK-012 concluídas quanto a implementação/documentação. Fluxo ao vivo no Discord ainda não executado; publicação de comandos/reinício pendentes.

**Persistência:** 7 modelos `dreemycompetitions_*` (npcs, editions, participants, fixtures, results, entitlements, outbox). `dreemyrp_street_matches.competitionFixtureId` nullable/único liga a partida ao fixture. Participante possui entrada na fase 0/1 e origem da vaga; resultado versionado, efeitos por pessoa/jogo no ledger, outbox com claim/retry e estado de revisão pós-premiação.

**Banco já aplicado:** primeira tentativa de db push parou por aviso genérico sobre índice único da nova coluna. Conferência constatou que a coluna ainda não existia; foi criada nullable, verificada ausência de vínculos duplicados e criado índice, sem remover registros. Depois `npm run prisma:push -- --skip-generate` concluiu sincronização. Não foi usado accept-data-loss, reset, seed, abertura de temporada ou alteração de saldo. Para outro banco, `npm run competitions:prepare` faz a preparação aditiva segura antes de db push.

**Arquivos:**

- `src/competitions/config.ts`, `service.ts`, `schedule.ts`, `standings.ts`: validação, rascunhos/sorteios, agendas, tabela, fase seguinte, destinos e encerramento.
- `live.ts`, `penalties.ts`, `settlement.ts`: escalações/fichas congeladas, força por lado, prorrogação, disputa persistida, resultado/XP/lesões/recuperação uma vez, W.O. sem efeitos.
- `runtime.ts`, `communication.ts`, `ui.ts`, `autocomplete.ts`, `channels.ts`: recuperação 15s, avisos sem valores privados, mensagem fixa de tabela, grupos/rodadas, busca por nome e permissões dos canais.
- `src/commands/rp/campeonatoCommand.ts`, `src/commands/admin/campeonatoAdminCommand.ts`: comandos públicos/staff; este último tem 23 ações. `/admin` agora tem 18 ações, incluindo criar/gerenciar competições e NPC. `/help` tem página Competições (9 páginas totais).
- `src/ui/competitionTable.ts`, `assets/dreemy-logo.png`, `assets/competition-crests/*`: visual aprovado, escudos permanentes/fallback, legenda por configuração e dados reais. Copa usa painel de confrontos em embed, sem inventar pontos de liga.
- Motor comum estendido com half3/4 e actionsPerHalf; sem W.O. automático em competição, NPC por lado, jogo congelado/local ao guild, goleiro sai só do próprio lado e sem sobrescrever estado antigo. Regras principais de amistoso legado preservadas, com correção de recebedores/rodízio; contagem do gol no último lance corrigida somente para competição.
- `scripts/clean-dist.cjs` no build remove apenas JS compilado sem fonte atual. Encontrados/removidos reloadPlayersCommand e rpAdminCommand, impedindo reaparecimento desses comandos no loader.

**Fluxos adicionais que protegem correções:**

- Publicar exige prévia do rascunho. Abrir próxima fase/encerrar exigem hash de prévia compatível com resultados/configurações atuais.
- Faixas não sobrepõem; mudança de vagas publicada exige confirmar/motivo e fica bloqueada após abrir próxima fase. Nomes/cores podem mudar.
- Grupos iguais com mínimo2; 2–20 participantes no total, incluindo entrantes diretos. Cruzamento sem revanche usa emparelhamento; caso impossível exige permitir-revanche na prévia e confirmação.
- Destino em rascunho recebe a vaga no fechamento; ausência/destino publicado mantém direito pendente. Entrada0/1; inscrição já existente em fase diferente exige ajustar rascunho, sem alteração silenciosa. Rebaixamento permanece registro.
- `reiniciar-jogo` cancela/arquiva e reabre o mesmo fixture com novos controles, preservando efeitos já concedidos a cada pessoa. Ida não pode mudar com volta iniciada/concluída: reiniciar volta primeiro. Liga/grupos de ida/volta não usam agregado e não têm essa dependência.
- Correção especial após prêmios coloca edição/direitos em revisão; pagamentos anteriores aparecem na nova prévia, sem emissão automática de novo. Vagas revisadas podem ser mantidas/canceladas; destino já publicado preserva histórico para decisão da staff. Ajuste de prêmio usa valor assinado, motivo e referência única.

**Validação da entrega:** Node24, build/Prisma Client, typecheck (inclui tipos das suites existentes), lint, formatação e serialização dos builders. Serialização: 27 slash commands, 18 ações /admin, 9 páginas de ajuda; novo campeonato-admin com23 ações. Nenhum teste automatizado de competições foi adicionado/rodado; a instrução vigente exige pedido de teste/verificação para isso. Não afirmar teste end-to-end/Discord ao vivo.

**Operação:** guia em `docs/competicoes-operacao.md`. Neste banco não precisa repetir preparação/reset. Registrar comandos com `npm run deploy` e reiniciar o processo existente; não iniciar segunda instância. Staff cria rascunho pelo `/admin` → Criar competição, configura por `/campeonato-admin`, confere prévia e só então publica.

**Continuidade:** sem commit/push/deploy/reinício nesta tarefa. Trabalho local anterior de ficha/treinos/packs/economia foi preservado. Se usuário pedir testes, seguir critérios TEST-001–004 em ambiente isolado; se reportar problema ao vivo, revisar comportamento real antes de alterar regras aprovadas. Avisos têm retry/nonce mas a janela de deduplicação Discord é limitada; uma falha entre envio e confirmação pode repetir aviso, sem repetir dinheiro/XP.

Ajuste de integração de passes: `/passe destino` e seleção automática de companheiro escalado; recebedor fica no pendingAction e na resolução da defesa. Evita passe para o autor travando rodízio com vários humanos. Aplicado também ao jogo avulso. A interface distingue Agendar jogo avulso dos jogos de competição. Respostas de lances/defesas são deferidas para não expirar durante finalização.

Correções de relógio restritas à competição: turnover/drible não reabrem um período encerrado, cabeceio perdido conta um único lance e transição de tempo restaura kickoff/controles sem carregar a ação antiga. Intervalo/prorrogação usam contador21/7 real, preservando gols.

### Verificações finais concluídas

Build com Node24, typecheck, lint, format:check e git diff --check aprovados após as últimas correções. Builders do build final: 27 comandos,18 ações /admin,9 páginas de ajuda. Testes automatizados e fluxo Discord ao vivo não executados. Banco já sincronizado; nenhum campeonato/prêmio foi criado para demonstração.

### Complemento solicitado: todas as ações dentro de /admin (2026-10-13)

Concluído o submenu Gerenciar competições com as 23 ações administrativas, seleção das 25 edições recentes, consulta de IDs de participantes/jogos/vagas, formulários em etapas de cinco campos, resumo integral e confirmação por botão. Sessões isoladas por autor e servidor, TTL10min e bloqueio de execução concorrente. O comando e o painel executam o mesmo `executeCompetitionAdmin`, preservando regras, prévias, auditoria e pagamentos únicos. Roteamento específico `admin:competition:*` precede handlers genéricos. Arquivo novo: `src/controllers/competitionAdminPanel.ts`; integração em adminFlow/adminUi/interactionCreate e executor em campeonatoAdminCommand. Nenhuma mudança de banco ou registro de comando. Guia atualizado em docs/competicoes-operacao.md. Ativar com build e reinício habitual; não foi iniciado outro processo nem realizado teste Discord ao vivo.

Verificações do complemento: build, typecheck, lint, format:check e git diff --check aprovados. Nenhum teste automatizado ou execução no Discord foi realizado.

### Complemento: molde dos comandos RP e liberação de teste (2026-10-13)

Implementados actionUi/testSession, integração no PvE/amistoso/competição, defesa pendente/resolvida e saída do goleiro. Apresentação cita cada linha, com itálico e espaços invisíveis nas separações. Narração detalha ação/posição, mostra atributo/dado efetivo/bônus e requisito real; resultado vem do motor, próximo passo vem do estado. Emoji varia por ação. `/partida testar` permite testar sozinho com ficha atual, setor, situação e força NPC, em memória, sem efeitos de progressão/persistência oficial; `/partida encerrar-teste` encerra. Nenhum teste automatizado foi adicionado/rodado, nenhum comando registrado ou processo reiniciado pelo agente. Ativação exige build/deploy/reinício porque /partida mudou.

Verificações do molde/teste individual: build, typecheck, lint, format:check e git diff --check aprovados. Fluxo ao vivo no Discord ainda não executado.

### Complemento: embeds e rolagens sequenciais por botão (2026-10-13)

Pedido do usuário: mensagens como embeds, narrativa respeitando próximo passo, dados apenas após botão, resultado só após oposição. Decisão adicional: NPC rola automaticamente. Implementados rollFlow/rollRandom, interceptação de comandos e botões de defesa, reuso do sorteio por AsyncLocalStorage, reserva persistida de ataque PvP no JSON, resultado aguardando clique humano, embed de goleiro específico. Removida resolução humana automática aos5min; após3min companheiro ainda pode clicar. Disputa de pênaltis também usa clique e não simula ausências humanas. NPC avança uma ação por ciclo e envia embed via outbox. Nenhuma mudança de schema/banco/registro slash. Reativar com build e reinício. Intenções não clicadas expiram10min/reinício; ataques já rolados persistem. Teste solo continua isolado e responde NPC automaticamente. Guia/AGENTS atualizados. Não houve teste ao vivo Discord nem execução de partidas/prêmios pelo agente.

Verificações da etapa de embeds/botões: build, typecheck, lint, format:check e git diff --check aprovados. A mensagem original do ataque passa ao resultado e remove botões após oposição; referências de mensagem/canal ficam no JSON pendente para permitir atualização após reinício. Nenhum teste automatizado ou fluxo Discord ao vivo foi executado.

### Correção: uma partida por pessoa, incluindo narradores (2026-10-27)

Erro relatado: /passe encontrava mais de uma narração ativa. Usuário esclareceu que não quer seleção entre partidas: só uma por pessoa. Retirada a seleção que estava sendo preparada nesta sessão. Causa identificada: busyElsewhere/streetMatchesForUser contavam só jogadores/desafios/convites e não narradores; aceite de narração não verificava ocupação externa; validações de início oficial também consultavam somente arrays de jogadores.

Implementado participation.ts com identificação compartilhada de participação e assertFreeForMatch, trava PostgreSQL por DiscordID e verificação no mesmo Serializable da alteração. Integrado à criação de amistoso, mutateStreetMatch (novos membros/convites/narradores), startScheduledMatch e início de competição. Estados encerrados não bloqueiam; lobby expira10min, jogo vivo não libera pessoa apenas por tempo. narrationUi recusa jogos encerrados. chooseActor mantém bloqueio de vínculos simultâneos, mas mostra mensagem privada com IDs, sem lançar erro genérico no /passe. Duplicações prévias ainda ativas exigem remover/transferir atribuição ou encerrar o jogo, sem cancelamento automático. Nenhum dado de jogo, XP ou saldo foi alterado pelo agente. Não houve execução de testes automatizados ou partida no Discord. Ativação por build e reinício, sem deploy/schema.

Validação da correção de exclusividade: build, typecheck, lint, format:check e git diff --check aprovados com Node24. Nenhum teste automatizado/Discord ao vivo executado.

### Pendente — lesão durante a partida (2026-10-30)

Decisão do usuário: ao se lesionar, o jogador sai imediatamente do jogo e não pode retornar naquela partida; a gravidade determina o afastamento adicional em partidas futuras. Resultado13–20 permite disputar a próxima partida, mas não retornar à atual. Apenas registrado nesta etapa, sem alteração do motor.

O código atual ainda chama rollInjury no encerramento oficial (rp/settlement.ts e competitions/settlement.ts). Antes de implementar, definir com o usuário em que momento/evento a lesão pode ocorrer e como aplicar a chance de8%, evitando transformá-la silenciosamente em8% por lance. Também definir reposição/substituição e continuidade do time após a saída. Manter faixas de gravidade e efeito de Canelas de aço enquanto não houver nova decisão. O texto enviado ao usuário descreve a regra desejada, não uma funcionalidade já entregue.
