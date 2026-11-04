---
goal: Reformar a economia pessoal e financeira dos clubes do RP
version: 1
date_created: 2026-10-09
last_updated: 2026-10-13
owner: Codex e Otavio
status: Completed
tags: [economia, clubes, prisma, continuidade]
---

# Introduction

![Status: Completed](https://img.shields.io/badge/status-Completed-brightgreen)

Documento de continuidade da implementação autorizada por Otavio. Deve ser atualizado após cada etapa. Outra IA deve ler este arquivo, conferir `git diff` e continuar da primeira tarefa pendente. Não desfazer mudanças locais preexistentes.

## 1. Requirements & Constraints

- **REQ-001**: Carteira independente por Discord ID, em reais inteiros (`BigInt`), com R$10.000 iniciais uma vez. Arquivar dinheiro antigo; cartas/fichas não são apagadas.
- **REQ-002**: Packs Bronze/Prata/Ouro/Lendário = R$3.000/6.000/10.000/15.000. Compra de cartas = tabela anterior dividida por 5.000; revenda = 1% da compra. `/obter` = 1 hora; diário = 24h. Redistribuição grátis na primeira vez; base paga R$10.000 e dobra.
- **REQ-003**: Série A 2026. Faixa A: Flamengo/Palmeiras (transferência 1.000.000, teto semanal 60.000); B: Botafogo/Corinthians/Cruzeiro/Fluminense/São Paulo (750.000,45.000); C: Athletico-PR/Atlético-MG/Bahia/Grêmio/Internacional/RB Bragantino/Santos/Vasco (500.000,30.000); D: Chapecoense/Coritiba/Mirassol/Remo/Vitória (300.000,20.000).
- **REQ-004**: Verba de transferência entra só uma vez por clube, acumula e não converte em salário. Dono atual administra. Teto salarial semanal não é caixa: sistema emite só salários contratados; sobra não acumula. Dono sozinho pode receber até 40% do teto.
- **REQ-005**: Temporada financeira manual pela staff, sem máximo de semanas. Contratos por temporada com proposta/aceite. Pagamento segunda-feira 00:00 America/Sao_Paulo, recupera semanas atrasadas uma vez, sem salários fora de temporada. Sem requisito de atividade ou número de membros.
- **REQ-006**: Transferência negociada livremente com comprador/vendedor/jogador. Staff abre janelas; agentes livres podem assinar fora delas. Saída durante contrato exige liberação; após expiração é livre. Dono deve passar cargo antes de sair.
- **REQ-007**: Venda de atleta reserva 20% como despesa operacional anual; 80% vão a transferências. Reserva é liquidada no encerramento. Verba inicial e aportes da staff são isentos. Staff pode aportar com motivo e auditoria.
- **REQ-008**: Membros veem resumo; dono/staff veem contratos e lançamentos. Campeonatos/bilheteria/prêmios ficam para depois; futura parcela salarial aumenta teto da próxima temporada, não desta.
- **SEC-001**: Movimentações e aceites atômicos, saldo não negativo, chave única para inicialização/folha e permissões conferidas no serviço. Não pagar duas vezes uma pessoa na mesma semana.
- **CON-001**: Projeto usa `prisma db push`, sem migrations. Não remover a coluna antiga `money` agora; ela é legado e precisa ser preservada para consulta/rollback.
- **CON-002**: Antes desta tarefa já estavam modificados AGENTS.md, schema, fichaCommand, economy/rp config, packUi, fichaHub/play/sheetUi/store, testes ficha-hub e assets/docs. Preservar esse trabalho.

## 2. Implementation Steps

### Implementation Phase 1 — Persistência e carteira

- **GOAL-001**: Modelos, inicialização idempotente, preços, ledger e integração de toda economia pessoal.

| Task     | Description                                                                             | Completed | Date       |
| -------- | --------------------------------------------------------------------------------------- | --------- | ---------- |
| TASK-001 | Criar este documento com decisões e progresso concreto                                  | ✅        | 2026-10-09 |
| TASK-002 | Acrescentar modelos Prisma; criar `src/economy/wallet.ts` e `src/config/clubEconomy.ts` | ✅        | 2026-10-09 |
| TASK-003 | Integrar compra/venda/packs/obter/ficha/admin/money; substituir mensagens € por R$      | ✅        | 2026-10-09 |

### Implementation Phase 2 — Clubes e temporada

- **GOAL-002**: Contratos, transferências, folha persistente e comandos financeiros.

| Task     | Description                                                                                      | Completed | Date       |
| -------- | ------------------------------------------------------------------------------------------------ | --------- | ---------- |
| TASK-004 | Serviço `src/economy/clubs.ts`: orçamento, temporada, contratos, aceites, transferências, saída  | ✅        | 2026-10-09 |
| TASK-005 | Folha por períodos de 7 dias com snapshots históricos de contratos/membros e recuperação no boot | ✅        | 2026-10-09 |
| TASK-006 | Adaptar `/clube`, integrar painel `/admin`, permissões e histórico                               | ✅        | 2026-10-09 |

### Implementation Phase 3 — Ativação e validação

- **GOAL-003**: Entrega funcional, documento de operação e verificações.

| Task     | Description                                                                                    | Completed | Date       |
| -------- | ---------------------------------------------------------------------------------------------- | --------- | ---------- |
| TASK-007 | Inicialização de usuários existentes, bootstrap financeiro dos clubes, adaptar reset de ficha  | ✅        | 2026-10-09 |
| TASK-008 | Gerar Prisma, typecheck, lint e testes significativos das invariantes econômicas               | ✅        | 2026-10-13 |
| TASK-009 | Aplicar schema/inicialização ao banco de testes autorizado, build e atualizar AGENTS/documento | ✅        | 2026-10-13 |

### Registro de continuidade

- Estado atual em 2026-10-13: TASK-001 a TASK-009 concluídas. Implementação e validação final prontas; ativação no Discord é etapa operacional pendente, descrita ao fim deste arquivo.
- Base da retomada: commit `9217a0c` (`economia nao completa`), checkout limpo ao iniciar. O usuário commitou o trabalho anterior entre sessões. Nesta retomada nenhum commit foi criado; correções de formatação e documentação estão no workspace.
- Schema e inicialização foram executados em 2026-10-09. Naquele momento foram criadas 5 carteiras de R$10.000 (total R$50.000); não reinicializar riqueza nem assumir que esse total permanece igual depois de uso do bot.
- Carteiras antigas somavam €1.980.700.000 em 4 contas de cartas; havia 3 fichas e 0 clubes na consulta inicial. Saldos legados preservados. Usuário autorizou reiniciar a economia no ambiente controlado.
- Para continuar, ler primeiro o encerramento de 2026-10-13 abaixo. O checkpoint de 2026-10-09 permanece como histórico, com pendências que já foram resolvidas.

## 3. Alternatives

- **ALT-001**: Preservar/converter riqueza antiga foi rejeitado; reinicialização autorizada.
- **ALT-002**: Salário por jogo, teto de semanas, atividade mínima, aprovação para assumir clube, realocação entre verbas e cota de revenda foram rejeitados.

## 4. Dependencies

- **DEP-001**: PostgreSQL e Prisma 6; schema adicional precisa de db push.
- **DEP-002**: Slash commands alterados precisam de `npm run deploy`; produção exige build/reinício.

## 5. Files

- **FILE-001**: `prisma/schema.prisma`, `src/economy/*`, `src/config/clubEconomy.ts`: persistência e regras.
- **FILE-002**: comandos/cards e controllers existentes: substituir leitura/escrita de saldo antigo.
- **FILE-003**: `/clube`, `/admin`, boot, AGENTS.md: interfaces, folha e documentação.

## 6. Testing

- **TEST-001**: Inicialização única/arquivo legado, débitos concorrentes, ledger e ausência de saldo negativo.
- **TEST-002**: Teto salarial total/dono, contrato aceito, permissões, transferência com três partes e imposto reservado.
- **TEST-003**: Folha idempotente, reinício atrasado, mudança de clube/contrato e fechamento sem pagamentos fora de temporada.
- **TEST-004**: Typecheck/lint e regressões de economia existentes; não validar bot Discord ao vivo sem sessão disponível.

## 7. Risks & Assumptions

- **RISK-001**: Tetos somados permitem R$685.000 de emissão salarial semanal. Sem duração máxima/atividade obrigatória, controle de inflação depende da staff fechar temporadas.
- **RISK-002**: Venda de cartas grátis ainda emite dinheiro, embora por 1% do preço de compra; monitorar circulação/entradas/saídas no painel.
- **ASSUMPTION-001**: Valores são reais inteiros; propostas expiram em 72h; salário usa semanas civis, sem pró-rata. Um jogador recebe no máximo uma folha por semana civil.
- **ASSUMPTION-002**: Membros antigos preservados sem salário. Assumir clube não contrata dono automaticamente; ele cria seu contrato explicitamente.
- **ASSUMPTION-003**: Futuros detalhes de divisão de bilheteria/premiação não fazem parte desta fase; não inventar competição/tabela nem aumentar teto com vendas atuais.

## 8. Related Specifications / Further Reading

- [Lista CBF Série A 2026](https://www.cbf.com.br/futebol-brasileiro/times/campeonato-brasileiro/serie-a/2026)
- [Levantamento EY 2025](https://www.ey.com/pt_br/insights/media-entertainment/levantamento-financeiro-clubes-brasileiros)
- Plano aprovado no chat: reforma da economia pessoal, contratos e clubes; continuar sem repetir perguntas já respondidas.

### Evidências de implementação — 2026-10-09

- Criados 6 modelos `dreemyeconomy_*`: wallets, ledger, clubs, seasons, contracts, offers. Coluna antiga `money` preservada. Prisma Client gerado com Node24.
- `src/economy/wallet.ts`: starter idempotente, arquivo legado, ledger e transação Serializable com retry de conflitos.
- `src/economy/clubs.ts`: orçamento por nome real (não repete ao recriar), contratos temporais, ofertas 72h/3 partes, reserva20%, temporadas/janelas e folha por tick persistido.
- `src/economy/payroll.ts`: recuperação no boot e ciclo de1min. `/clube` usa propostas persistentes por ID; `/admin` inclui temporada/janela/aporte/relatório.
- Carteira integrada em pack/shop/obter/ficha/admin/money. `money` antigo é usado só para snapshot e criação legada.
- Próximo passo de outra IA: seguir o checkpoint abaixo. O schema ativo e as carteiras já foram inicializados; não tratar essa etapa como pendente.
- O shell usa Node22 por padrão. Para scripts Prisma/tsx usar `PATH=/storage/home/otavio.christ/.nvm/versions/node/v24.21.0/bin:$PATH`. Prisma em Node22 segfaultou; Node24 gerou cliente normalmente.

### Checkpoint de saída solicitado pelo usuário — 2026-10-09

**Estado real do banco:** `prisma db push` concluído, com os 6 modelos econômicos. Inicialização concluída: 5 carteiras, R$10.000 por carteira, circulação pessoal total R$50.000. Dinheiro antigo preservado na coluna legada e arquivado em `legacyMoney`. Nenhum clube ou temporada financeira foi criado automaticamente. A base consultada tinha 4 contas de cartas e 3 fichas; a união dos IDs tem 5 usuários.

**Problema operacional resolvido:** o db push pelo pooler Neon falhou com `no schema selected to create in`; nenhuma tabela original foi removida. A conexão direta, derivada removendo `-pooler` do host, aplicou o schema com sucesso. `scripts/prisma-push.cjs` agora faz isso automaticamente ou usa `DATABASE_DIRECT_URL`, sem imprimir credenciais. O runtime continua usando `DATABASE_URL`.

**Verificações concluídas antes dos ajustes finais:**

- `npm run build`: aprovado, Prisma Client gerado com Node24 e TypeScript compilado.
- `npm run typecheck`, `npm run lint`, `npm run format:check`: aprovados.
- `npm test -- --runInBand`: 9 suites, 89 testes aprovados.
- Tipagem explícita de `scripts/verify-economy.ts` e `scripts/initialize-economy.ts`: aprovada.
- Serialização local dos builders Discord: 27 slash commands, 8 páginas de ajuda e 15 ações administrativas aprovadas; nenhum comando publicado por essa verificação.
- `npm run verify:economy`: integração passou em execução anterior, em schema temporário descartado; repetir após correções finais.

**Ajustes feitos após esses checks, ainda sem validação final conjunta:**

1. `src/controllers/adminFlow.ts`: relatório inclui salários emitidos nos últimos 7 dias, inclusive recuperação atrasada.
2. `src/economy/clubs.ts`: extraído `payrollTick`; fechamento reavalia vencimentos dentro da transação, evitando perder folha na virada semanal. Confere ID da temporada esperada e usa timeout de 120s.
3. `src/controllers/adminFlow.ts`: reset de ficha avisa na confirmação que contrato do sucessor acima de 40% será encerrado; registra `contract.owner-limit` no ledger, inclui afetado no audit e no resultado. Reset passou a usar `financialTransaction` com retry.
4. **Correção de cooldown em andamento:** revisar `src/controllers/economyManager.ts`, `src/commands/economy/packCommand.ts` e `src/commands/utils/obterCommand.ts`. Problema encontrado: reservar cooldown antes de entregar cartas pode consumir prazo sem recompensa em falha/reinício. Direção da correção: pack diário deve reservar cooldown e entregar cartas na mesma transação; `/obter` deve persistir recompensa e cooldown antes da resposta Discord, mantendo botão de venda sem pagar repetidas duas vezes. Não assumir esses arquivos finalizados sem ler o código atual.

**Sequência concreta para continuar:**

1. Ler este plano, `AGENTS.md`, `git status` e o diff dos três arquivos de cooldown; preservar trabalho anterior de ficha/treino/assets.
2. Concluir/revisar o item 4 e conferir integração com `scripts/verify-economy.ts`. Atualizar teste de integração somente se houver autorização para verificar; esta etapa já havia sido prevista no plano aprovado.
3. Com Node24, executar typecheck/lint/format/build e verificações previstas; registrar resultados novos aqui. O `dist` atual precede ajustes finais, portanto precisa de novo build.
4. Atualizar `AGENTS.md` (contagem atual 9 suites/89 testes, boot com inicialização econômica, script de inicialização/verificação e comportamento de cooldown final).
5. Ativação no Discord permanece pendente: reiniciar o processo com build atualizado e registrar slash commands com `npm run deploy`. Não afirmar que foi verificado no Discord ao vivo. Não abrir temporada automaticamente: staff abre pelo `/admin` quando decidir começar pagamentos.

**Controle de entrega:** nenhuma alteração commitada, nenhum deploy de slash commands executado, nenhum bot reiniciado por esta implementação. Os arquivos estão salvos no workspace `main`. Documento segue `In progress` porque a última correção e a validação conjunta ainda faltam.


### Encerramento da implementação — 2026-10-13

**Etapa concluída:** TASK-009. Os itens pendentes no checkpoint anterior foram revisados e resolvidos. Não existe implementação econômica pendente para esta versão.

**Correção final de cooldown:** `awardCardsWithStatus` em `src/controllers/economyManager.ts` grava cartas, crédito de repetidas, cobrança e cooldown na mesma transação Serializable. Conflito, saldo insuficiente e cooldown têm motivos distintos. `packCommand.ts` utiliza essa operação para packs pagos e diários. `/obter` grava a recompensa antes da resposta Discord: carta nova já pertence ao elenco, botão Manter confirma, botão Vender remove e credita atomicamente usando `sellPlayer`. Repetidas são vendidas imediatamente sem botões de novo crédito. Se o processo reiniciar ou a mensagem falhar depois da transação, a recompensa continua no banco; botões antigos podem expirar, mas a carta pode ser vendida pelo `/shop`.

**Outras correções confirmadas:** fechamento da temporada reavalia folhas vencidas dentro da transação antes de desativar; reset de ficha informa e audita encerramento do contrato do sucessor acima do limite de 40%; relatório da staff apresenta salários emitidos nos últimos 7 dias, incluindo folhas atrasadas.

**Validação final em Node24:**

- `npm run build`: aprovado, com cliente Prisma gerado e compilação TypeScript.
- `npm run typecheck` e `npm run lint`: aprovados.
- `npm test -- --runInBand`: 9 suites e 89 testes aprovados.
- `npm run verify:economy`: aprovado usando endpoint direto e schema aleatório temporário descartado; cobre carteira, concorrência, compra/venda/packs, contratos, aceites, reserva, folha histórica/idempotência e orçamento único. Não alterou o schema da economia ativa.
- Formatação: corrigidos somente `packCommand.ts` e `obterCommand.ts`, os dois arquivos que ainda tinham problemas após a última edição; `npm run format:check` aprovado; `git diff --check` também aprovado.
- O teste de integração atual não simula a interface Discord nem todos os ramos de cooldown. Atomicidade foi conferida no serviço; comportamento visual e aceites no cliente Discord ainda dependem de validação ao vivo.

**Ativação operacional pendente (não realizada pelo agente):**

1. Usar Node24 (por exemplo `nvm use 24`). Neste workspace o build já existe; em outro checkout executar `npm run build`.
2. Registrar a nova assinatura de `/clube` e a descrição de `/obter` com `npm run deploy`, no ambiente com `DISCORD_CLIENT_ID`, token e guild corretos.
3. Reiniciar o bot com o processo/hosting habitual, usando esse build. Não iniciar uma segunda instância sem encerrar a anterior.
4. Staff abre a temporada pelo `/admin` → Temporada financeira → ação `abrir` e nome. Não há temporada aberta automaticamente, portanto não há emissão salarial até essa ação.
5. Jogador cria ficha e assume clube. O dono usa `/clube` → **Contratar ou renovar**, e o jogador responde em **Propostas**. O dono aceita o próprio contrato por esse mesmo painel para receber salário.
6. Para transferências, staff abre a janela; comprador usa `/clube` → **Propor transferência**, e vendedor e jogador aceitam pelo painel **Propostas**. Monitorar relatório e encerrar temporada pela staff quando necessário.

**Limites e decisões preservadas:** máximo teórico R$685.000 de salários/semana se os vinte clubes ocuparem todo o teto. Temporada não tem limite automático de duração: controle de emissão é responsabilidade da staff, conforme decisão aprovada. Campeonatos, tabela, bilheteria e prêmios continuam fora desta versão.

**Continuidade:** `AGENTS.md` atualizado com boot, carteira, cooldown, scripts e resultados finais. Nenhum novo reset, novo aporte, abertura de temporada, deploy Discord ou reinício foi executado nesta retomada. Publicação/reinício não foram verificados ao vivo.

## Pendente — adequar economia ao sistema de transferências aprovado (2026-10-30)

O usuário pediu registrar estas regras para uma futura revisão e adequação da economia. São decisões de produto; ainda não foi verificado se o código atual atende a cada uma. Nesta etapa houve somente documentação, sem alteração de contratos, saldos, temporadas, janelas ou serviços.

### Regras aprovadas

- Duas janelas por temporada: meio do ano da18ª até a21ª rodada; final do ano da última partida da temporada até a3ª partida da temporada seguinte.
- Capitães podem rescindir contratos desde que apresentem motivo plausível.
- Jogador pode solicitar saída após completar10 partidas pelo clube; antes disso, somente com janela de transferências aberta.
- Com janela fechada, não permitir rescisão antes de10 partidas nem empréstimos.
- Cada jogador pode trocar de clube no máximo3 vezes por temporada, respeitando as condições anteriores.
- Outro clube interessado paga125% do valor do jogador para realizar a rescisão. Pagamento também respeita janela, quantidade de partidas e limite de trocas.

### Revisão necessária antes de implementar

- Comparar com src/economy/clubs.ts, configurações financeiras, contratos/ofertas, painel /clube, temporada e calendário de competições; não presumir que o sistema atual já está ajustado.
- Definir como calcular o valor do jogador (base dos125%) e o destinatário/distribuição da rescisão, conciliando com a regra atual de80% ao vendedor e20% de reserva. Não aplicar125% ao salário ou a outro valor sem decisão explícita.
- Definir quais partidas contam para as10, como contar e reiniciar vínculo, e quais movimentações consomem as3 trocas (saída voluntária, dispensa, empréstimo/retorno, clube inicial).
- Esclarecer aplicação do mínimo de10 partidas à rescisão pelo capitão, pois o texto também autoriza dispensa com motivo plausível.
- Definir calendário de referência para clubes em várias competições e temporadas com número diferente de rodadas; não abrir/fechar automaticamente a janela com base numa competição arbitrária.
- Esclarecer início da segunda janela quando a temporada financeira já encerrou, abrangência na temporada seguinte e operações permitidas fora da janela após10 partidas.
- Definir regras de empréstimos: duração, salário, taxa, vagas, retorno e consentimentos. O texto aprovado proíbe empréstimos com janela fechada, mas não especifica todo o funcionamento.
- Preservar carteira pessoal separada da verba do clube, tetos salariais, consentimentos, ledger/auditoria e idempotência. Nenhum reset de economia foi autorizado por este pedido.
