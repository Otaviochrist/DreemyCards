# Auditoria de arquitetura — 09/11/2026

**Recomendação:** continuar no bot atual, com uma rodada delimitada de consolidação das fronteiras de negócio. Evoluir para um monólito modular e deixar aberta a possibilidade de uma interface nova sobre os mesmos casos de uso. A evidência disponível não justifica reescrever o produto nem abandonar 100% a base existente.

**Escopo e limites.** Snapshot `a0d49f0`, incluindo `cba341f` e a refatoração `fc37863`. Varredura estrutural de 163 arquivos TypeScript em `src`, aproximadamente 24,3 mil linhas físicas, com leitura aprofundada dos caminhos de ficha, Promessa, criação, treino, redistribuição, reset, arquivamento, carreira, cargos, economia, interação e recuperação de partidas. Uma aplicação alternativa não foi fornecida: o esclarecimento do usuário aponta para funcionalidades dos commits recentes. Não há referência identificável ao Renam nos materiais consultados; os critérios abaixo são de engenharia e não são atribuídos a ele.

**Resumo de segurança confirmado nesta revisão**

| Severidade | Achados confirmados |
| --- | ---: |
| Crítica | 0 |
| Alta | 0 |
| Média | 0 |
| Baixa | 1 |

Esses números não certificam ausência de vulnerabilidades. A consulta de advisories do npm falhou por indisponibilidade de acesso ao endpoint; dependências não receberam certificação de segurança. A varredura por padrões de credenciais em 662 arquivos textuais versionados encontrou apenas candidatos em documentação, template e teste; nenhum segredo real foi confirmado. Não foi feita investigação de todo o histórico Git.

**Validação executada.** Node 24.13.0; `npm run check`: typecheck, lint e 632 testes em 63 suítes aprovados. O primeiro typecheck falhou porque o Prisma Client instalado era anterior ao schema; regenerá-lo resolveu os erros. A geração normal tentou baixar engines Linux e falhou por rede: foi usada uma cópia temporária do schema com target nativo Windows, sem mudar o schema versionado ou executar operações no banco.

`format:check` acusou 227 arquivos neste checkout Windows. Uma segunda verificação com a API do Prettier, normalizando CRLF para LF somente em memória, aprovou os 227 arquivos. Não houve reformatação. Não executei integração Postgres, carga, Discord ao vivo, deploy ou consulta a métricas de produção. Os testes Jest não substituem essas verificações.

**1. O que sustenta continuar na base atual**

- `economy/wallet.ts:8` centraliza transações Serializable e retries. Saldo e ledger são gravados na mesma operação; dinheiro usa BigInt. É infraestrutura de consistência útil, já exercitada pelo produto.
- `rp/store.ts:74` reivindica o treino diário por atualização condicional; `rp/store.ts:146` relê a ficha na transação antes de gastar XP. A interface antiga não decide o saldo atual.
- `rp/sheetService.ts:28` concentra a redistribuição e o débito. A suíte verifica que redistribuir não repõe descontos nem altera XP indevidamente.
- `rp/promise.ts:23` valida quantidade de faces, atributos, slots e teto antes de substituir o progresso. `getOrCreatePromiseRoll` persiste o resultado por conta; reabrir o painel não implica novo resultado persistido.
- `competitions/career.ts:103` diferencia os jogos pelo UUID da ficha, além do Discord ID. Um novo personagem não herda automaticamente a carreira do anterior.
- Há leitores de JSON, controle de revisão de estado, recibos idempotentes para efeitos e mecanismos de recuperação/publicação. Uma reescrita teria de reproduzir essas proteções e suas exceções históricas.

O resultado é uma base com dívida arquitetural relevante e mecanismos de correção já valiosos. Número de arquivos grandes, sozinho, não demonstra inviabilidade.

**2. Prioridade alta de confiabilidade: transações dependem da latência do Discord**

Evidências: `rp/nationality.ts:137` abre uma transação e mantém o lock de capacidade enquanto consulta cargos e pagina membros (`:163`, `:168`), com timeout de 60 segundos. `rp/playerRoles.ts:66` mantém uma transação durante GET/PUT/DELETE de cargos, com timeout de 30 segundos.

Consequência: conexão do banco fica ocupada durante espera de rede, paginação e rate limit. Na nacionalidade, a trava abrange o servidor, portanto usuários escolhendo países diferentes também disputam a conclusão. Não medi saturação ou deadlock em produção; o caminho que permite essa pressão está confirmado.

Há uma distinção importante: a criação concede a nacionalidade depois do commit, e a fila de cargos preserva pendências. Não identifiquei concessão antecipada de cargo de nacionalidade nessa transação. O problema é o tempo de ocupação e, na sincronização de cargos, o efeito externo acontecer antes de a transação terminar.

Correção proposta: executar consultas remotas fora da transação; dentro dela, revalidar uma visão de ocupação com validade explícita e criar reserva persistente. Para cargos, reivindicar job com lease/versão em transação curta, chamar Discord fora dela e finalizar condicionalmente pela mesma versão. Preservar estados ambíguos e reconciliação. Simplesmente retirar os locks abriria outra corrida e não é uma correção aceitável. Definir também como conciliar alterações manuais de cargos no Discord.

Essa recomendação acompanha a [documentação do Prisma 6 sobre transações](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions), que orienta evitar chamadas de rede e transações prolongadas.

**3. Prioridade alta de evolução: reset ainda é um caso de uso dentro do adaptador**

Evidência: `controllers/adminFlow.ts:561`. O handler decide Promessa, encerra contratos/propostas, verifica partidas, trata sucessão, aplica limite salarial do novo dono, cancela jogos, arquiva/apaga ficha, registra efeito e agenda cargos. Depois produz a resposta Discord. O arquivo tem aproximadamente 785 linhas; o problema central é a quantidade de regras coordenadas ali.

Correção proposta: um caso de uso de ciclo de vida da ficha, recebendo identidade do ator, alvo, UUID esperado e intenção explícita. O resultado deve informar efeitos de clube/contrato/arquivo/cargos para o adaptador apresentar. Toda a transação atual deve permanecer atômica. Evitar transformar cada update em um serviço com transação própria.

Critérios: reset concorrente com entrada em partida, sucessão com contrato acima do limite, falha após encerramento de contrato e repetição da confirmação não podem deixar efeitos parciais. Testar com Postgres isolado; os mocks atuais não provam comportamento real de locks, rollback e isolamento.

**4. Prioridade média: a separação por serviços ainda não estabelece dependências estáveis**

Evidências: `competitions/calendarService.ts:5` é uma reexportação; boa parte de `editionService.ts` também delega ao `service.ts` de aproximadamente 784 linhas. Isso cria uma fachada útil, mas não remove concentração de responsabilidades. A busca estrutural encontrou acesso direto a modelos Prisma em 12 arquivos de comandos; não significa que todos precisem ser convertidos imediatamente.

Confirmei também o ciclo de imports de valores `economy/clubs.ts → competitions/communication.ts → competitions/service.ts → economy/clubs.ts`. Uma segunda análise usou JavaScript transpilado para excluir relações que desaparecem por serem somente tipos. Há outro grupo de dependências recíprocas entre execução de RP, persistência, UI de narração e live de competições. Não houve falha de inicialização demonstrada; o risco é dificultar manutenção e mudanças na ordem de inicialização.

Correção proposta: estabelecer portas públicas pequenas entre contextos. O enfileiramento de avisos não deve exigir importar o serviço geral de competições; mover a responsabilidade de outbox para um módulo coeso ou fornecer a dependência explicitamente ao orquestrador. No RP, persistência não deve precisar importar a orquestração de competições para encerrar um fluxo. Começar por esses ciclos, preservando fachadas públicas durante a transição.

Não recomendo criar uma interface de repositório por tabela nem encapsular todo método do Prisma. Interfaces devem proteger regras ou efeitos externos com variação real.

**5. Prioridade média: fronteiras de JSON ainda aceitam dados sem validação suficiente**

Evidências: `controllers/adminFlow.ts:641` usa `live.state as Record<string, unknown>` e `:650` espalha `match.state` com cast. Há caminho semelhante em `:403`. Eles estão fora dos leitores exigidos pelo AGENTS. `competitions/config.ts:30` faz spread/cast de configuração; `competitions/runtime.ts` também interpreta diretamente o payload da outbox.

Consequência: TypeScript aceita uma forma que o banco não garantiu. No reset, um estado antigo nulo pode interromper a operação; na configuração, `{ zones: null }` sobrepõe o array padrão e pode quebrar o chamador. Isso é risco de dado corrompido/legado ou escrita fora do contrato; não foi demonstrada entrada pública que injete esses JSONs.

Correção proposta: leitores específicos com fallback que não libere efeitos, contexto para diagnóstico e teste de dado válido, parcial, inválido e ausente. Incluir versões explícitas para snapshots de personagem e novos payloads duráveis. Não é necessário normalizar todo o estado de jogo em tabelas.

**6. Prioridade alta de operação: exceção fatal é apenas registrada**

Evidência: `index.ts:16` instala `uncaughtException` e continua após o log. Não há política explícita de encerramento/reinício nesse handler.

Correção proposta: distinguir erro recuperável de operação de falha fatal do processo. Para a falha fatal, usar diagnóstico apropriado e saída não zero, com reinício supervisionado e recuperação persistente já existente. Para parada normal, definir drenagem dos workers, fechamento do cliente e desconexão do Prisma com prazo. Não recomendar aguardar indefinidamente no handler fatal. A [documentação do Node 24](https://nodejs.org/docs/latest-v24.x/api/process.html#warning-using-uncaughtexception-correctly) desaconselha retomar operação normal após esse evento.

**7. Segurança baixa, confiança alta: blacklist não cobre os modais de aparência**

Evidências: o router encaminha `ficha:look:modal` e `money:look:modal` sem a verificação usada para slash commands; `rp/sheetLook.ts:108` e `controllers/moneyUi.ts:109` também não a fazem.

Trechos relevantes: `await handleFichaLookModal(this.client, interaction)` no router e `await saveSheetLook(client, sheet, banner ?? null, color)` no handler. Um modal aberto antes do bloqueio pode salvar aparência depois dele.

Reprodução: execução do router real com adaptador de banco simulado cuja consulta de usuário devolveria `blacklist: true`: resultado `blacklistChecks=0`, `visualWrites=1`. Não foram usadas credenciais ou operações de banco reais. O impacto demonstrado limita-se à própria aparência; não há prova de acesso administrativo, dinheiro ou dados alheios.

Correção proposta: guarda comum para componentes/modais de usuário, antes de despachar, com exceções explícitas quando necessárias. Testar bloqueio aplicado entre abertura e submissão do modal. Isso evita depender de cada novo handler lembrar da mesma política.

Revise a correção antes de aplicá-la. Nenhum patch de código foi aplicado nesta auditoria.

**8. Promessa, drible, redistribuição e reset: separar regra implementada de decisão de produto**

| Operação | Comportamento observado | Consequência |
| --- | --- | --- |
| Criar ficha | D12 de Promessa, sucesso em 11/12; fintas em sorteio separado | 1/6 de probabilidade de Promessa, supondo sorteio uniforme |
| Promessa | Três faces adicionais e três melhorias por 4 XP | Aceleração inicial e desconto limitado |
| Atribuir treino | Usa atributo, slots, teto e XP atuais na transação | Evita gastar com base no painel desatualizado |
| Redistribuir | Refaz dados iniciais e reaplica faces; preserva XP/descontos restantes | Não repõe os descontos consumidos |
| Reset administrativo | Apaga ficha e registro do sorteio de Promessa | Cadastro novo e nova oportunidade de sorteio |
| Encerrar personagem | Arquiva snapshot e marca sorteio da conta como usado | Personagem seguinte não recebe nova oportunidade nessa conta |

`drible` é um atributo treinável; `fintas` são estrelas usadas para liberar tipos de drible. O motor consulta ambos em papéis diferentes. A UI deve deixar claro que aumentar o dado de drible não aumenta estrelas.

Reset e encerramento não são equivalentes. Os testes atuais afirmam a diferença, portanto não a classifico como bug. Entretanto, o nome genérico “resetar” esconde uma concessão de nova oportunidade de sorteio, além de apagar identidade e carreira ativa. A confirmação atual menciona cadastro do zero, mas não explicita o novo sorteio de Promessa. Recomendo explicitar a consequência, registrar motivo e formalizar a política de repetição pela staff. Não é um reroll público livre: a ação exige administração e confirmação.

Existe documentação e nomenclatura de teste de nacionalidade ainda associada ao modelo anterior de reset que preservava a ficha. O guard que preserva nacionalidade de uma ficha incompleta existente continua correto, mas esse teste não prova a permanência após o reset atual que apaga a linha. Atualizar descrição, comentário e contrato de produto em conjunto.

Em termos nominais de progressão, três faces equivalem a três melhorias de 5 XP, e os três descontos economizam mais 3 XP: aproximadamente 18 XP de vantagem inicial, sem considerar slots, tetos, posição ou valor tático. Isso não prova desequilíbrio. Exemplo restrito a um teste de mínimo 7 sem bônus: passar de d12 a d15 altera sucesso de 6/12 para 9/15, ou 50% para 60%. Medir distribuição de criação, permanência e desempenho antes de rebalancear.

**9. Escala: as primeiras medições devem orientar o investimento**

`competitions/career.ts:168` carrega partidas concluídas das edições do servidor e filtra o jogador em memória. Em seguida lê participantes e jogos de edições encerradas para títulos. Esse custo cresce com o histórico total, mesmo para alguém com poucos jogos. Um índice/projeção de participação por ficha permitirá selecionar as partidas relevantes; cache sozinho não elimina a primeira consulta cara.

Os workers de cargos, RP, competições, gols e overview compartilham processo e banco, com ciclos de polling e diferentes limites. Há claims e guardas importantes; isso não prova prontidão para múltiplas réplicas em todos os caminhos. Avaliar justiça de paginação, tempo por lote, backlog e recuperação de leases antes de multiplicar instâncias.

`clubService.ts:26` converte qualquer exceção em `cause` textual. Isso mistura regra de negócio com erro de infraestrutura, pode expor mensagem técnica à UI e dificulta diagnóstico. Usar erros de domínio identificáveis; falhas inesperadas devem registrar contexto e retornar mensagem genérica.

Medir inicialmente: latência p95 de reconhecimento da interação e de cada caso de uso; conexões ocupadas e duração de transações; retries P2034/P2002; idade do job mais antigo; atraso de reação/publicação; RSS, heap e atraso do event loop; volume/tamanho dos JSONs. O [Discord exige resposta inicial em até três segundos](https://github.com/discord/discord-api-docs/blob/main/developers/interactions/receiving-and-responding.mdx). Reconhecer cedo nos fluxos lentos, respeitando que abrir modal exige uma resposta própria.

Não há dados suficientes para prometer capacidade de 1 GB, número de jogadores simultâneos ou necessidade de Redis adicional. Também não há evidência para recomendar microserviços, troca de linguagem ou atualização de framework como solução para o acoplamento observado.

**10. Decisão estratégica e execução**

| Alternativa | Avaliação agora | Condição para mudar a decisão |
| --- | --- | --- |
| Melhorar o bot atual | Recomendada com escopo delimitado | Confiabilidade e entrega se mantêm verificáveis |
| Dedicar 100% a aplicação nova | Sem evidência para recomendar | Produto/protótipo alternativo demonstra benefício e migração viável |
| Monólito modular + interface nova gradual | Melhor caminho para preservar opções | Novos casos de uso passam por fronteiras reutilizáveis |
| Separar workers ou serviços | Adiar até medir necessidade | Contenção ou isolamento operacional demonstrados |
| Manter cartas e concentrar evolução em RP | Opção de produto, não conclusão técnica | Uso e retenção mostram maior valor no RP |

Primeiro lote: formalizar diferenças entre redistribuição/reset/encerramento e seus efeitos no sorteio; corrigir blacklist de modais, casts de JSON e política fatal. Critério: regressões dos caminhos corrigidos aprovadas, confirmação administrativa explícita e documentação coerente.

Segundo lote: levar reset/arquivamento para um caso de uso transacional e reduzir acoplamento do cadastro com Discord, sem mudar regras. Critério: testes em Postgres isolado para concorrência, rollback, consumo único de sorteio e sincronização pendente após falha.

Terceiro lote: encurtar transações de cargos/nacionalidade com reservas e versões, quebrar ciclos de módulos e medir o processo sob uma carga representativa. Critério: invariantes preservadas sob duas execuções concorrentes, reconciliação após interrupção e limites operacionais documentados.

Depois desses lotes, entregar uma funcionalidade pequena usando as novas fronteiras. Se continuar sendo necessário alterar ficha, economia, UI e competições para uma regra local, a modularização ainda não atingiu seu objetivo. Usar essa observação para a próxima decisão, em vez de estabelecer uma reescrita por prazo arbitrário.

Se surgir uma aplicação web, começar por uma fatia vertical, como consulta de carreira. Autenticação e autorização precisam ser próprias do novo adaptador. Reutilizar regras e serviços; não criar dois caminhos independentes de escrita do mesmo saldo, ficha ou contrato. Migrar uma operação por vez, com definição de fonte de verdade e plano de retorno.

**Conferência final.** Os achados foram relidos contra os handlers, guards, transações e testes. Descartei a falha inicial de tipos como evidência de bug de código após regenerar Prisma; descartei formatação de conteúdo após normalizar LF em memória; distingui imports de tipos de ciclos de valores; tratei o novo sorteio no reset como comportamento intencional testado; limitei o achado de blacklist ao impacto reproduzido; não afirmei saturação, vulnerabilidade de dependências ou incompatibilidade de produção sem medição.

Na etapa de auditoria, somente este relatório foi acrescentado ao repositório. Não houve alteração de lógica, schema versionado, dados ou deploy nessa etapa.

**Primeiro lote autorizado e implementado — 09/11/2026.** O usuário escolheu evoluir o bot, apagar definitivamente a ficha no reset e conceder uma oportunidade de Promessa por personagem. Encerrar continua arquivando para consulta da staff, mas também permite um novo sorteio no próximo cadastro. Redistribuir preserva o personagem e os descontos restantes.

- `resetCharacter` em `rp/sheetService.ts` concentra reset/arquivamento, contratos, sucessão, conferência de participação e fila de cargos na mesma transação. O painel permanece responsável por permissão, confirmação e apresentação.
- O sorteio pendente é removido no reset e no arquivamento; o helper também renova marcas antigas de consumo quando não há ficha ativa. Reabrir cadastro preserva o resultado; personagem ativo não recebe outra oportunidade.
- O router verifica blacklist antes dos handlers persistentes, incluindo os modais de aparência. IDs locais de collectors continuam com sua guarda própria para evitar respostas duplicadas.
- Reset e W.O. usam leitores de JSON; fechar um clube preserva partidas já encerradas. Exceção fatal é observada por `uncaughtExceptionMonitor`, preservando o encerramento padrão do Node.
- Validação automatizada inclui casos de confirmação antiga, participação ativa, lobby de competição, sucessão acima do limite salarial, histórico encerrado, estado inválido, falha transacional e blacklist aplicada entre abertura e submissão.
- `npm run check` aprovou typecheck, lint e 650 testes em 65 suítes. Formatação dos arquivos TypeScript alterados aprovada.

Sem mudança de schema ou definição de slash command. Integração Postgres, operação real no Discord, reinício e deploy não foram executados. Transações longas de nacionalidade/cargos e demais itens estruturais permanecem para os próximos lotes.
