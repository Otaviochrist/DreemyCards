# Auditoria técnica do DreemyCards / DreemyChampions

> **Status em 2026-11-17.** Corrigidos e cobertos por teste em `src/_tests/beta/`: R01 (trava do collector, A02), R03 (confirmação no router, A05), R04 (worker de competições, A06), R06 (cooldown, A20), R10 (sorteio na repetição da transação, A22) e R12 (`/position`, A01). Os demais (R02, R05, R07, R08, R09, R11, R13, R14) continuam abertos e estão afirmados como defeito conhecido em `src/_tests/beta/known-defects/`. O texto abaixo descreve a base `ffd4374` de 13/11/2026 e não foi atualizado.

**Base auditada:** `ffd4374b2f832c681088d98ade81dd3944004777`, branch local `fix/beta-blockers`. Data: 13/11/2026. Runtime local: Node 24.13.0, Windows.

**Parecer:** há defeitos concretos de integridade, concorrência e disponibilidade que devem ser corrigidos antes de ampliar o uso. O código não sustenta uma promessa de operação confiável em múltiplas instâncias nem uma capacidade máxima de usuários. A evidência tampouco sustenta a conclusão de que o projeto “não deveria existir”: sustenta a necessidade de estabilizar os fluxos centrais antes de expandir funcionalidades e público.

Esta é uma auditoria ampla do código e das evidências disponíveis, não uma certificação de ausência de outros erros. São **32 achados**, sendo **5 P1, 26 P2 e 1 P3**, além de quatro avaliações de produto/economia. Os achados misturam defeitos demonstrados, problemas observáveis no código e riscos condicionais; a classificação de evidência acompanha cada um. **14 reproduções automatizadas** exercitam implementações reais com dependências simuladas. Uma medição adicional usa o renderizador real.

## 1. Escopo, método e limites

- Revisão dos caminhos de cartas, carteiras, clubes, folha, partidas RP, competições, interações, filas de entrega, renderização, inicialização, schema, testes e documentação.
- Inspeção da continuidade em `docs/auditoria-beta/correcoes.md`: problemas já resolvidos não foram reapresentados como se estivessem abertos. Limitações ainda presentes são identificadas como residuais.
- O checkout estava limpo antes da auditoria. Foram acrescentados apenas este relatório e instrumentos/evidências de auditoria; nenhum arquivo de produção foi corrigido.
- A tentativa de atualizar referências remotas foi impedida pela permissão de escrita em `.git`. O hash acima é o commit local efetivamente inspecionado, coincidente com a referência local de `origin/main`; **não foi confirmado como o HEAD remoto atual**.
- Não foram alterados banco de produção, Discord, configuração do host, comandos publicados, saldo ou dados reais. Não foram utilizados segredos do ambiente para executar testes contra serviços reais.
- Não houve ensaio novo com PostgreSQL/Redis reais, tráfego real de Discord, CPU limitada ou múltiplas instâncias. Não se apresenta uma capacidade de produção calculada a partir de mocks.
- `npm audit --omit=dev --json` não consultou a base de vulnerabilidades: falhou com `ENOTFOUND registry.npmjs.org`. Dependências **não estão certificadas como livres de vulnerabilidades** por esta rodada.

### Validação executada

| Verificação | Resultado e limite |
| --- | --- |
| TypeScript e ESLint, via `npm run check` | Aprovaram nesta execução |
| Suíte existente | Resumo do Jest: **73 suítes, 749 testes aprovados**, aproximadamente 64,8 s. O processo permaneceu aberto depois do resumo e foi interrompido; não se atribui saída limpa ao comando completo |
| Diagnóstico de encerramento | Reexecução com `--runInBand --detectOpenHandles`: **749 aprovados**, 49,6 s; JSON informa `openHandles: []`. Não identificou a causa da sessão continuar aberta após o resumo |
| Reproduções da auditoria | **14/14 aprovadas**, uma suíte, saída 0. As asserções confirmam o comportamento defeituoso atual, não a correção do sistema |
| Renderização de tabelas | Renderizador real, 20 equipes sem escudos remotos, processo local sem limite de CPU |
| Integração e carga históricas | Documentos existentes consultados, não repetidos nesta rodada |
| Formatação completa | Não usada como prova de falha: há particularidade CRLF/LF documentada no checkout Windows |

Arquivos de evidência:

- `scripts/audit-completa/reproducoes.test.ts`
- `scripts/audit-completa/jest.config.cjs`
- `scripts/audit-completa/render.cjs`
- `docs/auditoria-completa-2026-11-13-reproducoes.json`
- `docs/auditoria-completa-2026-11-13-baseline.json`
- `docs/auditoria-completa-2026-11-13-render.json`

Para repetir a parte isolada, a partir da raiz do repositório:

```powershell
node ./node_modules/jest/bin/jest.js --config scripts/audit-completa/jest.config.cjs --runInBand --json --outputFile=docs/auditoria-completa-2026-11-13-reproducoes.json
node scripts/audit-completa/render.cjs
```

Esses comandos não precisam de banco, Redis ou Discord reais. As reproduções estão fora da suíte normal de propósito: depois de corrigir um defeito, sua asserção deve ser invertida e incorporada como regressão. Não conservar um teste que exige o defeito como critério de qualidade.

## 2. Priorização

**P1:** corrigir antes de ampliar o uso; comprometimento de integridade ou disponibilidade em um fluxo normal sujeito a concorrência/falha. **P2:** corrigir em seguida; impacto condicionado, limitação de escala ou lacuna de recuperação. **P3:** manutenção e documentação.

**R:** reprodução automatizada. **E:** evidência direta de implementação. **M:** medição local. **C:** depende de dado inválido, concorrência, volume ou ambiente explicitado. Uma reprodução com repositório simulado não comprova a incidência do problema em produção.

| ID | Prioridade | Achado | Evidência |
| --- | --- | --- | --- |
| A01 | P1 | Carta vendida pode voltar à escalação | R12 |
| A02 | P1 | Trava de collector libera execução concorrente | R01 |
| A03 | P2 | Callback continua depois de o collector terminar | R02 |
| A04 | P2 | Trava da rolagem é adquirida depois de um `await` | E/C |
| A05 | P1 | Router espera o banco antes de confirmar interação | R03 |
| A06 | P1 | Uma partida com erro interrompe todo o ciclo de competições | R04 |
| A07 | P2 | Lote de 100 partidas não tem garantia de atendimento das demais | R05/C |
| A08 | P2 | Expiração de lobby e criação do aviso não são atômicas | R14 |
| A09 | P2 | Timeout da outbox não cancela entrega atrasada | R08 |
| A10 | P2 | Outbox lenta retém o worker de competições | E/C |
| A11 | P2 | Algumas filas repetem erros permanentes indefinidamente | E/C |
| A12 | P2 | Sincronização de cargos mantém transação durante chamadas ao Discord | E/C |
| A13 | P2 | Consulta de participação percorre partidas ativas inteiras | E/C |
| A14 | P2 | Carreira consulta histórico do servidor para filtrar uma pessoa | E/C |
| A15 | P2 | Inicialização percorre toda a base antes de conectar o bot | E/C |
| A16 | P2 | Renderização da tabela bloqueia o event loop | M/E |
| A17 | P2 | Filas de renderização não têm limite de trabalhos pendentes | E/C |
| A18 | P2 | Partida de cartas não tem recuperação durável | E/C |
| A19 | P2 | Estado local impede escala horizontal transparente | E/C |
| A20 | P2 | Liberação de cooldown atua no limitador errado | R06 |
| A21 | P2 | Proteção de carga não cobre a maior parte das entradas | E/C |
| A22 | P1 | Retry transacional troca o sorteio da ação | R10 |
| A23 | P2 | Desempate do drible ignora a mínima no resultado final | R07; contrato a esclarecer |
| A24 | P2 | Habilidade e atributo selecionáveis não são usados pelo motor | E |
| A25 | P2 | Leitores JSON aceitam estados e configurações inválidos | R09/R11/C |
| A26 | P2 | Catálogo pode entregar carta que a coleção não reconhece | R13/C |
| A27 | P2 | Retorno inconsistente de empréstimo deixa salários sem recuperação | E/C; dívida conhecida |
| A28 | P2 | Recuperação da folha concentra trabalho em transações longas | E/C |
| A29 | P2 | Evolução de schema depende de operação manual sem histórico de migrations | E/C |
| A30 | P2 | CI não verifica invariantes contra banco/Redis reais | E |
| A31 | P2 | Operação não oferece no código métricas suficientes para detectar degradação | E; infraestrutura externa não verificada |
| A32 | P3 | Documentação operacional e regras têm versões contraditórias | E |

## 3. Integridade e interação

### A01 — Carta vendida reaparece na escalação

**Fonte:** `src/commands/utils/positionCommand.ts:77–89,109–123`; `src/controllers/economyManager.ts:41–57`; `src/controllers/formationController.ts:117–125,146–165`.

`/position auto` lê `elenco` e `jogadores`, calcula a escalação e grava fora de uma transação ou comparação de versão. Uma venda concorrente pode concluir entre a leitura e a gravação. A venda remove corretamente a carta, mas a gravação posterior restaura o snapshot antigo da escalação. O caminho manual também faz leitura/verificação e escrita separadas. A releitura em `teamCommand.ts:215–228` não torna seu update atômico.

**Reprodução R12:** pausa o comando depois da leitura, executa o `sellPlayer` real sobre um repositório simulado, retoma o comando. Resultado: `elenco=[]`, venda creditada, carta de habilidade 99 novamente em `jogadores`. O valor de venda do teste é uma fixture, não uma alegação sobre o preço dessa carta no catálogo real. `refreshLineup` atualiza pelo catálogo sem verificar propriedade; assim a escalação inválida pode influenciar o cálculo do time. Não foi demonstrado pagamento duplicado pela venda.

**Correção:** leitura, validação de propriedade e gravação em uma transação serializável, ou atualização com revisão e retry; validar propriedade novamente ao iniciar uma partida. **Aceite:** venda × autoescalação e venda × seleção manual em PostgreSQL real terminam sem carta não possuída na escalação.

### A02 — O terceiro clique passa pela trava enquanto o primeiro executa

**Fonte:** `src/controllers/collectorController.ts:53–90`.

O segundo clique encontra `busy=true` e retorna. Mesmo sem ter adquirido a trava, passa pelo `finally`, que atribui `busy=false`. Um terceiro clique entra enquanto a primeira execução continua.

**R01:** duas execuções de `onCollect` simultâneas, pico de concorrência 2, em um collector configurado para impedir isso. Afeta os fluxos que confiam nessa proteção compartilhada; o efeito financeiro final ainda depende das próprias proteções transacionais do handler.

**Correção:** somente a invocação que adquiriu a trava pode liberá-la; rejeição por `busy` deve ficar fora desse `finally`. **Aceite:** vários cliques durante um handler bloqueado mantêm pico 1, inclusive quando uma invocação falha.

### A03 — Encerramento do menu não invalida callback já em espera

**Fonte:** `src/controllers/collectorController.ts:64–77`.

Depois de aguardar a consulta de blacklist, o callback não verifica se o collector terminou. Expiração ou encerramento durante essa espera não impede a ação posterior.

**R02:** o evento `end` acontece antes de a consulta terminar, mas `onCollect` executa depois. Isso pode efetivar uma escolha quando a UI já informa encerramento. Não equivale a afirmar que todo clique enviado depois da expiração é aceito.

**Correção:** guardar estado de encerramento e validar a validade da operação no momento do efeito; definir se uma ação já aceita antes da expiração pode concluir. **Aceite:** testar expiração durante consulta e durante confirmação, com semântica documentada.

### A04 — Rolagem tem uma segunda corrida na aquisição da trava

**Fonte:** `src/rp/rollFlow.ts:240–267`.

A expressão testa `q.busy` antes de `await isUserBlacklisted(...)`; somente depois define `q.busy=true`. Dois cliques podem passar pela condição antes da retomada. Ambos podem chegar à leitura do mesmo fingerprint e invocar `q.run`.

É uma corrida observável no código. Não foi demonstrado que duas mutações de partida sempre são aceitas: CAS, validação de estado e transações podem rejeitar uma delas. Mesmo assim, o controle de consumo único do botão não fornece a garantia que aparenta fornecer.

**Correção:** aquisição síncrona antes do primeiro `await`, liberação protegida, e identidade idempotente da ação na persistência. **Aceite:** um token de rolagem aceita no máximo uma invocação, mesmo com consulta de autorização atrasada.

### A05 — Confirmação depende do tempo de resposta do banco

**Fonte:** `src/events/interactionCreate.ts:78–108,155–164`; `src/security/authorization.ts:12`; `src/controllers/collectorController.ts:64–75`.

O router consulta blacklist antes de a interação alcançar o handler que confirma seu recebimento. O commit auditado antecipou a confirmação **dentro** do overview, mas não removeu a espera anterior no router.

**R03:** consulta simulada de 3,1 s; aos 3,001 s, `deferUpdate` ainda não foi chamado. A regra oficial do Discord exige resposta inicial em até 3 segundos; após o prazo, o token é invalidado [S1]. Não é necessário um bug no SQL: espera pelo pool ou uma indisponibilidade curta basta para expor o problema.

**Correção:** definir confirmação antecipada por tipo de interação, mantendo autorização obrigatória antes de qualquer ação. Fluxos que precisam abrir modal exigem tratamento específico; não basta colocar `deferReply` indiscriminadamente. **Aceite:** banco lento não impede confirmação dos componentes adiáveis, e usuário bloqueado continua sem executar ação.

## 4. Workers, entregas e recuperação

### A06 — Um registro com falha impede o processamento dos demais

**Fonte:** `src/competitions/runtime.ts:13–48`.

Existe um único `try/catch` envolvendo todos os jogos, lobbies e a outbox. Se `recoverCompetitionDefense` ou `advanceCompetition` falhar em um jogo, os seguintes e a drenagem de avisos não executam naquele ciclo. Um erro persistente pode repetir a interrupção a cada ciclo.

**R04:** falha injetada na primeira recuperação; segunda partida não processada e `drainOutbox` não chamado.

**Correção:** isolamento por item, identificação de falhas recorrentes, agendamento separado da outbox e tratamento observável de registros inválidos. **Aceite:** um jogo inválido não impede jogos válidos nem entrega de avisos em dois ou mais ciclos.

### A07 — `take: 100` sem cursor ou ordenação justa

**Fonte:** `src/competitions/runtime.ts:14,22–25`.

O worker busca até 100 partidas live por ciclo, sem cursor nem critério de último atendimento. Partidas que permanecem live podem ocupar repetidamente o lote. O mesmo padrão limita os lobbies expirados, embora estes normalmente saiam do conjunto quando processados.

**R05:** repositório simulado com ordem estável, 101 jogos e dois ciclos: 200 visitas, somente 100 IDs distintos. SQL sem `orderBy` não garante a ordem; portanto o problema é **ausência de garantia de atendimento**, não a afirmação de que o 101º sempre ficará parado em toda instalação.

**Correção:** agenda por `nextRunAt`/última visita e claim, ou paginação que percorra todo o conjunto com orçamento de tempo. **Aceite:** todos os jogos elegíveis recebem atendimento dentro de um intervalo limitado, inclusive com mais de 100 ativos.

### A08 — Status muda, mas o aviso de expiração pode desaparecer

**Fonte:** `src/competitions/runtime.ts:27–43`.

O lobby passa para `scheduled` antes do `upsert` na outbox, em operações independentes. Se a busca da edição ou a gravação do aviso falhar, o próximo ciclo já não encontra aquele lobby entre os expirados. O aviso não é reconstruído por esse caminho.

**R14:** falha na criação do aviso após update bem-sucedido; segundo ciclo não tenta recriá-lo.

**Correção:** transição de estado e inserção da outbox na mesma transação, com chave de evento idempotente. **Aceite:** falha em qualquer instrução deixa ambas as mudanças aplicadas ou nenhuma; o retry produz um único aviso.

### A09 — Timeout não encerra o trabalho de envio

**Fonte:** `src/competitions/outbox.ts:63–74,196–199`.

`Promise.race` encerra a espera, mas o `deliver` continua. A fila pode registrar falha e agendar nova tentativa enquanto o envio anterior ainda vai concluir.

**R08:** deadline de 10 ms e entrega de 100 ms: item volta a `pending`; depois a entrega conclui, sem atualização para `sent` por esse processamento. Os valores pequenos aceleram o teste; o problema também vale para o prazo real de 20 s.

Nonces já reduzem duplicação em certos envios; não foi provada duplicação inevitável de mensagens. O defeito comprovado é a divergência entre conclusão externa e estado local, com risco adicional de repetição/edição fora de ordem.

**Correção:** cancelamento cooperativo quando possível, identidade de entrega persistente e reconciliação de resultado ambíguo antes de reenviar. **Aceite:** envio que conclui depois do prazo é reconciliado e não dispara efeitos adicionais indevidos.

### A10 — Entregas lentas atrasam a evolução dos jogos

**Fonte:** `src/competitions/outbox.ts:14,179–196`; `src/competitions/runtime.ts:46–54`.

A outbox processa até 12 itens sequencialmente dentro do mesmo ciclo de competições. Com 12 destinos/trabalhos independentes atingindo o prazo de 20 s, a espera pode chegar a aproximadamente 240 s, além do banco e do processamento anterior. Isso é um cenário calculado a partir dos limites, não uma medição em produção. Enquanto `busy` permanece ativo, os ticks seguintes não executam.

**Correção:** separar agendamento de partidas e entrega; limitar concorrência por destino, preservar ordem onde ela importa e medir idade da fila. **Aceite:** indisponibilidade de entrega não aumenta o atraso de evolução de partidas saudáveis; backlog tem recuperação demonstrável.

### A11 — Tratamento de falha permanente não é uniforme

**Fonte:** `src/rp/botDelivery.ts:24–45,97–108`; `src/rp/playerRoles.ts:100–107,121–134`.

O anúncio de lance automático incrementa tentativas e limita a espera, mas não possui limite final de tentativas ou classificação de canal definitivamente indisponível. Partidas `done` com entrega pendente podem continuar sendo revisitadas. Sincronização de cargos também reprograma em 60 s erros como membro inexistente ou permissão removida sem destino terminal.

Outras filas já têm limites e descarte; não se generaliza esta crítica para toda a outbox ou para a recuperação de nacionalidade.

**Correção:** estados explícitos de falha definitiva, motivo consultável, reativação após mudança de configuração e política para registros abandonados. **Aceite:** canal excluído e membro ausente não geram chamadas recorrentes sem limite; falha transitória continua recuperável.

### A12 — Discord lento ocupa uma conexão transacional do banco

**Fonte:** `src/rp/playerRoles.ts:66–107`.

O fluxo abre transação, adquire advisory lock e realiza GET/PUT/DELETE no Discord antes de encerrá-la. Há limite de 15 s para chamadas externas e 30 s para a transação, o que evita espera ilimitada, mas ainda reserva uma conexão enquanto aguarda outra infraestrutura. O scheduler processa até 20 jobs em série.

Sob indisponibilidade ou limite de requisições, isso reduz a capacidade disponível para comandos e aumenta espera pelo pool. Não foi medida exaustão do pool nesta rodada. Os limites e a fila do pool Prisma são independentes do deadline da interação Discord [S2].

**Correção:** claim/versionamento em transação curta, efeito externo fora dela e conclusão condicionada à versão. **Aceite:** Discord lento não mantém transações abertas durante a espera, e mudança concorrente de ficha/clube não aplica resultado obsoleto.

## 5. Escalabilidade e custo

### A13 — Participação cresce com o total de partidas ativas

**Fonte:** `src/rp/streetMatch.ts:110–121`; `src/rp/participation.ts:42–50`; `src/rp/streetRuntime.ts:68–75`; `prisma/schema.prisma:312–332`.

A localização de uma partida por jogador e a checagem de participação carregam registros ativos e filtram seus arrays/JSON em JavaScript. A verificação de vários jogadores percorre o conjunto para cada um. O worker de amistosos também lê todos os ativos, processa sequencialmente e realiza releituras por partida.

O custo de busca por jogador cresce aproximadamente com M partidas ativas; para P jogadores em uma validação, o laço é O(P×M). Índices de capitão não resolvem busca de qualquer participante nem eliminam transferência/deserialização de todo o estado. Os índices atuais também não são definidos com `status` como primeira coluna para essas consultas globais.

**Correção:** relação indexada de participação ativa, consultas seletivas e agenda paginada. **Aceite:** EXPLAIN e volume retornado permanecem proporcionais às partidas relevantes ao usuário; ensaio de 10/100/1.000 partidas verifica latência e memória. Esses volumes são casos propostos de teste, não capacidade prometida.

### A14 — Consultar uma carreira depende do histórico inteiro da guild

**Fonte:** `src/competitions/career.ts:168–203`.

A consulta carrega edições, partidas concluídas e escalações do servidor antes de filtrar a participação da pessoa em memória. Depois consulta participantes e jogos de edições fechadas para compor títulos. O tempo e os bytes retornados crescem mesmo quando a pessoa consultada participou de poucos jogos.

**Correção:** participação/estatística por jogador e revisão de resultado, índices apropriados, agregados atualizados de forma idempotente e paginação de temporadas. **Aceite:** consultar um jogador pouco ativo não exige transferir o histórico inteiro; correção de resultado recalcula seus agregados corretamente.

### A15 — Crescimento da base aumenta o tempo de reinício

**Fonte:** `src/economy/wallet.ts:94–101`; `src/index.ts:25–45`.

Todo boot busca todos os IDs de usuários de cartas e fichas, monta um Set e executa `ensureWallet` em transação para cada ID, sequencialmente, inclusive carteiras existentes. Isso acontece antes do login do bot.

**Impacto:** trabalho O(U) no caminho de disponibilidade; o tempo total acumula latências de banco e retries. Uma reinicialização passa a custar mais com o histórico da comunidade, mesmo sem jogadores ativos.

**Correção:** inicialização incremental de carteiras ausentes, em lotes, fora do caminho obrigatório de login, preservando a garantia de bônus único. **Aceite:** base já inicializada não executa uma transação por usuário a cada boot; teste de reinício mede tempo até pronto.

### A16 — PNG de tabela ainda bloqueia o processo

**Fonte:** `src/ui/competitionTable.ts:107–121,170`; medição em `scripts/audit-completa/render.cjs`.

A tabela usa `canvas.toBuffer("image/png")` síncrono. A correção recente de codificação do overview não cobre este renderizador.

| Solicitação local | Tempo total | Maior atraso do heartbeat de 5 ms | RSS após |
| --- | ---: | ---: | ---: |
| 1 tabela normal, 20 equipes | 99 ms | 89 ms | 133 MB |
| 1 tabela de pré-temporada, 20 equipes | 273 ms | 284 ms | 134 MB |
| 4 tabelas de pré-temporada solicitadas juntas | 1.012 ms | **1.008 ms** | 137 MB |

CPU não limitada; sem banco, Discord ou imagens remotas. RSS é valor após execução, não pico. O pequeno número de amostras de heartbeat não permite estimar p99 de produção. O resultado demonstra bloqueio local, não que quatro usuários derrubem o bot.

Escudos são carregados sequencialmente no loop. Vinte imagens diferentes atingindo o limite de 5 s podem adicionar perto de 100 s de espera; isso é custo potencial de I/O, separado do bloqueio de CPU medido.

**Correção:** codificação assíncrona, limite de concorrência, cache por conteúdo/versão e pré-carga de imagens com concorrência limitada e prazo total. **Aceite:** repetir benchmark e medir confirmação das interações durante renderização; não só o tempo de produzir PNG.

### A17 — Cache limitado não limita a fila pendente

**Fonte:** `src/ui/roundPoster.ts:73–94`; `src/ui/matchMomentum.ts:17–55`.

Os renderizadores encadeiam Promises para serializar trabalhos diferentes, mas não limitam quantos aguardam. Evictar uma entrada do cache não remove o trabalho já enfileirado. No overview, até a consulta ao cache acontece dentro da fila, então um acerto de cache pode esperar um render anterior lento.

**Impacto condicionado:** rajadas de solicitações distintas acumulam referências e esperas; UI pode expirar antes de o trabalho iniciar. Os limites de PNGs armazenados não fornecem um limite equivalente de jobs.

**Correção:** fila com capacidade, coalescência de pedidos obsoletos, cache antes de entrar na fila e política de recusa/degradação. **Aceite:** rajada acima da capacidade não faz o número de pendências crescer sem teto; pedido substituído deixa de consumir processamento útil.

### A18 — Partidas de cartas desaparecem em reinício

**Fonte:** `src/commands/economy/matchCommand.ts:145,192–270`; `src/controllers/matchLock.ts:1–18`.

O lock e a simulação são locais. O resultado é criado em `dreemycards_matches` somente ao terminar. Reiniciar no meio não deixa um registro de partida em andamento que permita retomar ou cancelar de forma verificável. Se a gravação final falhar, o erro é capturado, mas não há fila durável de persistência do resultado.

**Impacto:** placar público pode ficar interrompido; histórico pode não refletir um jogo apresentado como concluído. Isto é distinto da persistência de RP, que possui mecanismos de revisão e recuperação.

**Correção:** registrar identidade e estado da partida antes do início, checkpoints ou finalização durável, e reconciliação após boot. **Aceite:** reinício em cada fase e falha na gravação final produzem conclusão/cancelamento único e histórico consistente.

### A19 — Subir outra instância não é uma estratégia pronta de escala

**Fonte:** `src/controllers/matchLock.ts`; `src/rp/rollFlow.ts:52–72`; `src/security/rateLimit.redis.ts:58,99–119`; `src/events/clientReady.ts:17–23`; schedulers com guards locais.

Locks de cartas, callbacks de rolagem e collectors vivem no processo. O fallback do rate limit também é local. Schedulers iniciam por instância: CAS e idempotência evitam diversos efeitos duplicados, mas não eliminam consultas duplicadas nem criam roteamento das interações para o processo que possui a sessão.

**Limite:** adicionar réplicas sem atribuição de shards/partidas e coordenação de jobs pode invalidar sessões e multiplicar pressão sobre o banco. Não se afirma que toda réplica duplica salários: ledger e transações já protegem esse caso.

**Correção:** definir propriedade de sessões/partidas e jobs, persistir comandos pendentes quando necessário, dimensionar pool por instância e testar dois workers. **Aceite:** reinício e troca de instância durante ação não perdem sessão nem repetem efeitos.

### A20 — Reset de cooldown limpa outro armazenamento

**Fonte:** `src/security/rateLimit.ts:20–22`; `src/security/rateLimit.redis.ts:58,99–131`; chamadas de `resetCooldown` nos comandos de time e match.

O router usa o limitador Redis/fallback de `rateLimit.redis.ts`, mas os comandos liberam falhas antecipadas pelo módulo antigo. A limpeza não alcança o registro efetivamente consumido.

**R06:** consumir `/match`, chamar `resetCooldown`, consultar novamente: continua bloqueado no fallback em memória.

**Correção:** unificar a API e usar a mesma chave e backend para consumir/liberar. **Aceite:** falha antecipada libera o prazo tanto em memória quanto em Redis; execução válida o mantém.

### A21 — Cooldowns de regra não são controle geral de carga

**Fonte:** `src/config/economy.ts:119–122`; `src/events/interactionCreate.ts:65–108,155`.

O limitador central contém apenas `/time` e `/match`. Outros comandos, autocompletes e componentes podem iniciar consultas/renderizações sem orçamento geral por usuário/guild ou limite de trabalhos simultâneos. Cooldown transacional de recompensa protege a regra econômica, mas ainda exige acessar o banco para negar uma repetição.

**Impacto condicionado:** poucos usuários insistentes ou uma rajada legítima podem pressionar banco e filas; não foi executado teste de abuso contra o serviço real.

**Correção:** controle de admissão por custo e destino, concorrência limitada, coalescência de componentes e respostas leves de saturação. **Aceite:** entradas excessivas são contidas antes do trabalho caro sem impedir ações necessárias de uma partida em andamento.

## 6. Motor, dados e economia

### A22 — O mesmo lance pode usar outro sorteio após conflito

**Fonte:** `src/rp/rollRandom.ts:4–21`; `src/economy/wallet.ts:30–40`; execução da rolagem em `src/rp/rollFlow.ts:265–267`; wrapper transacional da mutação em `src/rp/streetMatch.ts:38–41`; consumo aleatório em `src/rp/streetPlay.ts:392,434`.

`withActionRoll` guarda uma amostra e uma flag `consumed` no AsyncLocalStorage. A operação consome a amostra, mas um conflito pode fazer a função transacional executar novamente. A flag não volta ao estado inicial; a repetição passa a usar `Math.random()`.

**R10:** primeira tentativa recebe 0,9 e sofre P2034 simulado; a segunda conclui usando 0,1. O contexto ainda identifica o sorteio original. Essa reprodução comprova o mecanismo com o wrapper real, não a frequência de conflitos em partidas reais.

**Impacto:** equidade, reprodutibilidade e possível correspondência entre dado apresentado e ação persistida. O resultado não deveria depender de uma repetição interna por disputa no banco.

**Correção:** sequência aleatória por identidade de ação, reproduzível a cada tentativa, com tratamento explícito quando a revisão de partida mudou. **Aceite:** mesma ação e mesmo estado-base produzem os mesmos dados em todo retry; outra ação mantém sorteios independentes.

### A23 — Drible termina bem com resultado abaixo da mínima

**Fonte:** `src/rp/engine.ts:240–260`; `src/config/rp.ts` (`MINIMA`).

A mínima é validada na primeira rolagem. Empate provoca nova rolagem, mas o resultado final só é comparado com o defensor.

**R07:** primeira disputa 10×10, desempate 3×2, mínima de avançar 8; ataque vence e a ação progride. O comportamento é comprovado. Sua classificação como erro de regra depende do contrato: se a mínima deve valer para o dado que decide o lance, está incorreto; se o primeiro sucesso habilita um desempate independente, a regra e a narração precisam dizer isso.

**Correção/decisão:** definir essa semântica e implementá-la uniformemente nos duelos. **Aceite:** exemplos de empate com dado final abaixo da mínima estão na documentação e nos testes; não corrigir probabilidades silenciosamente.

### A24 — “Cavar falta” pode consumir investimento sem efeito

**Fonte:** `src/config/rp.ts:14,51,60,161`; `src/commands/rp/fichaCommand.ts:456`; `src/rp/sheetUi.ts:467–484`; `src/rp/nationality.ts:316`.

`cavarFalta` faz parte dos atributos treináveis e `cavador_falta` das habilidades disponíveis. A busca de referências no código encontra o atributo na configuração e inicialização de dados, mas nenhuma resolução de ação do motor que o utilize. A habilidade concede bônus somente para esse atributo.

**Impacto:** jogador pode escolher uma habilidade sem efeito no motor e investir XP/slot em um atributo sem aplicação no jogo automatizado. Uso narrativo manual por staff, se existir, não substitui uma regra implementada e comunicada.

**Correção:** implementar o comportamento com chance/risco explícitos ou retirar a opção e devolver investimento afetado. **Aceite:** teste de ação demonstra efeito da habilidade/atributo, ou a UI deixa de oferecê-los.

### A25 — “Leitor validado” não garante um estado válido

**Fonte:** `src/rp/stateJson.ts:38–44,70,83–104`; `src/competitions/config.ts:31–33`.

`readMatchState` verifica parte dos campos, mas aceita setor fora do intervalo, placar negativo/fracionário e ausência de contador usado pela engine. Outros leitores fazem validações superficiais antes de cast. `configOf` espalha o JSON recebido sobre defaults sem validar o tipo de cada campo.

**R09:** setor 999, gols -3 e 0,5, contador ausente; leitura aceita e `tickOffensive` produz NaN. **R11:** `zones:null` substitui o default e quebra `.find`. Esses payloads foram fabricados para testar fronteiras; não foi constatada sua presença no banco real nem uma rota pública capaz de gravá-los livremente.

**Correção:** schema versionado, intervalos e inteiros, invariantes entre campos, normalização de versões antigas e quarentena de registros irrecuperáveis. **Aceite:** entradas inválidas são recusadas antes do motor e não interrompem processamento de outros jogos.

### A26 — Partições de raridade podem divergir do catálogo principal

**Fonte:** `src/controllers/playersManager.ts:28–48,66–78`.

`all_players` e os arrays de raridade formam estruturas independentes; não há validação de que os IDs sorteáveis também existem no índice usado por coleção/escalação. A validação individual também é insuficiente para todos os campos numéricos/posicionais usados depois.

**R13:** carta presente no array bronze e ausente de `all_players` é sorteada; `ownedPlayers` não a retorna. Isso depende de catálogo inconsistente, cuja existência em produção não foi verificada.

**Correção:** construir partições a partir de uma fonte canônica ou validar correspondência, unicidade, posição, raridade e números antes de ativar o catálogo. **Aceite:** recarga inválida é rejeitada sem substituir o catálogo válido; nenhum ID entregável fica invisível à coleção.

### A27 — Empréstimo pendente pode causar salário perdido definitivamente

**Fonte:** `src/economy/loans.ts:51–82`; `src/economy/clubs.ts:588–635`; confirmação documental em `docs/auditoria-beta/correcoes.md:71–76`.

Quando o retorno do empréstimo não fecha com vínculo/contrato ou o clube de origem não tem dono, o sistema deixa o retorno pendente e continua a folha. O cursor semanal avança; as semanas não pagas ao jogador de origem não são reaplicadas automaticamente após o reparo.

É um limite conhecido da correção anterior: permitir que outros jogadores recebam foi uma melhoria, mas a perda individual continua. Não se afirma que toda folha ou todo empréstimo está quebrado.

**Correção:** registrar obrigação pendente por usuário/semana e reconciliar após regularização, com decisão explícita sobre a elegibilidade histórica. **Aceite:** reparar um retorno não duplica pagamentos já feitos e recupera apenas semanas efetivamente devidas.

### A28 — Folha atrasada gera muitas operações em transação longa

**Fonte:** `src/economy/clubs.ts:588–655,669`.

Para cada semana, a folha busca contratos, consulta ledger e vínculo por contrato e movimenta carteiras individualmente. Cada semana usa transação serializável com limite de 120 s; semanas acumuladas são processadas em sequência. Há proteção útil de idempotência, mas custo de várias viagens ao banco por contrato.

**Impacto condicionado:** latência remota, indisponibilidade prolongada ou ampliação de clubes aumenta duração, contenção e custo de repetir transações. Hoje a regra de 20 clubes e 7 humanos restringe a dimensão; não é correto pressupor milhares de contratos ativos no produto atual.

**Correção:** pré-buscas agrupadas, plano de pagamentos por semana, lotes com checkpoints e critério de conclusão que não avance o cursor antes de resolver todas as obrigações. **Aceite:** simular várias semanas atrasadas, conflitos e reinício, mantendo reconciliação e tempo de transação limitado.

## 7. Operação, testes e documentação

### A29 — Schema não tem uma sequência reproduzível de implantação

**Fonte:** `README.md:83,201`; `scripts/prisma-push.cjs`; `squarecloud.app`; `prisma/schema.prisma`.

O projeto usa `prisma db push` e orienta aplicação manual antes do código. O build gera o cliente e compila; não comprova que o banco alvo possui a versão exigida. Falha nessa coordenação causa P2021/P2022 ou indisponibilidade no boot. Também não há relações `@relation` declaradas no schema para produzir FKs; parte importante da integridade entre entidades depende da aplicação. Isso não prova que o banco real não tenha constraints adicionais criadas externamente.

Usar `db push` não é, sozinho, um bug. O risco é não ter evolução versionada, transformação/backfill reproduzível e verificação de compatibilidade como parte da implantação.

**Correção:** estabelecer migrations e versões compatíveis, verificações de alvo/schema, plano de rollback e constraints aplicáveis após limpar dados. **Aceite:** ensaiar atualização e restauração em banco isolado com dados representativos. Backups do provedor não foram inspecionados; não se declara sua inexistência.

### A30 — Quantidade de testes não cobre as fronteiras que falharam

**Fonte:** `.github/workflows/ci.yml`; `jest.config.js`; `docs/codebase/TESTING.md:26`; reproduções desta auditoria.

O CI verifica tipos, lint, formatação e Jest, sem serviço PostgreSQL/Redis configurado. Há verificadores separados de integração, mas eles não compõem esse gate. As 14 reproduções adicionais encontraram comportamentos ausentes dos casos existentes; várias precisam depois de confirmação em banco real para validar o reparo completo.

**Impacto:** mocks não reproduzem isolamento, índices, espera de pool, restart e falha de rede. A execução local da suíte apresentou ainda pendência de encerramento após o resumo; a causa não foi atribuída a um arquivo sem evidência suficiente.

**Correção:** CI com banco descartável para invariantes de saldo, escalação, participação, entrega e conflitos; teste de reinício e encerramento; carga controlada fora do gate rápido. **Aceite:** o gate falha nas versões defeituosas e aprova após correção, sem depender de credenciais de produção.

### A31 — Degradação depende de interpretação manual dos logs

**Fonte:** tratamento de falhas em `src/competitions/runtime.ts`, `src/rp/playerRoles.ts`, `src/rp/botDelivery.ts`; inventário de `src`, `package.json` e CI.

Há logs e registros de auditoria/filas, mas não foi encontrado um mecanismo de métricas operacionais no código que exponha continuamente tempo de confirmação, espera do pool, idade das filas, tentativas, partidas sem avanço, tempo de boot e event loop. Uma configuração externa de monitoramento pode existir; não foi auditada.

**Impacto:** CPU/RAM aparentemente normais não excluem fila de banco ou atraso de jobs. Uma mensagem de erro no console não estabelece prazo de detecção, responsável e procedimento de recuperação.

**Correção:** métricas por fluxo, correlação por interação/partida/job, alarmes de atraso e rotina de reconciliação. **Aceite:** teste de falha controlada aciona alerta antes de um jogador precisar reclamar; painel distingue saturação de CPU, banco e Discord.

### A32 — Documentação mistura contratos atuais e checkpoints antigos

**Fonte:** `AGENTS.md` (stack, engine, economia e deploy); `src/rp/dice.ts:21–22,41–47`; `src/config/economy.ts:118`; `docs/auditoria-beta/correcoes.md:31,152–172`.

Exemplos materiais:

| Texto/expectativa documentada | Implementação/evidência atual | Consequência |
| --- | --- | --- |
| Rolagem `d(dado) + bônus` | `d(dado + bônus)` | Probabilidades e interpretação de habilidades mudam |
| NPC cresce parcialmente com dado do atacante | `npcDie` ignora o parâmetro do atacante | Balanceamento previsto difere do aplicado |
| Trecho informa ausência de `squarecloud.app` | Manifesto existe, declara 1.024 MB | Orientação de implantação ambígua |
| Checkpoint diz campeonatos/prêmios não implementados | Módulo de competições existe | Inventário funcional desatualizado se o checkpoint for lido como estado atual |
| Resumo diz que ensaio 22/32 é próximo passo | Seção posterior apresenta nova execução 22/32 | Estado de validação fica difícil de distinguir do histórico |
| Comentário diz cooldown em memória | Router usa Redis opcional/fallback | Diagnóstico de reset e múltiplas instâncias fica incorreto |

Exemplo matemático: com mínima 8, `d12+2` acerta em 7/12 = 58,3%; `d14` acerta em 7/14 = 50%. A diferença é de regra, não de estilo da documentação.

**Correção:** resumo atual único, histórico claramente marcado e exemplos de probabilidade extraídos de contratos testados. **Aceite:** uma pessoa consegue instalar, explicar as regras e identificar pendências sem reconciliar checkpoints contraditórios.

## 8. Avaliação de economia e desenho do jogo

Estes quatro pontos são **decisões e riscos de produto**, não quatro bugs adicionais nem prova de inflação observada.

### D01 — Emissão salarial depende da duração e da gestão da temporada

`src/config/clubEconomy.ts:7–35` soma **R$ 685.000 por semana em tetos base**: 2×60 mil + 5×45 mil + 8×30 mil + 5×20 mil. A emissão efetiva depende dos contratos; bônus de teto podem alterar esse envelope. Com tetos base preenchidos, 12 semanas corresponderiam a R$ 8,22 milhões emitidos. É cenário aritmético, não saldo observado.

A folha não exige atividade recente de jogo e o encerramento depende de gestão. Isso pode concentrar renda em quem ocupa contratos, inclusive sem participação recente. A escolha já foi aprovada no projeto; não é falha de implementação por discordância do auditor. Falta demonstrar equilíbrio com dados de emissão, gastos, distribuição de riqueza, atividade e duração de temporada.

### D02 — Revenda de 1% cria uma saída muito cara para decisões ruins

`src/config/economy.ts:45–50` compra e vende com spread de aproximadamente 99%. Carta de compra R$ 200.000 rende R$ 2.000 na venda. É um sumidouro monetário deliberado, mas torna troca de estratégia cara e reduz utilidade econômica das repetidas. Com saldo inicial de R$ 10.000, um pack ouro de R$ 10.000 consome toda a entrada; isso é um risco de onboarding a medir.

Não foi calculado retorno esperado dos packs: faltam distribuição real de overall por raridade, catálogo de produção, coleção do jogador e frequência de repetidas. Pesos de raridade sozinhos não bastam para dizer que determinado pack é vantajoso ou fraudulento.

### D03 — Universo global limita expansão entre comunidades

Carteiras/fichas são identificadas por usuário, clubes têm identidade global e há configurações de cargos ligadas a uma guild. A regra de 20 clubes × 7 humanos limita a **140 vagas de humanos nesses clubes**, sem contar atividades fora deles. Isso não é limite técnico de 140 usuários no bot.

Se a intenção é uma comunidade única, o escopo pode ser correto. Se a intenção é instalar mundos independentes em vários servidores, falta isolamento por guild/temporada nas entidades correspondentes. Crescer em servidores não é o mesmo que aumentar apenas RAM.

### D04 — Duas engines entregam profundidades diferentes

O match de cartas reduz força principalmente a `totalSkill` e escolha probabilística de lances; as posições não equivalem às decisões táticas da engine RP. Isso pode frustrar quem espera que montar uma escalação produza diferenças táticas detalhadas. É simplificação de produto, não defeito técnico automático.

Já o RP oferece decisões e oposição humana, mas o tempo de reação, a espera por clique e a dependência de staff em certos encerramentos impõem latência social além da computacional. Resolver o pool não torna um jogo aguardando pessoa automaticamente rápido. As métricas devem distinguir partida esperando pessoa de partida travada por software.

## 9. O que a evidência permite dizer sobre escala

O histórico em `docs/auditoria-beta/correcoes.md:152–159` relata, em Windows sem limite de CPU e Neon remoto:

| Ensaio histórico | Ack p50/p95/p99 | Ack acima de 3 s | Erros |
| --- | --- | ---: | ---: |
| 22 usuários, 15 minutos | 173 / 341 / 587 ms | 0 | 0 |
| 32 usuários | 217 / 1.455 / 2.044 ms | 1 | 14 |

Esses resultados são evidência histórica registrada, não um novo benchmark nem um limite universal. O próprio registro aponta pool/latência como hipótese, com CPU baixa, e pede repetição controlada. “1 GB suporta X usuários” não é uma conclusão válida: mix de comandos, partidas simultâneas, imagens, pool, latência, histórico e ritmo de ações importam.

As barreiras encontradas aparecem em camadas:

1. Confirmação aguarda banco e pode vencer antes de executar o comando.
2. Consultas crescem com partidas/histórico em vez de buscar só os dados relevantes.
3. Workers sequenciais propagam atraso e falha entre trabalhos independentes.
4. Renderização ocupa o event loop e filas aceitam mais trabalho do que conseguem escoar.
5. Mais instâncias exigem coordenação de estado, sessão, jobs e conexões.

## 10. Correções prioritárias e critérios de liberação

| Ordem | Entrega | Critério verificável |
| --- | --- | --- |
| 1 | Integridade de escalação, collectors, rolagens e sorteio | Concorrência não restaura cartas vendidas, não consome ação duas vezes e não troca sorteio por retry |
| 2 | Confirmação antecipada e isolamento dos workers | Banco lento não vence o prazo de confirmação; um jogo inválido não interrompe os demais |
| 3 | Entregas atômicas, reconciliação e falhas definitivas | Reinício/timeout não perde evento nem deixa envio ambíguo sem recuperação |
| 4 | Consultas seletivas, transações curtas e filas limitadas | Trabalho e memória por solicitação têm limites; Discord lento não ocupa transação |
| 5 | Contratos de regra, validação de dados e reparo financeiro | Sem habilidade sem efeito, estados inválidos no motor ou salários devidos abandonados |
| 6 | Integração, carga e operação | Ensaios repetíveis com banco descartável, falhas injetadas, restauração, métricas e alertas |

Para avaliar capacidade, usar ambiente representativo e aumentar separadamente usuários ativos, partidas, consultas de histórico e imagens. Medir ack p95/p99, erros por causa, espera de pool, duração/retries de transação, idade de jobs, lag do event loop, RSS/heap e recuperação após restart. Metas de negócio devem ser definidas antes do ensaio; não escolher o limite depois de ver qual número passou.

## 11. Limites da crítica e pontos preservados

A auditoria não encontrou evidência suficiente para declarar duplicação arbitrária de dinheiro nos caminhos normais de compra/venda, nem para afirmar bypass geral de admin. Carteira/ledger transacionais, idempotência de folha, CAS de partidas, proteção de imagens remotas, limites e recuperação já presentes em algumas filas são proteções reais. Os achados se concentram nas fronteiras que essas proteções não cobrem.

Também não é correto condenar o projeto apenas por ser single-package, usar Node, Prisma ou JSON. O problema é a combinação concreta de atualizações não atômicas, esperas antes da confirmação, jobs sem isolamento e consultas sem limite adequado.

**Decisão recomendada:** manter desenvolvimento e uso controlado, priorizar os P1 e fechar os critérios acima antes de ampliar o beta ou anunciar capacidade. Não há base técnica nesta auditoria para recomendar abandonar o projeto; há base para rejeitar a afirmação de que ele já está pronto para escalar com segurança operacional.

## Referências externas

- **S1 — Discord, Receiving and Responding to Interactions:** prazo de resposta inicial de 3 s e validade do token. <https://github.com/discord/discord-api-docs/blob/main/developers/interactions/receiving-and-responding.mdx>
- **S2 — Prisma ORM v6, Connection pool:** pool, fila e limites de espera. <https://www.prisma.io/docs/orm/v6/prisma-client/setup-and-configuration/databases-connections/connection-pool>

As demais evidências são arquivos do commit indicado, reproduções locais e registros históricos identificados. Linhas referem-se ao código de produção desse commit; podem mudar quando as correções forem aplicadas.
