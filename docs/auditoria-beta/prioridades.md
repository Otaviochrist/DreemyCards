# Auditoria beta — prioridades

Base: `e10f4b3`. Os identificadores A-xx remetem a `relatorio.md`. Esforço: **S** até meio dia, **M** de um a três dias, **L** mais de três dias, sempre incluindo teste. Nada aqui foi implementado.

## Estado dos sistemas

| Sistema | Estado | Observação |
| --- | --- | --- |
| Cartas: packs, obter, loja, elenco, escalação, match | Real | Dinheiro e coleção íntegros sob concorrência |
| Carteira e ledger | Real | Reconciliação limpa em todos os ensaios |
| Clubes: assumir, contratar, renovar, liberar, transferir gestão | Real | — |
| Mercado: transferência, multa rescisória, empréstimo, contraproposta | Real | Completado no PR #2; íntegro sob concorrência |
| Folha semanal e temporada financeira | Real | Frágil a um registro inconsistente (A-06) |
| Regras de transferência aprovadas em 30/10 (duas janelas, 10 jogos, 3 trocas, 125%) | Apenas proposto | Não há código; a janela continua manual |
| Ficha, treino, redistribuição, arquivo, Promessa | Real | — |
| Nacionalidade | Real | Entrega de cargo pendente não tem recuperação (A-10) |
| Cargos de registro, posição, habilidade, fintas e clube | Real | Com fila e nova tentativa |
| Cargo de gênero | Apenas proposto | O campo é guardado, nenhum cargo é concedido |
| Amistoso de rua, PvE agendado, motor de lances, narrador | Real | — |
| Lesão durante a partida (saída imediata, d20) | Apenas proposto | O sorteio continua pós-jogo, 8% |
| Competições: liga | Real | Verificada de ponta a ponta com PostgreSQL |
| Competições: copa e grupos → copa | Real | Verificadas só pela suíte com banco em memória |
| Carreira e rankings | Real | — |
| Overview de partida | Real | — |
| `/previa-contratacao` | Prévia | Fictícia por desenho; o fluxo real é `/clube` |
| Técnico, influencer, redes sociais | Apenas proposto | Nenhuma evidência no código, nos planos ou nos documentos |

## Matriz de priorização

Risco para o beta: o que acontece se abrir sem corrigir. Segunda revisão: resultado do revisor independente; "uma revisão" indica que só o primeiro auditor verificou.

| Achado | Severidade | Segunda revisão | Risco para o beta | Esforço | Abordagem | Grupo |
| --- | --- | --- | --- | --- | --- | --- |
| A-01 Blacklist não alcança jogador só de RP | Bloqueador | Confirmado | Staff sem como remover jogador abusivo | S | Correção pontual | Bloqueante |
| A-02 Fila de avisos trava com 12 itens mortos | Bloqueador | Confirmado | Um canal apagado para os avisos de todos os servidores | M | Correção pontual com coluna nova | Bloqueante |
| A-03 Manifesto com 128 MB | Bloqueador | Parcial | Processo morto na primeira imagem pesada, se for a memória real | S | Configuração | Bloqueante |
| A-05 Pôster bloqueia o processo por 2 s | Alta | Confirmado | Lentidão geral quando alguém abre o calendário; pouca margem até os 3 s do Discord | M | Cache pontual; worker só se a medição pedir | Bloqueante (decisão do dono) |
| A-04 Redis fora do ar segura `/time` e `/match` | Alta | Confirmado | Nenhum sem `REDIS_URL`; falha geral dos dois comandos com Redis configurado e indisponível | S | Correção pontual | Estabilização (bloqueante se houver Redis em produção) |
| A-06 Empréstimo inconsistente para a folha | Média | Parcial | Nenhum fluxo normal cria o estado; se ocorrer, ninguém recebe até reparo manual | S | Correção pontual | Estabilização |
| A-09 Surto de criação de fichas | Média | Uma revisão | No dia da abertura, 9 de 10 confirmações simultâneas pedem nova tentativa | M | Refatoração localizada | Estabilização |
| A-10 Cargo de nacionalidade pendente sem recuperação | Média | Uma revisão | Chamados manuais; vaga de seleção presa | M | Reaproveitar a fila de cargos | Estabilização |
| A-19 Mensagem técnica ao usuário | Baixa | Uma revisão | Texto em inglês em erro raro | S | Correção pontual, depois padrão único | Estabilização |
| A-07 Deadlock não repetido | Baixa | Parcial | Erro ocasional, usuário repete; sem dano | S | Correção pontual | Débito aceitável |
| A-08 Conflito de escrita sob disputa | Baixa | Uma revisão | Idem | S | Junto com A-07 | Débito aceitável |
| A-15 Transação aberta durante chamada ao Discord | Média | Uma revisão | Só aparece com Discord lento e muitos cargos ao mesmo tempo | M | Refatoração gradual | Débito aceitável |
| A-18 Aviso público repetido após falha | Média | Uma revisão | Mensagem duplicada rara | — | Aceitar | Débito aceitável |
| A-14 Sem encerramento limpo | Baixa | Uma revisão | Interação pendurada em reinício | S | Correção pontual | Débito aceitável |
| A-13 Alertas do `npm audit` | Baixa | Uma revisão | Não alcançável por entrada de jogador | S | Atualizar discord.js em janela própria | Débito aceitável |
| A-12 Higiene do repositório | Baixa | Uma revisão | Nenhum | S | Limpeza | Débito aceitável |

A-11 (privacidade dos contratos), A-16 (regras de 30/10) e A-17 (renda de quem não tem clube) são decisões de produto e estão na seção 4.

## 1. Bloqueantes para o beta

| # | Item | Achado | Valor para o jogador | Risco de mexer | Esforço | Depende de | Teste de aceite |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Blacklist por Discord ID, independente de ter time de cartas | A-01 | A staff consegue tirar do bot quem só joga RP | Baixo: uma tabela ou `upsert` | S | — | `scripts/audit-beta/authz.ts` A2.3 passa; usuário só com ficha bloqueado em slash, botão e modal |
| 2 | Fila de avisos: contador de tentativas, espera crescente e descarte de item morto | A-02 | Resultados, tabela e propostas continuam chegando mesmo se um canal for apagado | Médio: mexe no worker de competições e exige coluna nova (`prisma:push`) | M | Decidir o que fazer com aviso descartado (log, aviso à staff) | `scripts/audit-beta/delivery.ts` D1.3 passa: aviso válido entregue no primeiro ciclo |
| 3 | Confirmar a memória da hospedagem e corrigir `squarecloud.app` | A-03 | O bot fica no ar | Nenhum no código | S | Acesso ao painel da hospedagem | Manifesto e instância com pelo menos 512 MB; alvo discutido de 1 GB |

O item 4 (pôster da rodada, A-05) também bloqueia a abertura, por decisão do dono do projeto em 12/11/2026: é o gargalo de capacidade, e o limite de 22 usuários depende dele e de um novo ensaio de 15 minutos. Ele continua descrito na seção 2, onde está o teste de aceite.

Se houver `REDIS_URL` em produção, o item 5 sobe para esta lista.

## 2. Estabilização pós-lançamento

Em ordem de execução.

| # | Item | Achado | Valor para o jogador | Risco de mexer | Esforço | Depende de | Teste de aceite |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4 | Pôster da rodada: cache por rodada e placares, escudos brancos pré-calculados | A-05 | Quem está jogando não perde o lance porque outra pessoa abriu o calendário | Baixo: a imagem é função pura dos dados | M | — | `scripts/audit-beta/render.ts`: segunda abertura da mesma rodada bloqueia menos de 50 ms; primeira abaixo de 500 ms |
| 5 | Rate limit: limite de tempo curto no Redis e queda imediata para memória | A-04 | `/time` e `/match` não falham quando o Redis cai | Baixo | S | Saber se há Redis em produção | `scripts/audit-beta/ratelimit.ts` com porta fechada: todas as chamadas abaixo de 500 ms |
| 6 | Folha: isolar a falha de um empréstimo e avisar a staff | A-06 | Um registro ruim não segura o salário de todos | Baixo | S | — | `economy.ts` T5.2 passa: os demais recebem na semana devida |
| 7 | Criação de ficha: esperar a vez em vez de recusar; guardar a contagem de vagas por alguns segundos | A-09 | No dia da abertura a pessoa não precisa clicar várias vezes | Médio: a contagem em cache precisa continuar respeitando o limite de 25 | M | — | `nationality.ts` N1.1: 10 de 10 concluem; N2.1 continua passando |
| 8 | Nacionalidade: nova tentativa automática do cargo pendente e aviso à staff | A-10 | Quem criou a ficha recebe o cargo sem abrir chamado | Baixo: reaproveita a fila de cargos | M | — | N3.1 e N3.2: o cargo chega no ciclo seguinte quando a API volta |
| 9 | Mensagem genérica para erro que não é de regra | A-19 | Não aparece texto técnico em inglês | Baixo | S | — | Erro do Prisma simulado em `acceptPendingOffer` responde com a mensagem padrão |
| 10 | Overview fora da thread principal ou com fila curta | A-05 | Menos travadas de 0,2–0,4 s por imagem | Médio: worker thread com Canvas | M | Item 4 | Bloqueio máximo abaixo de 100 ms no ensaio de renderização |
| 11 | Repetir com PostgreSQL real o que hoje só roda com banco em memória (copa, grupos, fila de gols, reinício no meio da partida) | Lacunas | Confiança, não funcionalidade | Nenhum | M | — | Script no molde de `verify-competition-workflow.ts` |

O item 4 deve ser o primeiro depois dos bloqueantes: é o que mais consome a margem de resposta (p99 de confirmação de 1,7–2,3 s a partir de 8 usuários, contra menos de 0,65 s sem o pôster) e é o que derruba o processo em instância pequena. Se a hospedagem confirmada tiver menos de 512 MB, ele passa a bloqueante.

## 3. Débito técnico aceitável

Pode abrir o beta com estes itens; nenhum causa perda de dinheiro ou de progresso.

| # | Item | Achado | Por que é aceitável | Esforço | Teste de aceite quando for feito |
| --- | --- | --- | --- | --- | --- |
| 12 | Repetir a transação em deadlock e em conflito, com espera aleatória | A-07, A-08 | O usuário vê erro e repete; a integridade se mantém. Corrida natural: 4 em 12 com treino junto, 0 em 120 sem | S | T1.2 conclui os 10 débitos possíveis; T6.1 sem reset falho em 20 rodadas |
| 13 | Encerramento limpo do processo (SIGTERM) | A-14 | O banco desfaz transações cortadas | S | Processo encerra em menos de 5 s e fecha o pool |
| 14 | Limpeza do repositório e do `.env.example` | A-12 | Nenhum segredo versionado | S | `bot.log`, arquivos vazios e zip fora do versionamento; `REDIS_URL` documentado |
| 15 | Aviso público repetido após falha entre envio e confirmação | A-18 | Raro e sem efeito em dados | — | Só registrar |
| 16 | Atualizar discord.js para sair do `undici` com alerta | A-13 | Não alcançável por entrada de jogador | S | `npm audit --omit=dev` sem alerta alto; suíte verde |

## 4. Completar fluxo útil

| # | Item | Valor para o jogador | Risco | Esforço | Depende de | Teste de aceite |
| --- | --- | --- | --- | --- | --- | --- |
| 17 | Confirmar a regra de privacidade dos contratos (A-11) | Evita surpresa com salário público | Nenhum se for só decisão | S | Decisão do dono | AGENTS e `contractNoticePayload` dizem a mesma coisa |
| 18 | Regras de transferência aprovadas em 30/10 (A-16) | Mercado com janelas e limites automáticos | Alto: mexe em contrato, folha e temporada | L | Rodadas da competição como relógio da janela; item 11 | Casos do plano `feature-economia-clubes-v1.md`, seção pendente |
| 19 | Lesão durante a partida (A-16) | Lesão passa a ter efeito tático | Alto: mexe no motor e na liquidação | L | Definir gatilho e frequência dos 8% | Regressões de `rp-engine` e `rp-settlement-atomic` |
| 20 | Renda para quem não tem clube (A-17) | Só 140 vagas de clube pagam salário; os demais recebem R$ 10.000 uma vez e depois dependem de revenda a 1% | Médio: é emissão nova de moeda | M | Decisão de balanceamento | Simulação de emissão semanal antes e depois |
| 21 | Tela para a staff ver pendências (cargos, avisos descartados, nacionalidade) | Menos suporte manual | Baixo | M | Itens 2 e 8 | — |

## 5. Expansão posterior

| # | Item | Observação |
| --- | --- | --- |
| 22 | Técnico, influencer, redes sociais | Sem definição no repositório; exigem especificação antes de qualquer estimativa |
| 23 | Cargo de gênero | O dado já existe em `stats.playerGender` |
| 24 | Bilheteria e receitas de jogo | Citadas como futuras no plano da economia |

## Plano de ação

1. **Antes de abrir:** itens 1, 2 e 4 em um PR cada, com o reprodutor da auditoria virando teste. Item 3 no painel da hospedagem. Com `prisma:push` do item 2 aplicado, repetir `authz.ts`, `delivery.ts` e o ensaio de 15 minutos com o pôster, e reabrir o parecer.
2. **Primeira semana:** itens 5 e 6. São pequenos, independentes e cada um tem teste de aceite pronto.
3. **Até a quarta semana:** itens 7 a 9, depois 10 e 11 conforme a medição em produção.
4. **Sem prazo:** débito aceitável, de preferência junto com a próxima mudança no mesmo arquivo.

Nenhum bloqueante pede refatoração: são correções pontuais, um cache e uma configuração.

## Arquitetura: o que vale refatorar

A base tem 25 mil linhas e a refatoração em camadas de 05/11 já separou ficha, clube e competição. Nenhum achado desta auditoria pede reescrita.

| Proposta | Ligada a | Alternativa localizada | Recomendação |
| --- | --- | --- | --- |
| Tirar chamadas ao Discord de dentro de transações (`syncPlayerRoles`, `createNationalSheet`) | A-09, A-15 | Manter a transação e só trocar o lock por espera | Extração gradual: primeiro nacionalidade (item 7), depois cargos |
| Renderização em worker | A-05 | Cache (item 4) | Cache primeiro; worker só se a medição depois do cache ainda violar o limite |
| Um único padrão de erro de regra × erro técnico | A-19 | Tratar só em `clubService.attempt` | Classe `RuleError` usada pelos serviços; os 23 pontos que repassam `error.message` passam a distinguir |
| Leitores tipados para `configOf`, `sheets.stats`, `vantages`, `jogadores`, `functionalities` | Pendência do AGENTS | — | Fazer junto com a próxima mudança em cada campo, não em bloco |
| Restrições únicas no banco para vínculo e contrato ativos | Nenhum defeito encontrado | — | Não agora: a integridade depende de toda escrita usar `Serializable`, e todas as que foram lidas usam. Reavaliar se surgir escrita fora de `financialTransaction` |

## Simulação da economia com as regras atuais

Cálculo sobre `src/config/economy.ts`, `clubEconomy.ts` e `rp.ts`; não é medição.

| Fluxo | Valor |
| --- | --- |
| Emissão inicial | R$ 10.000 por pessoa, uma vez |
| Emissão de salários, teto | R$ 685.000 por semana com os 20 clubes no teto (2×60 mil, 5×45 mil, 8×30 mil, 5×20 mil) |
| Verba inicial dos clubes | R$ 11,25 milhões no total; circula só entre clubes |
| Saída de moeda pessoal | Packs (R$ 3 mil a 15 mil), loja (R$ 400 a 200 mil por carta), redistribuição (R$ 10 mil dobrando) |
| Saída de moeda dos clubes | 20% das transferências, liquidados no fim da temporada |
| Revenda de carta | 1% do preço |

- Verba de clube nunca vira saldo pessoal; salário é emitido, não sai da verba. A única ponte é a multa rescisória paga pelo jogador ao clube.
- Um jogador no teto de R$ 60 mil compra quatro packs lendários por semana. Um jogador sem clube compra três packs bronze com o saldo inicial e depois só ganha com o pack diário e a revenda a 1%.
- Progressão: levar três atributos de d12 a d17 custa 75 XP (15 aumentos de 5 XP). Com treino diário (0,995 XP por dia em média) e um jogo oficial por semana, são cerca de 8 XP por semana, ou nove a dez semanas. Promessa reduz isso em três faces iniciais e três aumentos a 4 XP.
- Não foi encontrada emissão indevida: toda entrada de moeda tem origem no ledger (`starter`, `salary`, `card.sell`, `card.duplicates`, `admin.money`, `club.initial`, `club.grant`, prêmios).
