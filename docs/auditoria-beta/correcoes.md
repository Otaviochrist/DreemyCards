# Correções dos bloqueantes do beta — andamento

Registro de continuidade para quem assumir o trabalho (pessoa ou IA). Atualize este arquivo a cada commit da branch.

- **Branch:** `fix/beta-blockers`, criada a partir de `main` depois de trazer `e10f4b3`. Nada foi enviado ao remoto (`push`) nem implantado.
- **Origem:** achados de [relatorio.md](relatorio.md), ordem definida em [prioridades.md](prioridades.md).
- **Regras para o código:** seção "Regras de confiabilidade (SRE)" do `AGENTS.md`.
- **Ordem combinada com o dono:** A-03 → A-02 → A-01 → A-05, um commit por achado. Os quatro estão commitados.
- **Verificação local em 12/11/2026 (Node 24):** typecheck, lint e 699 testes em 70 suítes aprovados.

## Situação

| Achado | Situação | Commit | O que foi feito |
| --- | --- | --- | --- |
| A-03 Memória | Feito no repositório | `ab76909` | `squarecloud.app` com `MEMORY=1024` |
| A-02 Fila de avisos | Feito, falta validar em PostgreSQL real | `39f2142` | Contador de tentativas, espera crescente e descarte em `src/competitions/outbox.ts` |
| A-01 Blacklist | Feito, falta validar em PostgreSQL real | `014bd51` | Tabela `dreemysecurity_blacklist` por Discord ID |
| A-05 Pôster da rodada | Feito, falta o novo ensaio de carga | ver `git log` | Cache, fila de renderização e codificação fora do event loop em `src/ui/roundPoster.ts` |

## O que ainda falta

1. **Novo ensaio de carga (próximo passo):** repetir o ensaio de 15 minutos com o pôster no perfil, a 22 e a 32 usuários. Sem isso, o limite de 22 usuários continua sendo estimativa (`capacidade.md`). Os scripts estão em `evidencias/scripts-audit-beta.tar.gz`.
2. **Validação em PostgreSQL real** de A-02 e A-01. Os testes atuais usam banco simulado em memória. Os reprodutores da auditoria são `delivery.ts` (D1.3) e `authz.ts` (A2.3), no mesmo pacote de scripts.
3. **Ativação em produção**, na ordem: `npm run prisma:push` → `npm run build` → reiniciar. Não exige `npm run deploy`. Conferir no painel do host que a instância usa 1 GB.
4. **Conferência visual no Discord** do pôster da rodada, que passou de PNG para JPEG.
5. **Demais achados** (A-04 e os de severidade média e baixa): fora desta branch; seguem a ordem de `prioridades.md`.
6. **Outras imagens ainda com `toBuffer` síncrono:** `src/ui/competitionTable.ts:170` e `src/ui/overviewRenderer.ts:290`. Não foram apontadas como gargalo pela auditoria e não foram alteradas; a troca por `canvas.encode` é direta se a medição pedir.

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
