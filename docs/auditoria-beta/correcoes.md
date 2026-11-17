# Correções dos bloqueantes do beta — andamento

Registro de continuidade para quem assumir o trabalho (pessoa ou IA). Atualize este arquivo a cada commit da branch.

- **Branch:** `fix/beta-blockers`, criada a partir de `main` depois de trazer `e10f4b3`. Nada foi enviado ao remoto (`push`) nem implantado.
- **Origem:** achados de [relatorio.md](relatorio.md), ordem definida em [prioridades.md](prioridades.md).
- **Regras para o código:** seção "Regras de confiabilidade (SRE)" do `AGENTS.md`.
- **Ordem combinada com o dono:** A-03 → A-02 → A-01 → A-05, um commit por achado. Os quatro estão commitados. Depois deles a branch segue a ordem de `prioridades.md`, começando por A-04.
- **Verificação local em 12/11/2026 (Node 24):** typecheck, lint e 741 testes em 71 suítes aprovados.

## Situação

| Achado | Situação | Commit | O que foi feito |
| --- | --- | --- | --- |
| A-03 Memória | Feito no repositório | `ab76909` | `squarecloud.app` com `MEMORY=1024` |
| A-02 Fila de avisos | Feito e validado em PostgreSQL real (`delivery.ts` 8 de 8; D1.2 reescrito em `bc64b46`) | `39f2142` | Contador de tentativas, espera crescente e descarte em `src/competitions/outbox.ts` |
| A-01 Blacklist | Feito e validado em PostgreSQL real | `014bd51` | Tabela `dreemysecurity_blacklist` por Discord ID |
| A-05 Pôster da rodada | Feito, falta o novo ensaio de carga | `4f71fe6` | Cache, fila de renderização e codificação fora do event loop em `src/ui/roundPoster.ts` |
| A-04 Redis fora do ar | Feito; falta ensaio com Redis real | `fd89bf3` | Limites de tempo, disjuntor e queda imediata para memória em `src/security/rateLimit.redis.ts` |
| A-06 Empréstimo inconsistente | Feito e validado em PostgreSQL real (`economy.ts`: 24 verificações, 0 falha; T5.2 e T5.2b passam) | `2c0db4a` | Falha isolada por empréstimo em `src/economy/loans.ts`; pendência no relatório econômico do `/admin` |
| A-09 Surto de criação de fichas | Feito e validado em PostgreSQL real | `d5bea15` | Discord fora da transação, retrato das vagas por 10 s e fila por seleção em `src/rp/nationality.ts` |
| A-10 Cargo de nacionalidade pendente | Feito e validado em PostgreSQL real | `41da702` | Nova tentativa automática com espera crescente em `src/rp/nationality.ts` |
| A-19 Mensagem técnica ao usuário | Feito | `1ad9fd2` | `userErrorText` em `src/functions/userError.ts`, usado nos nove pontos que repassavam a mensagem crua |
| A-07, A-08 Deadlock e conflito de escrita | Feito (`1ddd6dd`); validação em PostgreSQL real abaixo | `1ddd6dd` | `financialTransaction` repete até 6 vezes P2034, P2002 e deadlock 40P01, com espera aleatória de até 400 ms |
| A-14 Encerramento limpo | Feito | `573eac1` | `src/shutdown.ts`: SIGTERM/SIGINT fecham Discord, Redis e banco, cada etapa com limite de 3 s e saída forçada em 5 s |
| A-12 Higiene do repositório | Feito | `4749d85` | Saída acidental do npm e o zip de atualização saíram do versionamento; `REDIS_URL` no `.env.example` |
| A-13 Alertas do `npm audit` | Feito | `a2b1dbd` | discord.js 14.28.1 e undici 6.29.1; `npm audit --omit=dev` sem alerta |

## O que ainda falta

1. **Novo ensaio de carga (próximo passo):** repetir o ensaio de 15 minutos com o pôster no perfil, a 22 e a 32 usuários. Sem isso, o limite de 22 usuários continua sendo estimativa (`capacidade.md`). Os scripts estão em `evidencias/scripts-audit-beta.tar.gz`.
2. ~~**D1.2 de `delivery.ts`**~~ reescrito: confere que o reenvio fica agendado, que não acontece antes do prazo e que depois dele repete o mesmo nonce. `delivery.ts`: 8 de 8 em PostgreSQL real.
3. **Ativação em produção**, na ordem: `npm run prisma:push` → `npm run build` → reiniciar. Não exige `npm run deploy`. Conferir no painel do host que a instância usa 1 GB.
4. **Conferência visual no Discord** do pôster da rodada, que passou de PNG para JPEG.
5. **Integração:** branch integrada à `main` em 12/11/2026 (fast-forward, sem conflito). O reprodutor da folha (`economy.ts`, commit `0bfbb35`) rodou em PostgreSQL real depois da integração: 24 verificações, 0 falha, com o A-06 confirmado (a folha paga os demais contratos e nenhum empréstimo fica pendente). O T6.1 mostra um deadlock (reset × aceite × respec) que a rodada tolera; é o tema dos achados A-07/A-08.
6. **Demais achados:** itens 10 e 11 de `prioridades.md` (overview fora da thread principal; copa e grupos em PostgreSQL real) e os de severidade baixa (A-07, A-08, A-12, A-13, A-14).
6. **Outras imagens ainda com `toBuffer` síncrono:** `src/ui/competitionTable.ts:170` e `src/ui/overviewRenderer.ts:290`. Não foram apontadas como gargalo pela auditoria e não foram alteradas; a troca por `canvas.encode` é direta se a medição pedir.

## Validação em PostgreSQL real — 12/11/2026

Banco Neon de teste, separado da produção, com o schema desta branch aplicado por `prisma:push`. Os reprodutores estão versionados em `scripts/audit-beta/`; cada um cria um schema `audit_*` próprio e o apaga ao terminar.

- `authz.ts`: 15 de 15. A2.3 (staff bloqueia quem só tem ficha de RP) e A2.1 (blacklist aplicada depois de abrir a proposta bloqueia o aceite) passam.
- `delivery.ts`: 7 de 8. D1.3 passa: avisos de canal apagado ou sem permissão são descartados e o aviso válido seguinte é entregue. D1.2 falha pelo motivo do item 2 acima.
- `nationality.ts`: 8 de 8 depois do A-09 e do A-10 (N3.3 a N3.5 cobrem a nova tentativa). N1.1: 10 de 10 fichas simultâneas concluídas; N2.1: a última vaga vai para uma pessoa só e a seleção fecha em 25.
- Como rodar contra um banco que não é loopback: `AUDIT_ALLOWED_HOST=<host exato>` libera só aquele host em `lib.ts`; `AUDIT_TICK_MS=6000` dá ao ciclo da fila a janela que um banco remoto precisa. Nunca aponte para produção. `lib.ts` também fixa o `search_path` no schema isolado, porque no Neon o SQL cru caía em `public`.

## A-04 em números

Medido em 12/11/2026 com `scripts/audit-beta/ratelimit-outage.ts`, que usa um servidor Redis falso em loopback.

| Situação | Antes | Depois |
| --- | --- | --- |
| Redis fora do ar, seis chamadas seguidas | 0,7 s, 6,3 s e depois 20 s cada | 0 ms cada |
| Redis aceita a conexão e não responde | sem limite de tempo | 0,5 s na primeira chamada, 0 ms nas seguintes |
| Redis volta | — | usado de novo sem reinício, em até 5 s |

O que mudou:

- **Limites de tempo:** 500 ms por comando e 1 s para conectar.
- **Sem fila offline e sem reenvio:** comando emitido com a conexão caída falha na hora; comando sem resposta não é repetido na reconexão, porque a memória já respondeu por ele.
- **Só usa o Redis com a conexão pronta.** Fora disso a checagem vai direto para o limite em memória.
- **Disjuntor de 5 s** depois de qualquer falha de comando ou erro da conexão.
- **Listener de erro:** acaba o `Unhandled error event` contínuo. O log registra uma linha na queda e uma na volta.
- A reconexão segue em segundo plano, com espera de até 5 s entre tentativas.

Limite conhecido: durante a queda cada processo conta por conta própria, e o que foi contado em memória não é copiado para o Redis na volta. Um usuário pode ganhar um uso extra de `/time` ou `/match` na transição. Não foi ensaiado com um Redis real.

## A-06: empréstimo inconsistente

- `processLoans` trata cada empréstimo vencido em separado. Registro que não fecha com o vínculo, o contrato ou o clube de origem (`LoanInconsistencyError`) fica pendente, e a folha e o fechamento de temporada seguem.
- **Erro de banco continua interrompendo o ciclo**, como antes. Motivo: a folha avança a semana; se ela rodasse com um retorno que falhou por erro passageiro, o jogador perderia o salário do clube de origem daquela semana. Com a interrupção, a folha atrasada é recuperada no minuto seguinte.
- **Aviso à staff:** uma linha de log e uma linha em `dreemycards_audit` (`action = "loan.blocked"`) por empréstimo e por processo. O relatório econômico do `/admin` mostra no topo os empréstimos vencidos há mais de 5 minutos, com jogador e identificador. Não existe canal de staff configurável; por isso o aviso não é uma mensagem no Discord.
- **Clube de origem sem dono** também deixa o empréstimo pendente em vez de parar a folha. O retorno acontece sozinho quando o clube voltar a ter gestão.
- **Reparo manual:** corrigido o vínculo, o ciclo seguinte encerra o empréstimo. Se o jogador não deve voltar, marque `returnedAt` no empréstimo e `endedAt` no contrato do clube de destino.
- Limite conhecido: enquanto o empréstimo estiver pendente, o jogador não recebe o salário do clube de origem, e essas semanas não são pagas depois do reparo.

## A-09: surto de criação de fichas

Antes, 1 de 10 confirmações simultâneas concluía: o lock era por servidor, sem espera, e a transação ficava aberta enquanto listava os membros no Discord.

- **Discord fora da transação.** As vagas são consultadas antes de abrir a transação. Nenhuma conexão do banco espera a API.
- **Retrato das vagas por 10 s** (`OCCUPANCY_TTL_MS`), compartilhado entre o menu de seleções e a confirmação. Dez confirmações juntas fazem uma listagem de membros em vez de dez. Falha na consulta não fica guardada.
- **O limite de 25 continua exato com o retrato velho.** Sob o lock, o banco soma ao retrato as entregas em andamento e os cargos entregues depois que ele foi tirado. Para isso a ficha passa a guardar `stats.nationalityRoleDeliveredAt` (milissegundos) quando o cargo é concedido. É campo de JSON; não muda o schema.
- **Fila por seleção dentro do processo.** Uma conclusão por vez para cada seleção, em ordem de chegada; seleções diferentes não esperam umas pelas outras. Quem espera não abre transação, então o surto não ocupa o pool. Espera máxima de 30 s e até 40 na fila; acima disso a resposta é "Muitas fichas estão sendo concluídas agora".
- **Lock entre processos** agora é por seleção e espera até 8 s (`lock_timeout`) em vez de recusar na hora.

Medido no Neon de teste a partir desta máquina: 10 fichas da mesma seleção em 20 s, cerca de 2 s por transação por causa da latência até o banco. Na hospedagem o tempo depende da distância até o Neon.

Limites conhecidos:

- Cargo de seleção dado ou tirado à mão pela staff leva até 10 s para entrar na conta.
- Depois que uma seleção lota, a mensagem pode ser "entregas de cargo em andamento" em vez de "lotada" enquanto a última entrega não termina.
- Com mais de um processo do bot, a fila em memória vale por processo; a ordem entre processos é a do lock do banco.

## A-10: cargo de nacionalidade pendente

Antes, um cargo de seleção que falhava na criação da ficha ficava pendente para sempre, e a falha ambígua segurava a última vaga da seleção até a staff agir.

- **Nova tentativa automática** (`startNationalityRoleRetry`, no ready e a cada minuto, até 10 pendências por ciclo). A primeira acontece um minuto depois da criação; a espera dobra a cada falha até uma hora. Depois de 12 tentativas (cerca de 7 horas) o bot para e a pendência fica com a staff.
- **Falha ambígua** (`uncertain`) ou criação interrompida (`issuing` há mais de 2 minutos): a vaga já está reservada, então o bot só entrega o cargo.
- **Falha definitiva** (`failed`): não há reserva. O bot confere a vaga e reserva de novo, com a mesma regra da criação, antes de entregar. Se a seleção lotou, a pendência continua e o limite de 25 não é furado.
- **Pessoa saiu do servidor:** libera a vaga reservada e para de tentar.
- **Aviso à staff:** ao desistir, uma linha de log e uma em `dreemycards_audit` (`action = "nationality.role.blocked"`). Não há tela própria; isso é o item 21 de `prioridades.md`.
- A mensagem ao jogador agora diz que o bot tenta de novo sozinho.
- Campos novos em `sheets.stats`, sem schema: `nationalityRoleIssuedAt`, `nationalityRoleAttempts`, `nationalityRoleRetryAt`.
- A fila de cargos `dreemyrp_role_sync` não foi reaproveitada: ela mantém a transação aberta durante a chamada ao Discord (A-15). A nova tentativa segue o desenho do A-09, sem transação aberta enquanto fala com o Discord.

Limites conhecidos:

- A busca das pendências filtra por campos do JSON, sem índice. Com milhares de fichas isso custa alguns milissegundos por minuto; rever se a tabela crescer muito.
- Ficha antiga com cargo pendente e sem identificador de entrega sai da fila na primeira passada e é registrada na auditoria.
- Para tentar de novo depois da desistência, zere `nationalityRoleAttempts` em `stats`.

## A-19: mensagem técnica ao usuário

- `userErrorText(error, contexto, textoPadrão?)` devolve a mensagem só quando o erro é de regra (um `Error` comum ou subclasse do projeto, em pt-BR). Erro do Prisma, do Discord, de rede, de limite de tempo ou defeito de programação vira o texto genérico e é registrado no log com o contexto.
- Aplicado em: `clubService` (todas as ações do `/clube`), `clubeCommand`, `clubOfferFlow`, `actorSelection`, `narrationUi`, `overviewUi`, `rollFlow` (mensagem pública), `adminFlow` e `competitionError`.
- Os dois pontos que já filtravam por `"code" in error` deixavam passar o erro do Prisma sem código (o deadlock 40P01) e o `TypeError`; agora usam a mesma regra.
- Regra para código novo: resposta ao jogador montada a partir de um `catch` passa por `userErrorText`; nunca `error.message` direto.

## A-07 e A-08: repetição da transação

- `isRetryableTransactionError` reconhece P2034 (serialização), P2002 (chave única disputada) e o deadlock 40P01, que o Prisma entrega como `PrismaClientUnknownRequestError` sem código, ou como P2010 com 40P01 em `meta`. Erro de regra e P2028 (sem conexão livre no pool) não são repetidos.
- Até 6 tentativas (antes 4), com espera aleatória de 1 ms até um teto que dobra a cada tentativa (25, 50, 100, 200, 400 ms). Quem colidiu não volta junto.
- `economyManager` usa o mesmo reconhecimento para devolver `conflict` só depois de esgotar as tentativas.
- Custo: nenhuma espera no caminho feliz; no pior caso, cerca de 0,8 s a mais antes do erro. Não há efeito Discord dentro da transação, então repetir é seguro.
- Testes: `tests/transaction-retry.test.ts`.

## A-14: encerramento limpo

- `installShutdown` (`src/shutdown.ts`) ouve SIGTERM e SIGINT uma vez, fecha o cliente Discord, a conexão Redis (`closeRateLimitRedis`) e o pool do Prisma, nessa ordem. Cada etapa tem limite de 3 s, uma etapa que falha não impede as seguintes e a saída é forçada em 5 s.
- Transação cortada é desfeita pelo próprio PostgreSQL. Avisos e jobs em `processing` são recuperados no ciclo seguinte pelo worker.
- Testes: `tests/shutdown.test.ts`.

## A-12 e A-13

- Saíram do versionamento (os arquivos continuam no disco): `dreemycards@5.0.0` e `tsx` (saída de `npm` sem aspas, vazios) e `updates/*.zip`, agora no `.gitignore`. O `bot.log` continuou versionado (este texto dizia que ele já era ignorado, o que estava errado) e só saiu em 2026-11-16, junto com `.github/context-mode`; os dois estão no `.gitignore`. Os logs de `docs/auditoria-beta/evidencias/` são evidência e ficam.
- `.env.example` documenta `REDIS_URL` e não cita mais `/reloadplayers`.
- `npm audit --omit=dev`: 0 alertas. O discord.js passou de 14.27.0 para 14.28.1 e o `undici` de 6.29.0 para 6.29.1, que o intervalo `^6.27.0` do discord.js aceita. Sem mudança de API usada pelo bot; suíte e build verdes.

## Item 11: copa e grupos em PostgreSQL real

`scripts/audit-beta/competitions.ts` (commit `185d6ab`) conduz pelo assistente da staff uma copa de 8 clubes (ida e volta) e uma edição grupos→copa, até o campeão. Resultado em Neon (schema isolado): **8 de 8**. Copa com 14 jogos concluídos e final em dois jogos; 12 jogos de grupo, 4 clubes no mata-mata, classificação coerente (3V+1E), encerramento em `closed`, nenhum jogo `live` nem aviso em `processing` ao final.

## A-07 e A-08: validação em PostgreSQL real

`economy.ts` no Neon remoto: T1.1 a T2.2 passaram (7 de 7). Em T1.2 (30 débitos simultâneos de R$ 1.000 sobre R$ 10.000) concluíram 9 dos 10 possíveis; os erros restantes foram conflito de escrita e "Unable to start a transaction in the given time" (pool de 5 conexões sobre latência remota). O saldo e a reconciliação ficaram corretos. A execução foi cortada pelo limite de 580 s antes de T6.1 (reset em 20 rodadas); esse caso não está validado aqui e fica registrado como pendente.

## Ensaio de carga de 15 minutos (13/11/2026)

Ambiente: Windows, sem limite de CPU (sem `taskset`) e Neon remoto, com tick de 6 s. **Não reproduz o método original nem a produção**; vale como indício, não como validação do limite de usuários.

| Usuários | Resultado | ack p50/p95/p99 | ack > 3 s | CPU | RSS | Erros |
| --- | --- | --- | --- | --- | --- | --- |
| 22 | estável, sem violação | 173 / 341 / 587 ms | 0 | 6,8% | 249 MB | 0 |
| 32 | **reprovado** | 217 / 1455 / 2044 ms | 1 | 9,2% | 234 MB | 14 |

Em 32 usuários houve erro inesperado acima de 1% e p99 de confirmação acima de 2 s em duas janelas. CPU e event loop (lag p99 29 ms) ficaram baixos; o gargalo provável é o pool de 5 conexões sobre latência remota, não o processo. Evidências em `evidencias/carga/soak22-u22-r1.json` e `soak32-u32-r1.json`. Conclusão: 22 usuários sustentados por 15 minutos; 32 não. Repetir em PostgreSQL local com 1 CPU antes de afirmar o limite. O item 15 (A-18) segue como dívida aceita, só registrada.

## Item 10: overview fora do event loop

O overview (`src/ui/matchMomentum.ts`) já tinha fila de uma renderização por vez e cache (16 entradas, 16 MB). Faltavam duas coisas, feitas agora:

- `overviewRenderer.ts` codifica com `canvas.encode("png")` em vez de `toBuffer`, que bloqueava o event loop.
- `handleOverview` chama `deferUpdate` antes de qualquer consulta (blacklist, partida, canal). Antes, duas consultas ao banco e uma ao Discord corriam antes da confirmação dos 3 s. Erros depois disso saem por `followUp` efêmero.

Sem `worker_threads`. Os 19 testes de overview continuam passando. Não medi o bloqueio em ms como fiz no pôster; o ganho esperado é o mesmo, mas isso é estimativa.

## T6.1 validado

Foi o caso cortado pelo limite de 580 s. O script `economy.ts` agora aceita `AUDIT_BLOCKS` (número do bloco, ex. `14`) e `AUDIT_ROUNDS`. Com `AUDIT_BLOCKS=14 AUDIT_ROUNDS=20` no Neon: **T6.1 passou em 20 rodadas**, sem resíduo, 10 arquivos de ficha e reconciliação limpa. Com isso o A-07/A-08 está validado em PostgreSQL real nos casos T1.1 a T2.2 e T6.1.

## Mudanças de schema desta branch

Todas exigem `npm run prisma:push` antes do build. São aditivas; nenhuma apaga dado.

- `dreemycompetitions_outbox`: colunas `attempts`, `nextAttemptAt`, `lastError`; índice `[status, nextAttemptAt]`.
- `dreemysecurity_blacklist`: tabela nova.

## Decisões tomadas

- **A-02, permissão perdida é definitiva.** Bot sem acesso ou permissão no canal descarta os avisos pendentes do canal, como a auditoria recomendou. As linhas ficam como `failed` com `lastError` e podem ser reenfileiradas à mão (`status = 'pending'`, `attempts = 0`, `nextAttemptAt = now()`).
- **A-01, tabela própria em vez de linha mínima em `dreemycards_users`.** Criar uma linha de usuário de cartas para quem só joga RP faria o bot tratá-lo como alguém com time registrado. A tabela nova é a única fonte de leitura; o campo `dreemycards_users.blacklist` continua sendo atualizado para quem tem time, e os bloqueios antigos são copiados na inicialização (`importLegacyBlacklist`).

## A-05 em números

Medido em 12/11/2026 com o processo preso a 1 CPU (i5-1235U a 1,3 GHz), pôster de 10 jogos. "Maior bloqueio" é o maior intervalo em que o event loop ficou sem responder.

| Situação | Antes | Depois |
| --- | --- | --- |
| Primeira renderização do processo | 2,1–2,2 s bloqueado | 0,9–1,0 s no total, maior bloqueio de 180–200 ms |
| Rodada ou placar novo, escudos já usados | 2,1–2,2 s bloqueado | cerca de 150 ms no total, maior bloqueio de 50 ms |
| Mesmo pôster pedido de novo em até 10 min | 2,1–2,2 s bloqueado | 0 ms |
| Tamanho do arquivo da rodada | 1,4 MB (PNG) | cerca de 330 KB (JPEG) |

O que mudou:

- **Codificação fora do event loop:** `canvas.encode` no lugar de `canvas.toBuffer`. A compressão PNG respondia por 1,6 s dos 2,1 s.
- **Pôster da rodada em JPEG** (qualidade 92, `rodada.jpg`): codifica em cerca de 70 ms. A pré-temporada continua em PNG.
- **Cache de pôster pronto:** por rodada, clubes, escudos e placares; TTL de 10 min, até 24 entradas. Um placar novo muda a chave, então o pôster nunca fica desatualizado. Pedidos iguais simultâneos compartilham uma renderização.
- **Fila de renderização:** uma imagem por vez, para limitar o pico de memória.
- **Escudos brancos e fundo com título guardados em memória** (até 96 escudos; o fundo ocupa cerca de 9 MB fixos).
- **Desenho em fatias**, cedendo o event loop entre os escudos e a cada dois pares de jogos.

Não foi usado `worker_threads`: com o maior bloqueio em 50 ms no caso comum, o custo de manter um segundo carregamento do Canvas (memória e build) não se paga. Se o novo ensaio de carga reprovar, esse é o próximo recurso.

## Limites conhecidos

- A primeira renderização depois de cada reinício ainda bloqueia por cerca de 200 ms (registro de fontes e leitura do fundo). Acontece uma vez por processo.

- A blacklist bloqueia interações. Não encerra contrato nem suspende salário de quem já está em um clube; a folha roda pelo agendador. Se isso for desejado, é uma regra nova a decidir com o dono.
- `isUserBlacklisted` consulta o banco a cada interação, sem cache, para o bloqueio valer na hora.
