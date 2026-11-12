# Auditoria beta — cobertura

Base auditada: `e10f4b3e872ecd26d771646b362e8e46a24d11d0` (main de `Otaviochrist/DreemyCards`, merge do PR #2), conferida em 12/11/2026 no início e no fim da execução. Clone limpo isolado; o checkout pessoal (`cba341f`) não foi alterado pela execução dos testes.

## Como ler

Cada linha diz o que foi verificado e com que tipo de evidência. Os tipos não se equivalem:

| Tipo | Significado |
| --- | --- |
| **Integração** | Serviços reais do bot contra PostgreSQL 17 descartável, dois clientes Prisma independentes, corridas repetidas. Scripts em `scripts/audit-beta/`. |
| **Simulado** | Código real do bot com a API do Discord substituída por objetos falsos. Prova a lógica do bot, não o comportamento do Discord. |
| **Suíte existente** | Testes Jest do repositório (67 suítes, 682 testes, todos aprovados). Quase todos usam banco em memória; o próprio harness declara que não emula isolamento do PostgreSQL. |
| **Leitura** | Revisão de código sem execução. |
| **Não validado** | Fora do alcance desta etapa, com o motivo. |

## Ambiente

| Item | Valor |
| --- | --- |
| Node / npm | 24.21.0 / 11 (via nvm; o sistema tem Node 22) |
| Prisma | 6.12.0 |
| PostgreSQL | 17.11 em contêiner local, dados em tmpfs, `127.0.0.1:55432`, usuário e banco exclusivos da auditoria |
| Redis | 7 em contêiner local, `127.0.0.1:56379` |
| Host | 12 CPUs lógicas, 31 GB de RAM, Linux 6.18 (Fedora 44) |
| Isolamento | Sem `.env`; `DATABASE_URL`, `DATABASE_DIRECT_URL`, `COMPETITION_TEST_DATABASE_URL` e `REDIS_URL` definidos explicitamente para loopback; nenhum token Discord; `Client.login` substituído nos ensaios de boot |

## Checks do repositório (TASK-004)

| Check | Resultado | Duração |
| --- | --- | --- |
| `npm ci` | aprovado | 124 s |
| `npm run prisma:generate` | aprovado | 2 s |
| `npm run typecheck` | aprovado | 22 s |
| `npm run lint` | aprovado | 8 s |
| `npm test` | 67 suítes, 682 testes aprovados; aviso de worker do Jest que não encerrou sozinho | 42 s |
| `npm run format:check` | aprovado | 9 s |
| `npm run build` | aprovado | 13 s |
| `npm run prisma:push` (banco descartável) | aprovado | — |
| `npm run verify:economy` | aprovado | 6 s |
| `npm run verify:competition-workflow` | 17 verificações aprovadas, 380 jogos, 38 rodadas | 75 s |
| CI do GitHub no mesmo SHA | `check` concluído com sucesso em 11/11/2026 | — |

Nenhuma falha preexistente. Nada foi corrigido ou reformatado para obter aprovação.

## Inventário de pontos de entrada

- **27 comandos slash** carregados no boot simulado: `admin`, `campeonato-admin`, `historico`, `match`, `money`, `pack`, `shop`, `amistoso`, `bola-parada`, `cabeceio`, `campeonato`, `chute`, `clube`, `competicao`, `correr`, `defender`, `dominar`, `drible`, `ficha`, `goleiro`, `partida`, `passe`, `previa-contratacao`, `elenco`, `help`, `obter`, `position`, `registrar`, `time`.
- **Roteador único** `src/events/interactionCreate.ts`: prefixos `rp:`, `admin:`, `street:`, `competition:`, `competicao:`, `register:`, `ficha:look`, `money:look` e o prefixo de propostas de clube; demais componentes passam por collectors locais (`collectorController.ts`).
- **6 workers** iniciados no `ready`: cargos (15 s), folha (60 s), competições e fila de avisos (15 s), bots de amistoso (15 s), publicador de overview (15 s), publicador de gols (3 s).
- **32 modelos Prisma** em `prisma/schema.prisma`; sem migrations (`db push`).
- **Scripts operacionais**: `prisma-push.cjs`, `initialize-economy.ts`, `prepare-competitions.cjs`, `prepare-competition-wizard.cjs`, `verify-economy.ts`, `verify-competition-workflow.ts`, `clean-dist.cjs`, `require-node24.cjs`, seeds e prévias.
- **CI**: `.github/workflows/ci.yml` (install, generate, typecheck, lint, format, test).

## Matriz área × cenário × evidência

### Dinheiro, contratos e mercado

| Cenário | Tipo | Evidência | Resultado |
| --- | --- | --- | --- |
| Inicialização de carteiras repetida e concorrente | Integração | T1.1 | Uma carteira e um crédito inicial por pessoa |
| 30 débitos simultâneos | Integração | T1.2 | Saldo nunca negativo; ledger confere. 7 de 10 débitos possíveis concluíram; os demais receberam erro de conflito (achado A-08) |
| Clique duplo em compra e venda de carta | Integração | T1.3 | Um débito, um crédito |
| Pack com cooldown aberto duas vezes | Integração | T1.4 | Uma entrega, uma cobrança, repetidas pagas uma vez |
| Saldo insuficiente | Integração | T1.5 | Nenhuma alteração |
| Dois clubes disputam o mesmo jogador | Integração | T2.1 | Um vínculo, um contrato |
| Última vaga do elenco, mesma camisa, teto salarial | Integração | T2.2, T2.3 | Um vencedor; teto respeitado |
| Contraproposta × aceite; revisão antiga | Integração | T2.4 | Só a revisão vigente conclui |
| Aceite × troca de gestão; expiração; aceite × recusa | Integração | T2.5 | Sem estado parcial |
| Transferência com aceites simultâneos e repetidos | Integração | T2.6 | Taxa debitada uma vez; 80% ao vendedor, 20% à reserva |
| Datas de contrato (29/2, fim de mês, virada de ano) | Integração (função pura) | T3.1 | 5 casos conferem |
| Multa paga pelo jogador × compra pela multa | Integração | T3.2 | Uma única conclusão; valores conferem |
| Multa com saldo insuficiente, cláusula alterada, saída sem pagar | Integração | T3.3 | Recusas sem efeito |
| Empréstimo: valores inválidos, prazo além do contrato | Integração | T4.1, T4.2 | Recusados; parcelas somam o salário |
| Empréstimo: três aprovações, vaga de retorno reservada | Integração | T4.3 | Conforme |
| Folha atrasada 6 semanas, 4 workers, retorno coincidindo com pagamento | Integração | T5.1 | Um salário por semana, um retorno |
| Empréstimo inconsistente no lote | Integração (dado corrompido de propósito) | T5.2 | **Folha de todos bloqueada** (achado A-06) |
| Fechamento concorrente de temporada; sem salário entre temporadas | Integração | T5.3 | Um fechamento |
| Ajuste administrativo de carteira: permissão, valores inválidos, auditoria | Simulado + banco real | A3.1–A3.5 | Conforme |
| Prêmios e encerramento de competição pagos uma vez | Integração (script do repositório) | `verify:competition-workflow` 11–14 | Conforme |
| Reconciliação saldo × ledger após cada bloco | Integração | `reconcile()` em `lib.ts` | Limpa em todos os blocos |

### Ficha, progressão e identidade

| Cenário | Tipo | Evidência | Resultado |
| --- | --- | --- | --- |
| Reset × aceite × respec × treino simultâneos | Integração | T6.1 | Sem resíduo; em 4 de 12 rodadas o reset falhou por deadlock não repetido (achado A-07) |
| Reset do dono: sucessão, contrato acima de 40%, clube vago | Integração | T6.2 | Conforme |
| Treino diário e ponto de treino em clique duplo | Integração | T6.3 | Um treino, um ponto |
| Confirmação antiga, partida ativa, lobby de competição, estado corrompido | Suíte existente | `character-lifecycle.test.ts` | Aprovado (banco em memória) |
| Promessa: sorteio por personagem, faces, limite d17 e slots | Suíte existente + Leitura | `promise-lifecycle.test.ts`, `promise.ts` | Aprovado. A regra vigente (sorteio por personagem, liberado no reset) segue o commit `cba341f`, posterior ao texto antigo do AGENTS |
| Fintas nas 12 faces | Suíte existente | `rp-reforma.test.ts` | Aprovado |
| Arquivo de ficha acessível só à staff | Leitura | único leitor é `adminFlow.ts:191`, atrás de `isAdminInteraction` | Conforme |
| Última vaga de nacionalidade disputada | Simulado + banco real | N2.1 | Uma vaga, um titular |
| Falha 403 e falha ambígua na entrega do cargo de país | Simulado + banco real | N3.1, N3.2 | Ficha preservada; pendência sem rotina de recuperação (achado A-10) |
| Surto de 10 criações simultâneas | Simulado + banco real | N1.1 | **1 de 10 conclui**; as demais recebem "tente novamente" (achado A-09) |
| Cargos: 403, atualização mais nova durante retry, sucesso | Simulado + banco real | D2.1–D2.3 | Pendência preservada e removida só na versão certa |

### Autorização e dados

| Cenário | Tipo | Evidência | Resultado |
| --- | --- | --- | --- |
| Estranho aceita, recusa ou contrapropõe proposta pública | Simulado + banco real | A1.1, A1.2, A1.6 | Recusado sem efeito |
| Guild diferente, revisão trocada, ID trocado | Simulado + banco real | A1.3–A1.5 | Recusado sem efeito |
| Blacklist aplicada depois de abrir a proposta | Simulado + banco real | A2.1, A2.2 | Bloqueia; controle positivo conclui |
| Blacklist de jogador que só tem ficha de RP | Simulado + banco real | A2.3 | **Não é possível bloquear** (achado A-01) |
| Painel admin por não administrador e por admin de outro servidor | Simulado + banco real | A3.1, A3.2 | Recusado |
| Confirmação destrutiva por outro admin e com permissão revogada | Simulado + banco real | A3.6 | Recusado |
| Guardas de autor, guild e blacklist nos demais handlers (overview, narração, seleção de ator, rolagem, painel de competição, assistente, amistoso, visual) | Leitura | Tabela de guardas no relatório | Presentes em todos os handlers lidos; não exercitados um a um |
| Download de imagem remota: IP privado, redirect, DNS, tamanho, dimensões | Suíte existente + Leitura | `remote-image.test.ts`, `remote-image-stream.test.ts`, `src/ui/remoteImage.ts` | Aprovado; validação de endereço ocorre na conexão, inclusive em redirects |
| JSON legado e corrompido | Suíte existente | `json-readers.test.ts` | Aprovado. `configOf`, `sheets.stats`, `vantages`, `jogadores` e `functionalities` continuam fora dos leitores tipados (já registrado no AGENTS) |
| Rate limit com Redis, sem Redis, após reinício e com Redis fora do ar | Integração (Redis real) | `ratelimit.ts` | Atômico com Redis e em memória; **Redis fora do ar atrasa 6–20 s** (achado A-04); sem Redis o limite zera a cada reinício (já documentado) |
| Segredos em arquivos versionados | Varredura por padrões | — | Nenhum segredo. `bot.log` versionado com caminhos locais (achado A-12) |
| Dependências | `npm audit` em 12/11/2026 | `logs/npm-audit.json` | 28 alertas, 27 só em ferramentas de desenvolvimento; 1 alto em runtime (`undici` via discord.js), sem caminho alcançável por jogador (achado A-13) |

### Partidas e competições

| Cenário | Tipo | Evidência | Resultado |
| --- | --- | --- | --- |
| Liquidação de jogo oficial 4× concorrente, repetida e corrigida | Integração | S1.1 | XP e recuperação uma única vez |
| Partida completa bot × bot pelo motor real | Integração (motor puro) | usada no harness de carga e de renderização | Termina em ~60 lances, estado de ~9 KB |
| Amistoso completo, W.O., reinício, defesa aguardando humano, pênaltis, falha de entrega | Suíte existente | `rp-lifecycle.test.ts` (10 ciclos), `rp-settlement-atomic.test.ts`, `rp-street-flow.test.ts`, `bot-delivery.test.ts`, `rp-participation.test.ts` | Aprovado (banco em memória) |
| Criação, publicação, 38 rodadas, classificação, encerramento, prêmio, correção | Integração (script do repositório) | `verify:competition-workflow` 1–17 | Aprovado |
| Copa e grupos → copa | Suíte existente | `competition-workflow.test.ts`, `competition-penalty-roll.test.ts` | Aprovado; **não repetido com PostgreSQL real nesta auditoria** |
| Participação exclusiva sob concorrência real | Integração | P1.1 (`scripts/audit-beta/participation.ts`) | Aprovado: uma única partida por pessoa |
| Lesão durante a partida, janelas e limites de transferência aprovados em 30/10 | Leitura | Não implementados (divergência A-16) | — |

### Entrega e recuperação

| Cenário | Tipo | Evidência | Resultado |
| --- | --- | --- | --- |
| Aviso pendente entregue | Simulado + banco real | D1.1 | Conforme |
| Falha entre envio e confirmação | Simulado + banco real | D1.2 | Reenvia com o mesmo nonce; duplicidade depende da janela do Discord (achado A-18) |
| 12 avisos para canal apagado ou sem permissão | Simulado + banco real | D1.3 | **Fila trava para todos os avisos seguintes** (achado A-02) |
| Partida de competição com estado corrompido no mesmo ciclo | Simulado + banco real | D1.4 | Não impede a fila |
| Reinício real de processo no meio de uma partida | — | — | **Não validado**: os ciclos de reinício estão cobertos só pela suíte existente, com banco em memória |
| Gols e overview: reentrega | Suíte existente | `goal-queue-fairness.test.ts`, `overview-publisher.test.ts` | Aprovado; não repetido com banco real |

### Operação

| Cenário | Tipo | Evidência | Resultado |
| --- | --- | --- | --- |
| Boot sem token | Execução | — | Falha imediata com mensagem clara |
| Boot com schema vazio | Execução, login bloqueado | — | Falha em `initializeWallets` (P2021), sai com código 1 antes do login |
| Boot com schema atual | Execução, login bloqueado | — | 27 comandos carregados em 1,8 s; **RSS de 225 MB antes do login** (achado A-03) |
| Boot com schema parcialmente antigo (coluna ou tabela nova ausente) | — | — | **Não validado**: só falharia depois do login, que não foi executado |
| Encerramento do processo | Leitura | `src/index.ts` | Sem tratamento de SIGTERM/SIGINT (achado A-14) |
| Backup, restauração e rollback | — | — | **Não validado**: não há procedimento documentado no repositório para ensaiar |
| Registro de comandos (`npm run deploy`) | — | — | Não executado por restrição do plano |

### Capacidade

Ver `capacidade.md`. Curva de 1 a 64 usuários simulados em dois perfis, três repetições por patamar, quatro ensaios de 15 minutos (22 e 32 usuários, com e sem o pôster) e ensaios separados de renderização e de Redis.

## O que esta auditoria não validou

1. Qualquer comportamento real do Discord: permissões e hierarquia de cargos, Server Members Intent, latência, limites de taxa, aparência no aplicativo e no celular.
2. A hospedagem real: memória, CPU, pool e latência do banco de produção, presença ou não de Redis.
3. Reinício real de processo durante partidas, gols e overview com PostgreSQL (coberto apenas por testes com banco em memória).
4. Copa e grupos → copa e fila de gols com PostgreSQL real.
5. Renderização visual das telas: os limites de payload das telas de competição foram verificados pelo script do repositório; as demais telas não foram conferidas visualmente.
6. Boot com schema parcialmente desatualizado, backup e restauração.
7. Os handlers de componentes foram lidos e conferidos quanto às guardas, mas só propostas de clube e o painel admin foram exercitados com interações simuladas.

Por causa dos itens 3, 4 e 7, a auditoria não pode ser declarada concluída integralmente.
