# Auditoria beta — relatório

Base auditada: `main` em `e10f4b3e872ecd26d771646b362e8e46a24d11d0`, conferida de novo no remoto ao fechar este relatório (12/11/2026): não há intervalo não auditado.

## Parecer

**Bloqueado, com caminho de correção definido.**

A auditoria de `main` em `e10f4b3` não encontrou perda nem duplicação de dinheiro ou de progresso: a reconciliação fechou em todos os ensaios de concorrência e os 682 testes do repositório passam. O beta, porém, não pode abrir no estado atual, por quatro motivos:

1. **Memória (A-03).** O manifesto versionado declara 128 MB. Nesse limite, a primeira renderização do pôster da rodada encerra o processo. O mínimo medido é 512 MB; o recomendado é 1 GB.
2. **Blacklist (A-01).** A staff não consegue bloquear quem só joga RP.
3. **Fila de avisos (A-02).** Doze avisos sem destino, como os de um canal apagado, travam os avisos de todos os servidores.
4. **Pôster da rodada (A-05).** Cada abertura do calendário bloqueia o processo por 2 a 3 s. Com ele, nenhum patamar de usuários foi aprovado em 15 minutos.

A-01 e A-02 foram reproduzidos e confirmados por segunda revisão. O A-05 não é bloqueador pelo critério estrito do plano (não causa perda nem acesso indevido); o dono do projeto decidiu tratá-lo como bloqueante por ser o gargalo de capacidade.

Corrigidos os quatro pontos, a liberação prevista é de **22 usuários simultâneos**. Esse número é uma estimativa: vem de ensaios sem o pôster e só vale depois de corrigir o A-05 e repetir o ensaio de 15 minutos com o pôster no perfil. Tudo foi medido com Discord simulado e PostgreSQL local; latência do banco de produção, limites do Discord e dados reais continuam como pendências externas. A matriz de correção está em `prioridades.md` e a medição em `capacidade.md`.

| Severidade | Defeito reproduzido | Risco fundamentado | Divergência de regra | Lacuna | Melhoria | Total |
| --- | --- | --- | --- | --- | --- | --- |
| Bloqueador | 3 (A-01, A-02, A-05) | 1 (A-03) | — | — | — | 4 |
| Alta | 1 (A-04) | — | — | — | — | 1 |
| Média | 2 (A-09, A-10) | 3 (A-06, A-15, A-18) | 1 (A-11) | 1 (A-16) | — | 7 |
| Baixa | 3 (A-07, A-08, A-19) | 2 (A-13, A-14) | — | — | 2 (A-12, A-17) | 7 |
| Total | 9 | 6 | 1 | 1 | 2 | 19 |

- Não foi encontrada perda nem duplicação de dinheiro ou de progresso. A reconciliação independente (saldo = soma do ledger, verba do clube = soma do ledger, um vínculo ativo por pessoa, contrato ↔ vínculo, camisa única) fechou em todos os ensaios de concorrência.
- Os testes do repositório passam: instalação limpa, typecheck, lint, 682 testes em 67 suítes, `format:check`, build, `prisma:push`, `verify:economy` e `verify:competition-workflow`.
- Capacidade medida no ambiente de teste: curva de 2 minutos estável até 32 usuários simultâneos e reprovada em 64. Em 15 minutos, 22 e 32 usuários passam sem o pôster da rodada e são reprovados com ele (confirmação p99 de 2,4 s). Recomendação: 22 usuários depois de corrigido o A-05. Detalhes e ressalvas em `capacidade.md`.
- Tudo foi medido com Discord simulado e PostgreSQL local. A lista do que só pode ser confirmado em produção está no fim.

O beta passa a ser **elegível no ambiente testado, com pendências externas**, quando os quatro bloqueadores estiverem resolvidos e o novo ensaio de 15 minutos confirmar o limite.

Estado da segunda revisão independente: ver a seção "Segunda revisão".

## Como ler os achados

Classificação: defeito reproduzido, risco fundamentado (lido no código, sem reprodução por fluxo normal), lacuna, divergência de regra, melhoria. Os reprodutores estão em `scripts/audit-beta/` e as saídas em `evidencias/`. Correção mínima é sugestão; nada foi alterado no código do produto.

## Bloqueadores

### A-01 — A blacklist não alcança quem só joga RP

- **Classificação:** defeito reproduzido. **Critério:** acesso indevido.
- **Onde:** `src/controllers/adminFlow.ts:299-307`; `src/security/authorization.ts:7-9`.
- **Pré-condição:** usuário com ficha de RP e sem time de cartas (`/registrar` não é exigido para o RP).
- **Sequência:** staff abre `/admin` → Blacklist → informa o ID e confirma.
- **Esperado:** o usuário fica bloqueado em comandos, botões e modais.
- **Observado:** resposta "Este usuário não possui um time criado."; `isUserBlacklisted` continua `false`. A ação usa `dreemycards_users.updateMany`, e a consulta de bloqueio lê só essa tabela.
- **Impacto:** a staff não consegue remover do bot um jogador de RP abusivo. Ele continua criando ficha, assinando contrato, recebendo salário e jogando.
- **Evidência:** `authz.ts` A2.3 (`evidencias/audit-authz.log`).
- **Correção mínima:** `upsert` de uma linha mínima em `dreemycards_users` ou tabela própria de bloqueio por Discord ID. Esforço S.

### A-02 — Um lote de avisos que falha trava todos os avisos seguintes

- **Classificação:** defeito reproduzido. **Critério:** interrupção de fluxo essencial.
- **Onde:** `src/competitions/runtime.ts:55-59` (12 pendentes mais antigos por ciclo) e `:165-169` (falha volta para `pending`, sem contador nem descarte).
- **Pré-condição:** 12 ou mais avisos pendentes cujo envio falha sempre: canal apagado, bot sem permissão no canal, servidor removido.
- **Sequência:** enfileirar 12 avisos para um canal inexistente e depois 1 aviso válido; rodar o worker.
- **Esperado:** o aviso válido é entregue; os inválidos são tentados com espera crescente e descartados depois de um limite.
- **Observado:** depois de 4 ciclos o aviso válido não foi entregue e havia 13 pendentes. Os mesmos 12 são tentados a cada 15 s indefinidamente.
- **Impacto:** resultados, tabela, lances de NPC, propostas e avisos de contrato de **todos os servidores** param até alguém apagar as linhas no banco. Um único canal apagado no meio de um campeonato basta.
- **Evidência:** `delivery.ts` D1.3 (`evidencias/audit-delivery.log`).
- **Correção mínima:** coluna de tentativas e de próxima tentativa, ordenar por próxima tentativa e marcar como `failed` depois de N falhas ou de erro definitivo (10003, 50001, 50013). Exige `prisma:push`. Esforço M.

### A-03 — O manifesto versionado declara 128 MB

- **Classificação:** risco fundamentado, depende de confirmação externa.
- **Onde:** `squarecloud.app:3` (`MEMORY=128`).
- **Medido:** 225 MB de RSS com o processo iniciado e os 27 comandos carregados, antes do login (76 MB anônimos, o resto é binário e bibliotecas); 256–344 MB com poucos usuários; 450–505 MB com 32 usuários e o pôster da rodada. Num cgroup de 128 MB a inicialização coube, e o processo foi morto pelo sistema (exit 137) na primeira renderização do pôster; com 400 MB passou.
- **Impacto:** se a instância usar esse manifesto, o bot cai na primeira imagem pesada. A memória depois do login real (cache do discord.js) não foi medida. O AGENTS.md diz que o snapshot não tinha manifesto e que a meta é 1 GB; o arquivo existe em `main` e diz outra coisa.
- **Correção mínima:** confirmar no painel a memória real e alinhar o manifesto. Mínimo sustentado pela medição: 512 MB sem folga; 1 GB recomendado.

## Alta

### A-04 — Redis fora do ar segura `/time` e `/match` por 20 s

- **Classificação:** defeito reproduzido, condicionado a `REDIS_URL` definido.
- **Onde:** `src/security/rateLimit.redis.ts:4` (`maxRetriesPerRequest: 3`, sem tempo limite de comando nem de conexão, sem listener de `error`).
- **Sequência:** `REDIS_URL` apontando para porta fechada; seis chamadas seguidas a `checkRateLimit`.
- **Esperado:** queda imediata para o limite em memória.
- **Observado:** 636, 6.288, 20.510, 20.452, 20.484 e 20.497 ms por chamada, e `[ioredis] Unhandled error event` contínuo. A checagem ocorre antes da confirmação da interação, que o Discord exige em 3 s.
- **Impacto:** com Redis configurado e indisponível, `/time` e `/match` falham para todos. Sem `REDIS_URL` o problema não existe.
- **Evidência:** `ratelimit.ts` (`evidencias/ratelimit-redis-fora.log`).
- **Correção mínima:** `commandTimeout` e `connectTimeout` curtos, `enableOfflineQueue: false`, listener de erro e disjuntor de alguns segundos. Esforço S.

### A-05 — (bloqueante por decisão do dono) O pôster da rodada bloqueia o processo por cerca de 2 s a cada abertura

- **Classificação:** defeito reproduzido (desempenho).
- **Onde:** `src/ui/roundPoster.ts:229` e `:350` (`toBuffer` síncrono, 1,4 MB, sem cache); chamado em `src/competitions/playerPanel.ts:351` a cada navegação do calendário.
- **Medido (1 CPU):** 1,83–2,08 s de bloqueio contínuo do event loop por imagem, em oito repetições; a segunda revisão mediu 3,6–3,9 s com a máquina ocupada. O custo é quase todo fixo (2,4 s com um jogo só). Overview: 140–230 ms com cache frio e 0 ms com cache quente. Escalação do `/time`: até 27 ms.
- **Efeito na carga:** com o pôster no perfil de uso, o p99 de confirmação sobe para 1,7–2,3 s a partir de 8 usuários; sem ele fica abaixo de 0,65 s até 32 usuários. Na curva de 2 minutos nenhuma confirmação passou de 3 s até 32 usuários; em 15 minutos, 6 de 2.885 passaram com 32 usuários e nenhuma com 22, e os dois ensaios foram reprovados pelo critério de p99 de 2 s.
- **Impacto:** enquanto uma pessoa navega pelo calendário, todas as outras interações esperam. Não é bloqueador pelo critério estrito do plano, mas consome quase toda a margem dos 3 s do Discord; por decisão do dono do projeto, é tratado como bloqueante.
- **Correção mínima:** cache por rodada e placares, escudos brancos pré-calculados. Esforço M.

## Média

### A-06 — Um empréstimo inconsistente derruba a folha e o fechamento de temporada de todos

- **Classificação:** risco fundamentado. O estado foi criado por corrupção sintética; não encontrei fluxo normal que o produza (o reset exige `requireNoLoan` e verifica empréstimo de dono).
- **Onde:** `src/economy/loans.ts:25-28` lança dentro de `processLoans`, chamado por `processPayroll` e `closeSeason`.
- **Observado:** com um vínculo de empréstimo encerrado fora do fluxo, `processPayroll` lança "Vínculo de empréstimo inconsistente", nenhum salário da semana é pago e `closeSeason` falha com o mesmo erro, a cada minuto, até correção manual.
- **Impacto:** uma única linha ruim (edição manual, bug futuro) para o pagamento de todos os clubes. Nada é pago em dobro e a folha atrasada é recuperada depois do reparo. A segunda revisão tentou 13 fluxos normais e nenhum criou o estado; por isso a severidade ficou em média.
- **Evidência:** `economy.ts` T5.2.
- **Correção mínima:** isolar a falha por empréstimo, registrar e avisar a staff, seguir com a folha. Esforço S.

| ID | Classificação | Achado | Onde | Evidência | Correção mínima |
| --- | --- | --- | --- | --- | --- |
| A-09 | Defeito reproduzido | Criação simultânea de fichas com nacionalidade: 1 de 10 conclui, as demais recebem "Outra ficha está sendo concluída". O lock é por servidor, sem espera, e a transação aguarda a API do Discord | `src/rp/nationality.ts:145-147` | `nationality.ts` N1.1 | Trocar a tentativa de lock por espera com limite; tirar a contagem de membros de dentro da transação |
| A-10 | Defeito reproduzido | Cargo de nacionalidade pendente (`failed` ou `uncertain`) não tem nova tentativa nem tela para a staff; `uncertain` mantém a última vaga da seleção reservada indefinidamente | `src/rp/nationality.ts:187`, `:208`, `:239` | `nationality.ts` N3.1, N3.2 | Reaproveitar a fila de cargos para a nova tentativa |
| A-15 | Risco fundamentado | `syncPlayerRoles` mantém uma transação aberta enquanto chama o Discord (limite de 15 s). Com o pool de 5 conexões, cinco sincronizações lentas param o banco para o resto | `src/rp/playerRoles.ts:70` | Leitura; em 64 usuários o erro observado foi "Unable to start a transaction in the given time" | Ler a pendência, soltar a transação, chamar o Discord, confirmar por versão |
| A-18 | Risco fundamentado | Falha entre o envio e a gravação de `sent` leva a novo envio com o mesmo nonce; a deduplicação depende da janela do Discord, então um aviso público pode sair duas vezes | `src/competitions/runtime.ts:62-169` | `delivery.ts` D1.2 | Aceitável no beta; registrar |
| A-11 | Divergência de regra | Avisos públicos de contrato mostram salário, luvas e multa. O AGENTS.md (seção 17) diz que avisos de negociação não expõem valores; o commit `0a6ea9b` é posterior | `src/rp/clubOfferUi.ts:177` | Leitura | Decisão do dono; alinhar código ou documento |
| A-16 | Lacuna | Regras aprovadas em 30/10 (duas janelas, 10 jogos, 3 trocas, 125%, lesão durante a partida) não estão implementadas; a janela continua manual e a lesão pós-jogo | `plan/feature-economia-clubes-v1.md` | Leitura | Comunicar aos jogadores o que vale no beta |

## Baixa

| ID | Classificação | Achado | Evidência |
| --- | --- | --- | --- |
| A-07 | Defeito reproduzido | Deadlock do PostgreSQL (40P01) chega sem código conhecido do Prisma e não é repetido por `financialTransaction` (`src/economy/wallet.ts:14`). Reset de ficha simultâneo a aceite, redistribuição e treino falhou em 4 de 12 rodadas na primeira revisão; a segunda, sem treino, teve 0 em 120 e reproduziu a falta de repetição com deadlock forçado. O usuário vê erro e repete; sem dano à integridade | `economy.ts` T6.1; `review2/r4c-forced-deadlock.ts` |
| A-08 | Defeito reproduzido | Sob disputa pela mesma carteira, parte das operações válidas falha por conflito depois de 3 repetições (7 de 10 débitos possíveis concluíram). Nunca debita a mais | `economy.ts` T1.2 |
| A-19 | Defeito reproduzido | Mensagens internas (Prisma, inglês) chegam ao usuário: `clubService.causeOf` (`src/rp/clubService.ts:35-36`) e 23 repasses de `error.message`; em `src/rp/rollFlow.ts:271` a mensagem é pública | Leitura e T1.2 |
| A-13 | Risco fundamentado | `npm audit` em 12/11/2026: 28 alertas. Em produção (`--omit=dev`): 1 alto, `undici` 6.29.0 via discord.js, não alcançável por entrada de jogador. O crítico (`handlebars`) é só de desenvolvimento | `evidencias/npm-audit-resumo.txt` |
| A-14 | Risco fundamentado | Não há tratamento de SIGTERM/SIGINT: reinício corta transações em curso (o banco desfaz) e interações já confirmadas ficam sem resposta | Leitura de `src/index.ts` |
| A-12 | Melhoria | Higiene: `bot.log` versionado (caminhos locais e 3 IDs), arquivos vazios `dreemycards@5.0.0` e `tsx`, zip em `updates/`, `.env.example` sem `REDIS_URL`. Nenhum segredo encontrado nos arquivos versionados | Leitura |
| A-17 | Melhoria | Só os 140 lugares de clube recebem salário; emissão máxima de R$ 685 mil por semana. Quem não tem clube fica com os R$ 10 mil iniciais | Cálculo em `prioridades.md` |

## O que foi verificado e passou

| Área | Verificação | Resultado |
| --- | --- | --- |
| Carteira | Inicialização repetida e concorrente; 30 débitos simultâneos; compra e venda concorrentes | Um bônus inicial; saldo nunca negativo; ledger fecha |
| Contratos | Dois aceites da mesma proposta; propostas cruzadas; liberar × aceitar; transferência de três partes; multa rescisória; empréstimo e retorno | Um único efeito; verba e reserva de 20% corretas |
| Folha | Quatro workers simultâneos; semanas atrasadas; fechamento de temporada repetido | Um pagamento por pessoa e semana; temporada fecha uma vez |
| Ficha | Reset × aceite × redistribuição × treino simultâneos | Sem estado misto; treino diário uma vez |
| Liquidação | Jogo oficial liquidado 4× em paralelo, repetido e corrigido | XP e recuperação uma única vez |
| Participação | Mesma pessoa em dois amistosos e desafios cruzados, 10 rodadas | Uma partida por pessoa |
| Autorização | Estranho no botão, servidor errado, revisão antiga, ID trocado, blacklist depois de abrir o painel, não administrador, administrador de outro servidor, permissão revogada | Todos recusados (14 de 15; a exceção é A-01) |
| Entrega | Aviso pendente entregue; falha 403 em cargos preserva a pendência; atualização mais nova não é apagada | Aprovado (7 de 8; a exceção é A-02) |
| Inicialização | Banco vazio, sem token, schema ausente | Falha imediata e clara, sem contato com o Discord |
| Imagem remota | Proteções contra SSRF, tamanho e tipo | Leitura e suíte existente |

## Segunda revisão

Feita por um segundo agente, sem acesso às conclusões além da lista de achados, com reprodutores próprios em `scripts/audit-beta/review2/`.

| Achado | Segunda revisão | Observação |
| --- | --- | --- |
| A-01 | Confirmado | Usuário só de RP assumiu clube e recebeu carteira sem `/registrar`; blacklist recusada |
| A-02 | Confirmado | 6 ciclos, 72 tentativas, 0 envios. Com 11 mortos sai 1 aviso por ciclo: degrada antes de travar. Edição apagada ou payload inválido também travam |
| A-03 | Parcialmente confirmado | A inicialização coube em 128 MB; a queda ocorre na primeira renderização do pôster. Texto do achado ajustado |
| A-04 | Confirmado | 629, 6.287, 20.502, 20.376 e 20.541 ms; controle com Redis no ar: 1 ms |
| A-05 | Confirmado | 3,6–3,9 s com a máquina ocupada |
| A-06 | Parcialmente confirmado | Mecanismo confirmado; nenhum de 13 fluxos normais cria o estado. Rebaixado de alta para média |
| A-07 | Parcialmente confirmado | Falta de repetição confirmada com deadlock forçado; corrida natural não reproduzida sem treino (0 em 120). Rebaixado de média para baixa |

Os achados A-08 a A-19 tiveram uma revisão só. Nenhum deles é bloqueador nem de severidade alta. As verificações aprovadas não foram repetidas pelo segundo revisor, e o roteador de interações não foi exercitado por ele de ponta a ponta.

## Pendências que só o ambiente real resolve

1. Memória e CPU reais da instância (A-03) e o manifesto efetivamente implantado.
2. Se há `REDIS_URL` em produção (decide a prioridade de A-04).
3. Latência e limite de conexões do PostgreSQL de produção (Neon com pooler): a medição usou banco local com latência próxima de zero e pool de 5.
4. Limites de taxa reais do Discord, permissões do bot nos canais e hierarquia de cargos (46 cargos de jogador e 40 de nacionalidade), Server Members Intent habilitado.
5. Registro dos comandos (`npm run deploy`) e schema de produção igual ao de `main` (`prisma:push`); nenhum dos dois foi executado.
6. Dados reais: carteiras, contratos e partidas existentes não foram lidos. A reconciliação desta auditoria vale para dados sintéticos; rodar `economy:initialize` e o relatório econômico do `/admin` antes de abrir.
7. Fluxo visual no Discord (embeds, botões, imagens) não foi conferido por pessoa.

## O que esta auditoria não cobre

- Copa e grupos → copa foram verificados só pela suíte com banco em memória.
- Reinício do processo no meio de uma partida com PostgreSQL real não foi ensaiado; há cobertura na suíte com banco em memória.
- A tabela de classificação (`competitionTable`) não teve o custo de renderização medido.
- Não houve teste de carga com latência de rede no banco, nem com mais de um processo.
