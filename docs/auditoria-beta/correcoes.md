# Correções dos bloqueantes do beta — andamento

Registro de continuidade para quem assumir o trabalho (pessoa ou IA). Atualize este arquivo a cada commit da branch.

- **Branch:** `fix/beta-blockers`, criada a partir de `main` depois de trazer `e10f4b3`. Nada foi enviado ao remoto (`push`) nem implantado.
- **Origem:** achados de [relatorio.md](relatorio.md), ordem definida em [prioridades.md](prioridades.md).
- **Regras para o código:** seção "Regras de confiabilidade (SRE)" do `AGENTS.md`.
- **Ordem combinada com o dono:** A-03 → A-02 → A-01 → A-05, um commit por achado.

## Situação

| Achado | Situação | Commit | O que foi feito |
| --- | --- | --- | --- |
| A-03 Memória | Feito no repositório | `ab76909` | `squarecloud.app` com `MEMORY=1024` |
| A-02 Fila de avisos | Feito, falta validar em PostgreSQL real | `39f2142` | Contador de tentativas, espera crescente e descarte em `src/competitions/outbox.ts` |
| A-01 Blacklist | Feito, falta validar em PostgreSQL real | ver `git log` | Tabela `dreemysecurity_blacklist` por Discord ID |
| A-05 Pôster da rodada | **Pendente** | — | — |

## O que ainda falta

1. **A-05:** tirar a renderização do pôster da rodada do event loop (cache com TTL e limite, e `worker_threads` se o render passar de 100 ms). Detalhes do achado em `relatorio.md`.
2. **Novo ensaio de carga:** repetir o ensaio de 15 minutos com o pôster no perfil, a 22 e a 32 usuários. Sem isso, o limite de 22 usuários continua sendo estimativa (`capacidade.md`). Os scripts estão em `evidencias/scripts-audit-beta.tar.gz`.
3. **Validação em PostgreSQL real** de A-02 e A-01. Os testes atuais usam banco simulado em memória. Os reprodutores da auditoria são `delivery.ts` (D1.3) e `authz.ts` (A2.3), no mesmo pacote de scripts.
4. **Ativação em produção**, na ordem: `npm run prisma:push` → `npm run build` → reiniciar. Não exige `npm run deploy`. Conferir no painel do host que a instância usa 1 GB.
5. **Demais achados** (A-04 e os de severidade média e baixa): fora desta branch; seguem a ordem de `prioridades.md`.

## Mudanças de schema desta branch

Todas exigem `npm run prisma:push` antes do build. São aditivas; nenhuma apaga dado.

- `dreemycompetitions_outbox`: colunas `attempts`, `nextAttemptAt`, `lastError`; índice `[status, nextAttemptAt]`.
- `dreemysecurity_blacklist`: tabela nova.

## Decisões tomadas

- **A-02, permissão perdida é definitiva.** Bot sem acesso ou permissão no canal descarta os avisos pendentes do canal, como a auditoria recomendou. As linhas ficam como `failed` com `lastError` e podem ser reenfileiradas à mão (`status = 'pending'`, `attempts = 0`, `nextAttemptAt = now()`).
- **A-01, tabela própria em vez de linha mínima em `dreemycards_users`.** Criar uma linha de usuário de cartas para quem só joga RP faria o bot tratá-lo como alguém com time registrado. A tabela nova é a única fonte de leitura; o campo `dreemycards_users.blacklist` continua sendo atualizado para quem tem time, e os bloqueios antigos são copiados na inicialização (`importLegacyBlacklist`).

## Limites conhecidos

- A blacklist bloqueia interações. Não encerra contrato nem suspende salário de quem já está em um clube; a folha roda pelo agendador. Se isso for desejado, é uma regra nova a decidir com o dono.
- `isUserBlacklisted` consulta o banco a cada interação, sem cache, para o bloqueio valer na hora.
