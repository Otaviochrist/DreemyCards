---
goal: Auditar a main do DreemyCards e fundamentar a abertura do beta e a ordem das melhorias
version: 1.0
date_created: 2026-11-12
last_updated: 2026-11-12
owner: Otávio Christ
status: Planned
tags: [audit, security, economy, roleplay, performance, beta]
---

# Introduction

![Status: Planned](https://img.shields.io/badge/status-Planned-blue)

Plano confirmado após entrevista com o usuário. A auditoria abrange todo o bot, com prioridade em dinheiro, contratos, empréstimos, fichas e permissões. Deve produzir evidências reproduzíveis, medir a capacidade antes de recomendar limites e comparar o valor de corrigir, refatorar e completar funcionalidades do beta.

Este documento planeja a auditoria. Nenhuma conclusão de segurança, teste de carga, integração ou liberação de produção foi produzida nesta etapa. A preparação consistiu em leitura do repositório e de arquivos da main remota.

Base remota conferida em 12/11/2026: `e10f4b3e872ecd26d771646b362e8e46a24d11d0`, merge do PR #2, que completa o mercado. O checkout local estava em `cba341f`, com `README.md` e `.github/context-mode/sessions/stats-pid-15576.json` não rastreados. Preservar esses arquivos. No início da execução, conferir novamente a main e fixar o SHA efetivamente auditado.

## 1. Requirements & Constraints

- **REQ-001**: Inventariar todos os comandos, handlers, serviços, modelos, workers, renderizadores, scripts operacionais e CI. Cada área recebe status de cobertura e evidência ou motivo explícito para não validação.
- **REQ-002**: Priorizar integridade financeira, contratos, empréstimos, ficha e autorização. Cobrir também cartas, partidas, competições, nacionalidade, cargos, carreiras, imagens, experiência do usuário, operação e documentação.
- **REQ-003**: Bloqueiam a abertura defeitos comprovados que permitam perda/duplicação de dinheiro ou progresso, acesso indevido ou travamento de fluxo essencial. Falhas visuais menores podem compor o backlog. Registrar gravidade, probabilidade, confiança e decisão de bloqueio separadamente.
- **REQ-004**: Classificar cada apontamento como defeito reproduzido, risco fundamentado ainda não reproduzido, lacuna de validação, divergência de regra ou melhoria. Documentação histórica e resultados antigos são pistas, não prova do estado atual.
- **REQ-005**: Para cada defeito, registrar SHA, arquivo/linha, pré-condições, sequência, resultado esperado/observado, impacto, teste/evidência e correção mínima sugerida. Revisar cada conclusão duas vezes antes da entrega.
- **REQ-006**: Medir capacidade em ambiente declarado e apresentar limite recomendado com margem e restrições. Não transformar quantidade de testes aprovados ou microbenchmark em promessa de usuários simultâneos na hospedagem.
- **SEC-001**: Usar dados sintéticos e PostgreSQL descartável separado da produção. Banco, schema, papel de acesso e credenciais de teste devem estar identificados antes de qualquer mutação. O papel não deve acessar bancos de produção.
- **SEC-002**: Não usar token Discord real, publicar mensagens, registrar comandos, alterar cargos, acessar dados de jogadores ou testar carga contra Discord/produção nesta etapa. Simular a API nos testes. Validação externa pendente deve aparecer no parecer.
- **SEC-003**: Não imprimir segredos. Na revisão de arquivos versionados, qualquer ocorrência suspeita deve ser redigida nos relatórios. Não carregar o `.env` pessoal; fornecer configuração isolada explicitamente aos processos.
- **CON-001**: Planejamento e auditoria não autorizam correções no código funcional, atualização de pacotes, alteração de schema em produção, commit/push, merge ou deploy. Reprodutores, testes e relatórios podem ser produzidos em cópia isolada durante a execução futura.
- **CON-002**: Usar Node 24, instalação limpa a partir do lockfile e Prisma compatível com o SHA. O projeto usa `db push`, não migrations; somente aplicar schema no banco descartável.
- **GUD-001**: Ler `AGENTS.md` do SHA escolhido e instruções locais aplicáveis. Usar as orientações disponíveis de revisão de segurança, revisão de código e Jest quando pertinentes, sem transformar preferências de estilo em defeitos.
- **PAT-001**: Auditar de ponta a ponta: entrada Discord → autorização/validação → serviço/transação → persistência/fila → entrega/repetição. Conferir saldo e ledger, ficha e vínculo, estado da partida e recompensas, além da resposta exibida.

## 2. Implementation Steps

### Implementation Phase 1

- **GOAL-001**: Fixar a versão, o ambiente e a cobertura. Depende apenas deste plano. Concluída quando a base e o isolamento estão registrados e os checks têm resultado reproduzível.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-001 | Conferir `origin/main` de `Otaviochrist/DreemyCards`, registrar SHA completo e criar clone/checkout limpo isolado. Não executar `pull`, `reset` ou limpeza no checkout pessoal. Se a main avançar depois, manter o SHA fixo e registrar a diferença no encerramento. | Não | — |
| TASK-002 | Ler `AGENTS.md`, `package.json`, `prisma/schema.prisma`, `.github/workflows/ci.yml`, `src/index.ts`, `src/events/interactionCreate.ts` e documentos de decisões. Gerar inventário de pontos de entrada e matriz de áreas × cenários × evidências em `docs/auditoria-beta/cobertura.md`. Reconciliar decisões antigas e recentes, inclusive Promessa por personagem/conta e contratos anuais/legados, antes de afirmar regressão. | Não | — |
| TASK-003 | Preparar PostgreSQL descartável e Redis de teste quando disponível. Sobrescrever `DATABASE_URL`, `DATABASE_DIRECT_URL` e `COMPETITION_TEST_DATABASE_URL` com destinos de teste; impedir herança de `.env` e tokens. Validar host, database, schema e usuário efetivos. Ler os scripts antes de executá-los. A rotina `verify:economy` cria schema no servidor informado e não garante isolamento de produção sozinha. | Não | — |
| TASK-004 | Após TASK-003, executar `npm ci`, `npm run prisma:generate`, `npm run check`, `npm run format:check` e `npm run build`. Registrar versões, duração, saídas e falhas preexistentes. Não rodar `format --write` nem corrigir para obter aprovação. Consultar também CI do mesmo SHA; falha de ambiente deve ser distinguida de falha do produto. | Não | — |
| TASK-005 | Auditar lockfile e dependências com avisos atuais do registro/fontes oficiais, registrando data, versão afetada e caminho de uso. Separar dependência de runtime de desenvolvimento e vulnerabilidade alcançável de mero alerta. Não executar atualização automática. Revisar exposição de segredos nos arquivos versionados e diffs relevantes sem divulgar seus valores. | Não | — |

### Implementation Phase 2

- **GOAL-002**: Demonstrar invariantes de economia, mercado e personagem. Depende de TASK-001 a TASK-004. Concluída quando os casos abaixo têm resultados, reconciliação do banco e limites documentados.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-006 | Rastrear `financialTransaction`, créditos/débitos em `src/economy/wallet.ts`, `src/controllers/economyManager.ts`, recompensas de cartas e inicialização. Reutilizar `scripts/verify-economy.ts` exclusivamente no ambiente isolado; completar casos de clique duplo, saldo insuficiente, venda repetida e falha depois do commit. Reconciliar carteira, coleção e ledger antes/depois. | Não | — |
| TASK-007 | Revisar `src/economy/clubs.ts`, `contractTerms.ts`, `loans.ts`, `src/rp/clubService.ts`, `clubOfferUi.ts` e componentes de propostas descobertos no inventário. Executar TEST-002 a TEST-004 com PostgreSQL real, dois clientes independentes e barreiras de sincronização. Conferir contrato, camisa, vínculo, orçamento, consentimentos e revisão da proposta no aceite final. | Não | — |
| TASK-008 | Revisar `src/economy/payroll.ts`, contratos temporais, retorno de empréstimos e fechamento/reabertura de temporada. Executar TEST-005 com relógio controlado, processos reiniciados e workers concorrentes. Verificar se falha de um registro impede processamento dos demais e como é identificada. | Não | — |
| TASK-009 | Revisar `src/rp/sheetService.ts`, `sheetIdentity.ts`, `promise.ts`, `nationality.ts`, `playerRoles.ts` e chamadores de reset. Executar TEST-006 e TEST-007; conferir arquivo da ficha, geração de personagem, XP/atributos, contratos, associação e pendências. Não conceder benefícios retroativos nem alterar regras durante a auditoria. | Não | — |

### Implementation Phase 3

- **GOAL-003**: Verificar autorização e limites de confiança. Depende de TASK-002 e TASK-005; testes dependem de TASK-003/TASK-004. Pode ocorrer em paralelo à fase 2 com dados próprios.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-010 | Mapear slash, botão, select, modal, autocomplete e collectors em `src/events/interactionCreate.ts`, `src/controllers/collectorController.ts`, `src/controllers/adminFlow.ts` e `src/security/authorization.ts`. Testar usuário estranho, guild distinta, blacklist aplicada após abrir painel, permissões revogadas e identificador de recurso trocado. Autorizar no momento da mutação, incluindo callbacks antigos. | Não | — |
| TASK-011 | Verificar autorização de dono, técnico se implementado, jogador, capitão e staff nas ações efetivamente existentes; privacidade do histórico arquivado e relatórios; restrição da listagem de IDs ao admin. Distinguir função anunciada, prévia e função real. Avaliar vazamento em mensagens públicas, erros, anexos e logs. | Não | — |
| TASK-012 | Rastrear entrada até SQL, leitura/escrita de arquivos e downloads em `src/ui/remoteImage.ts`, leitores JSON e demais caminhos encontrados. Testar dinheiro inválido, limites de texto, IDs, payload legado/corrompido, URLs, redirects, DNS e tamanho de imagem usando servidores locais controlados/mocks. Avaliar rate limit com Redis, sem Redis e após reinício. Sem sondar serviços externos. | Não | — |

### Implementation Phase 4

- **GOAL-004**: Verificar ciclo jogável completo e recuperação. Depende da fase 1 e das regras reconciliadas; pode ocorrer em paralelo às fases 2 e 3 com dados próprios. Concluída com estados terminais e recompensas reconciliados.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-013 | Percorrer ficha → clube → escalação → partida → resultado → carreira/recompensa. Incluir motor RP/PvE/PvP, amistoso, cartas, rolagem, participação exclusiva, narrador/NPC, defesa, W.O., lesão e recuperação. Conferir `src/rp/streetPlay.ts`, `streetRuntime.ts`, `participation.ts`, `settlement.ts`, `rollFlow.ts` e persistência legada. Executar TEST-008. | Não | — |
| TASK-014 | Percorrer criação de competição/pré-temporada → confirmação → calendário → rodada → classificação → encerramento/prêmio. Cobrir liga, grupos e mata-mata existentes, pênaltis, ajustes da staff e reprocessamento de resultado. Usar `scripts/verify-competition-workflow.ts` no banco descartável e revisar `src/competitions/workflow.ts`, `runtime.ts`, `settlement.ts` e filas de comunicação. | Não | — |
| TASK-015 | Injetar falha antes/depois do commit, antes/depois do envio e entre envio e confirmação em cargos, propostas, narração, gols, overview e resultados. Usar reinício real de processo nos casos de durabilidade e mocks para Discord 403/404/429/5xx/timeouts. Verificar reentrega sem novo sorteio/crédito, progressão da fila e recuperação de trabalho atrasado. | Não | — |
| TASK-016 | Revisar payloads e renderizar localmente telas principais em `src/ui/`, `src/rp/` e `src/competitions/playerPanel.ts`. Conferir limites de componentes, imagens, paginação, estado vazio, mensagem expirada, clareza financeira e distinção prévia/real. Registrar que interação real no aplicativo Discord e hierarquia de cargos não foram validadas por essa simulação. | Não | — |

### Implementation Phase 5

- **GOAL-005**: Medir capacidade e limites de operação sem tráfego real. Depende da fase 1 e de fluxos instrumentados nas fases 2/4. Concluída com resultados brutos, curva de carga e recomendação condicionada ao ambiente.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-017 | Criar harness isolado em `scripts/audit-beta/` somente na cópia da auditoria. Registrar CPU disponível/quota, RAM/limite, Node, pool e latência do PostgreSQL, Redis, dataset, seed aleatória e caches. Separar serviços com banco, renderização Canvas e cenário misto com workers. Importar serviços sem iniciar login do bot. | Não | — |
| TASK-018 | Medir patamares de 1, 2, 4, 8, 16, 32 e 64 usuários simulados, sem tratá-los como capacidade prometida. Cada usuário gera uma interação a cada 5–15 s com sequência reproduzível; registrar carga oferecida e concluída, atrasos e fila. Em cada patamar: 30 s de aquecimento, 120 s de medição, três repetições independentes. No misto usar 40% consultas, 20% imagens, 20% ações de partida, 10% ficha e 10% mercado, com dados válidos próprios. Respeitar limite de participantes por partida e registrar também partidas simultâneas. | Não | — |
| TASK-019 | Medir p50/p95/p99 de confirmação inicial simulada, conclusão de serviço e renderização separadamente; throughput, erros, event-loop lag, CPU, RSS/memória externa do Canvas, pool, locks, retries, tamanho/idade do backlog e tempo de recuperação dos workers. Executar cenários de cache frio/quente, Redis disponível/indisponível e Discord simulado lento/429 separados do ensaio normal. Não mascarar saturação aguardando respostas antes de contabilizar a carga programada. | Não | — |
| TASK-020 | Interromper aumento de carga em qualquer violação de integridade/OOM ou, por duas janelas consecutivas de 30 s, RSS acima de 80% da memória disponível ao processo, CPU acima de 90% da quota, erro inesperado acima de 1%, confirmação inicial p99 ≥2 s ou event-loop lag p99 ≥250 ms. Reprovar também crescimento do backlog e de sua idade nas três últimas janelas de 30 s. No ensaio normal, exigir conclusão de pelo menos 95% da carga oferecida durante a coleta e drenagem das tarefas já devidas em até 120 s após parar novas entradas; distinguir tarefas futuras previstas de atraso. Registrar motivos; recusas de negócio previstas não contam como erro inesperado. Executar soak de 15 min no maior nível estável e conferir memória/fila após drenar. | Não | — |
| TASK-021 | Propor limite inicial de até 70% do maior nível estável repetível, arredondado para baixo com mínimo de um usuário, informando perfil, throughput, memória e partidas. Tratar essa margem como heurística e repetir o soak de 15 min no nível recomendado com o mesmo perfil e critérios da TASK-020. Se 64 passar, reportar somente limite inferior testado; não alegar máximo descoberto. Se o menor patamar falhar ou o soak crescer sem estabilizar, não recomendar limite. Sem equivalência com a hospedagem, publicar capacidade local e registrar a validação de produção pendente. | Não | — |

### Implementation Phase 6

- **GOAL-006**: Comparar melhorias de arquitetura, funcionalidade e operação pelo benefício ao beta. Depende do inventário; priorização final depende das evidências anteriores.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-022 | Avaliar acoplamento Discord/banco, transações que aguardam rede, duplicação de regra, leitores JSON, limites de consultas/caches/filas e testabilidade. Relacionar cada refatoração proposta a defeito, custo de mudança ou medida concreta. Comparar correção localizada e extração gradual com reescrita ampla; não recomendar reescrita apenas por tamanho dos arquivos. | Não | — |
| TASK-023 | Conferir build limpo, limpeza de JS obsoleto, boot com schema incompatível, recuperação no ready, shutdown, logs e alertas. Avaliar documentação de backup/restauração, atualização de schema, rollback compatível e registro de comandos. Ensaiar boot/restore apenas em ambiente descartável; não chamar `npm run deploy`. Registrar o que depende de configuração real da hospedagem. | Não | — |
| TASK-024 | Classificar sistemas como real, prévia, parcial ou apenas proposto. Avaliar técnico/influencer/redes sociais e outras ideias apenas conforme evidências atuais. Simular entradas/saídas de moeda e ritmo de progressão com as regras atuais, distinguindo emissão prevista de duplicação indevida; tratar ajuste de balanceamento como proposta. Para cada melhoria, registrar valor para o jogador no beta, risco, esforço S/M/L com justificativa, dependências e teste de aceite. Ordenar em corrigir antes do beta, estabilizar, completar fluxo útil e expansão posterior. | Não | — |

### Implementation Phase 7

- **GOAL-007**: Entregar parecer rastreável e revisado duas vezes. Depende das fases anteriores ou da explicitação de bloqueios de ambiente; cobertura incompleta impede alegar auditoria concluída integralmente.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-025 | Primeira revisão de cada achado: seguir chamador, validação, transação e recuperação para procurar proteções ignoradas. Segunda revisão por agente/revisor diferente: repetir o caso crítico e recalcular o estado final por consulta independente. Manter somente conclusões sustentadas; rebaixar suspeitas não comprovadas e registrar testes não executados. | Não | — |
| TASK-026 | Publicar `docs/auditoria-beta/relatorio.md`, `cobertura.md`, `capacidade.md`, `prioridades.md` e evidências sanitizadas. Relatório abre com quantidades por gravidade/estado e parecer: bloqueado, elegível no ambiente testado com pendências externas ou evidência insuficiente. Cada recomendação aponta achado, custo, dependência e critério de aceite. Conferir main novamente e declarar intervalo não auditado se ela tiver avançado. | Não | — |

## 3. Alternatives

- **ALT-001**: Revisar somente código e testes com mocks. Rejeitado como validação suficiente porque não demonstra locks, isolamento PostgreSQL, retomada após processo morto ou carga real dos serviços.
- **ALT-002**: Usar schema temporário no servidor de produção. Rejeitado para esta auditoria; compartilharia recursos e credenciais com jogadores reais.
- **ALT-003**: Fixar previamente 30/100 usuários ou a memória histórica de hospedagem. Rejeitado pelo usuário; medir primeiro e explicitar o ambiente.
- **ALT-004**: Corrigir conforme surgem achados ou reescrever o bot de imediato. Fora desta etapa; comparar propostas após reunir evidências preserva a base auditada.
- **ALT-005**: Testar tudo em Discord de homologação. Pode complementar depois, mas a validação aprovada agora é código, testes e banco descartável; não pressupõe servidor/token disponível.

## 4. Dependencies

- **DEP-001**: Acesso de leitura à main e a seus arquivos no GitHub. O conector confirmou o SHA durante o planejamento; o shell local apresentou falha de DNS. Na execução, obter uma cópia completa antes dos testes; registrar bloqueio de rede se persistir.
- **DEP-002**: Node 24, npm, dependências nativas de Canvas, PostgreSQL isolado e possibilidade de iniciar processos de teste. Se algum recurso faltar, concluir apenas a parte possível e identificar a validação pendente, sem substituir integração por mocks silenciosamente.
- **DEP-003**: Redis isolado para validar o modo distribuído. Ausência permite testar fallback, mas deixa a parte Redis pendente.
- **DEP-004**: CPU/RAM/quota e configuração da instalação real para extrapolar capacidade. A falta desses dados não impede benchmark local, mas impede certificar um limite na hospedagem.

## 5. Files

- **FILE-001**: `plan/process-auditoria-beta-v1.md` — único artefato criado durante este planejamento.
- **FILE-002**: `docs/auditoria-beta/{relatorio,cobertura,capacidade,prioridades}.md` — entregáveis futuros na cópia isolada; nenhum existe por efeito deste plano.
- **FILE-003**: `scripts/audit-beta/`, `tests/audit-beta/`, `docs/auditoria-beta/evidencias/` — locais futuros para harness, reprodutores e saídas sanitizadas. Não alterar scripts de runtime para facilitar testes.
- **FILE-004**: `tests/club-contracts.test.ts`, `tests/character-lifecycle.test.ts`, `tests/promise-lifecycle.test.ts`, `tests/helpers/rpLifecycleHarness.ts` — testes existentes confirmados na main. O harness declara que não emula isolamento PostgreSQL; separar sua evidência da integração real.
- **FILE-005**: `scripts/verify-economy.ts`, `scripts/verify-competition-workflow.ts`, `prisma/schema.prisma`, `src/economy/`, `src/rp/`, `src/competitions/`, `src/security/`, `src/commands/`, `src/controllers/`, `src/ui/` — fontes auditadas, sem correções automáticas nesta etapa.

## 6. Testing

- **TEST-001**: Carteira/cartas — inicialização repetida, débito simultâneo, compra/venda/recompensa duplicada e falha de entrega após commit. Saldo e coleção devem refletir somente operações confirmadas; emissão/destruição de moeda deve ter origem explícita no ledger.
- **TEST-002**: Contratação/transferência — dois clubes disputam jogador, candidatos disputam última vaga/camisa/teto; contraproposta concorre com aceite, recusa, expiração e troca de gestão. Somente revisão vigente e consentimentos válidos concluem; perdedor não deixa vínculo, débito ou reserva parcial.
- **TEST-003**: Contrato/multa — duração anual, 29/2, renovação e contrato legado; multa própria e compra pela multa concorrentes, saldo insuficiente e cláusula alterada após revisão. Uma única conclusão; conferir valores, destino do pagamento e regra de janela efetivamente aprovada.
- **TEST-004**: Empréstimo — 1/6 meses, valores inválidos, fim de mês, prazo além do contrato, percentuais 0/100 e salário ímpar. Parcelas somam salário original; aprovação é dos envolvidos na revisão atual; vaga e teto necessários ao retorno são preservados.
- **TEST-005**: Folha/retorno — vencimento coincidindo com pagamento, duas instâncias, atraso de várias semanas, temporadas fechadas, restart e um empréstimo inconsistente no lote. Reconciliar datas e contratos históricos, salário devido único e retorno único, inclusive cargos/avisos pendentes.
- **TEST-006**: Ficha — criação e reset concorrentes com treino, respec, contratação e partida; confirmação de personagem antigo; sorteio de fintas nas 12 faces, Promessa e limite d17/slots conforme regra vigente. Arquivo antigo só acessível à staff; nenhuma mistura de progresso entre personagens.
- **TEST-007**: Nacionalidade/cargos — última vaga disputada, reserva pendente, API lenta, falha parcial de cargo, reinício e atualização mais nova durante retry. Contagem/entrega devem respeitar capacidade e estado atual, preservando cargos externos. Ausência de permissão deve gerar pendência recuperável e diagnóstico.
- **TEST-008**: Partidas/competições — participação exclusiva, clique duplo, defesa aguardando humano, W.O., reinício antes/depois de entrega, finalização duplicada, correção de placar, premiação, lesão e recuperação após troca de clube. Nenhum sorteio, resultado, XP ou prêmio duplicado; casos de W.O. seguem regras específicas.
- **TEST-009**: Autorização/dados — todos os tipos de interação com identidade, guild, papel e blacklist inválidos; campos JSON legados/corrompidos; arquivo interno, banner remoto e texto arbitrário. Resultado esperado é rejeição segura sem efeito lateral ou exposição de dado privado.
- **TEST-010**: Carga/operação — curva e soak das TASK-017 a TASK-021; reinício em processo separado; fila atrasada; erro individual; boot com schema antigo e restauração de backup sintético. Mocks, integração real, medição local e verificações externas pendentes devem ser rotulados separadamente.

## 7. Risks & Assumptions

- **RISK-001**: A main pode mudar durante a execução. Fixar SHA e não misturar evidência entre versões; registrar novo commit ao finalizar.
- **RISK-002**: Documentos contêm checkpoints históricos que contradizem código/decisões recentes. Resolver cronologia; regra sem resolução permanece divergência a esclarecer, não defeito confirmado.
- **RISK-003**: API simulada não comprova permissões reais, hierarquia de cargos, configuração do Portal, latência do Discord ou aparência no celular. Registrar checklist externo e limitar o parecer.
- **RISK-004**: Dataset, host e banco locais podem favorecer ou prejudicar medição. Guardar configuração e distribuição de carga; não prometer capacidade de produção por proporcionalidade de RAM.
- **RISK-005**: Testes unitários podem reproduzir as mesmas suposições erradas da implementação. Usar regras independentes, consultas de reconciliação e segunda revisão dos casos críticos.
- **ASSUMPTION-001**: Não há autorização nesta etapa para operar em produção ou implementar correções. A execução futura da auditoria pode acrescentar somente artefatos de validação no ambiente isolado.
- **ASSUMPTION-002**: Os limiares de benchmark são critérios técnicos iniciais de diagnóstico, não SLA contratado. Qualquer revisão desses critérios deve ser registrada antes de repetir o ensaio, sem ajustá-los apenas para aprovar o resultado.

## 8. Related Specifications / Further Reading

- [Main usada para preparar o plano](https://github.com/Otaviochrist/DreemyCards/commit/e10f4b3e872ecd26d771646b362e8e46a24d11d0)
- [AGENTS.md](../AGENTS.md)
- [Economia dos clubes](feature-economia-clubes-v1.md)
- [Competições e clubes](feature-competicoes-clubes-v1.md)
- [Operação de competições](../docs/competicoes-operacao.md)
- [Decisões de competições](../docs/competicoes-decisoes.md)
- [Continuidade de carreira e nacionalidades](../docs/continuidade-carreira-nacionalidades-2026-11-03.md)
- [Arquitetura](../docs/codebase/ARCHITECTURE.md)
- [Testes](../docs/codebase/TESTING.md)
- [Preocupações históricas do codebase](../docs/codebase/CONCERNS.md)
