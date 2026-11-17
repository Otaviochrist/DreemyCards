# Pacote cirúrgico de abertura do Beta

## Estado de continuidade

- Escopo autorizado: A01, A02, A22 → A05, A06, A20 → A16, A24 → integração das regressões e check completo.
- Diretrizes unificadas publicadas na `main`: `15e0c5bcc14fabd29399c9c59046baca890d5c23`.
- Mensagem: `docs: unifica regras de arquitetura, TDD e SRE com ativação automática`.
- Esse commit contém somente `AGENTS.md`, `CLAUDE.md` e `.cursor/rules/dreemy-engineering.mdc`. Conteúdos remoto/local conferidos; os dois Markdown são idênticos e o Cursor acrescenta apenas o frontmatter `alwaysApply: true`.
- Antes da publicação, `npm run check` aprovou typecheck, lint e 749 testes em 73 suítes. A execução com marcador de saída confirmou `DREEMY_CHECK_EXIT_CODE=0` sem `--forceExit`.
- Git local: `.git` não permite escrita; `git fetch` falhou ao gravar `FETCH_HEAD`. A publicação foi feita pela integração GitHub, com parent conhecido e atualização da ref `main` condicionada ao SHA esperado, sem force push.
- A branch local continua em `ffd4374`; não confundir esse HEAD com o remoto já atualizado. Na próxima publicação, verificar novamente a `main` e usar seu HEAD atual como parent.
- Grupo 1: Green/Refactor autorizado pelo usuário após revisão dos 15 testes Red.

## Especificação do grupo 1 — A01, A02, A22

**Schema:** nenhuma mudança em `schema.prisma`; sem migrations, seeds ou acesso ao banco real.

**A01 — escalação:** mover leitura/validação/gravação para serviço, reutilizando `financialTransaction`. O handler deve confirmar a interação, validar entrada e montar resposta; autocomplete também delega consulta ao serviço. `/position auto`, seleção manual e reset de posição não podem regravar cartas removidas em uma venda concorrente. Os estados persistidos continuam sendo elenco e escalação; uma escrita só pode concluir a partir da posse válida na mesma transação. Falha antes do commit não deixa mudança parcial. Conflito repete leitura e validação; carta removida não reaparece. Nenhuma operação Discord/Canvas/Redis dentro da transação.

**A02 — collector:** os estados em memória continuam livre/ocupado. Só o callback que adquiriu a trava pode liberá-la. Clique rejeitado não libera lock alheio; erro do dono libera o lock para tentativa posterior. Usuários não autorizados ou bloqueados não executam a ação. Não ampliar para A03/A04 neste pacote.

**A22 — aleatoriedade:** repetir uma transação deve reproduzir a sequência aleatória daquela ação, incluindo os sorteios anteriores à amostra quando houver `skip`. A amostra inicial não pode ser substituída por outro `Math.random()` no retry. Sorteios posteriores continuam independentes dentro da sequência. Erro definitivo propaga sem retry nem vazamento de contexto para outra ação. Reutilizar o wrapper transacional e o contexto existentes, sem criar um segundo mecanismo concorrente de retry.

## Evidência Red do grupo 1

Testes em `src/_tests/beta/`, incorporados aos roots do Jest e à configuração TypeScript de testes. O build de produção exclui esse diretório.

| Arquivo | Cobertura | Red observado |
| --- | --- | --- |
| `position.test.ts` | R12; auto/set/reset × venda concorrente; transação serializável; posse; posição; erro de gravação | 4 falhas esperadas, 3 passam |
| `collector.test.ts` | R01; três cliques; recuperação após erro; autorização; blacklist | 1 falha esperada, 3 passam |
| `roll-random.test.ts` | R10; retry com skip 0 e 2; dados subsequentes; erro definitivo e limpeza de contexto | 2 falhas esperadas, 2 passam |

Resultado final da rodada Red: **15 testes, 7 falhas de comportamento esperadas e 8 aprovados**; saída 1. Typecheck e lint dos arquivos novos aprovam. Nenhuma falha da rodada final é erro de compilação ou de fixture.

Os testes usam classes reais de Discord/Prisma com I/O substituído. A concorrência do banco é simulada com versão e P2034; isso não é validação de isolamento contra PostgreSQL real. Não foi usado `any` ou cast inseguro nos arquivos novos, e todos têm menos de 300 linhas. As instâncias e collectors são encerrados no teardown.

Evidência: `docs/auditoria-beta/pacote-cirurgico-red-grupo1.json`.

```powershell
node ./node_modules/jest/bin/jest.js --runInBand --runTestsByPath src/_tests/beta/position.test.ts src/_tests/beta/collector.test.ts src/_tests/beta/roll-random.test.ts --json --outputFile=docs/auditoria-beta/pacote-cirurgico-red-grupo1.json
```

## Implementação do grupo 1

- A01: `services/lineupService.ts` concentra leitura, validação de posse/posição e gravação dentro de `financialTransaction` serializável com retry. `/position` e o editor manual de `/time` usam o mesmo serviço. O JSON de escalação fornece IDs validados; as cartas vêm do catálogo e do elenco atual. Canvas foi extraído do handler para `ui/teamPanel.ts`; toda renderização ocorre após encerrar a transação.
- A02: o callback só libera `busy` se adquiriu a trava. A tipagem dos collectors usa o mapa oficial do Discord e a coleção readonly de encerramento, sem casts. Confirmação dos collectors adiáveis precede a consulta à blacklist; a exceção `skipDefer` para modais permanece.
- A22: contexto aleatório existente extraído para `functions/randomSequence.ts`. O wrapper de transação preserva a sequência e reinicia seu cursor por tentativa; somente o commit avança o contexto externo. A API pública do RP permanece compatível.
- Os três arquivos com os 15 testes aprovados no Red permanecem byte a byte iguais. Nenhuma asserção foi apagada ou afrouxada.
- Arquivos novos/alterados de produção: no máximo 247 linhas, sem `any` explícito nem casts de tipo inseguros; validação estática pela AST e typecheck estrito.
- Portão Green: `npm run check` aprovou typecheck, lint e **764 testes em 76 suítes**, com marcador `DREEMY_CHECK_EXIT_CODE=0`, sem `--forceExit` nem aviso de handles abertos. Os 15 testes do grupo 1 passaram dentro dessa suíte.
- Publicação: commit atômico do grupo 1 sobre `15e0c5b`, condicionado ao SHA esperado da `main`. A próxima etapa é somente Red do grupo 2; Green depende de nova revisão do usuário.

## Grupo 2 — A05, A06, A20 (feito em 2026-11-17)

- Red: escrito em 13/11 no commit `2947e6d` da `fix/beta-blockers` (só local até então) e reconferido em 17/11 sobre a `main` `3523662`: 22 testes, 17 falhas esperadas, 5 aprovados (`docs/auditoria-beta/pacote-cirurgico-red-grupo2.json`). Arquivos de teste trazidos sem alteração para a branch `fix/beta-grupo2`. Red aprovado pelo dono em 17/11.
- Decisão do dono: confirmação **por adesão** (opt-in) no router, em vez de confirmar tudo, porque muitos handlers chamam `reply`/`deferReply`/`update`/`showModal` por conta própria.
- A05: `controllers/interactionAck.ts` (`ackSlash` por `Command.ack`; `ackComponent` por lista de prefixos de botão). `/position` declara `ack` efêmero; único prefixo: `rp:overview:`. A blacklist passou para um único método do router; a falha na consulta é logada com `describe()` e o jogador recebe `MESSAGES.generic`. `handleOverview` só confirma se ainda não confirmou e perdeu a consulta duplicada à blacklist.
- A06: `competitions/runtime.ts` com `try/catch` por partida e por lobby; `drainOutbox` sempre ao fim do ciclo; `readyDeadline!` trocado por guarda.
- A20: `resetCooldown` assíncrono delega para `resetRateLimit` (mesma chave do router no Redis e na memória); `consumeCooldown` removido; `/match` e `/time` aguardam o reset. `tests/security.test.ts` adaptado sem afrouxar garantias.
- Execução: roteiro `plan/beta-grupos-2-4-roteiro-2026-11-17.md`; código pelo Sonnet, revisão e documentação pelo Opus. Asserções do Red intactas; sem `any`, cast ou `!` novos; `matchCommand.ts` continua com 305 linhas (não cresceu).
- Portão: `npm run check` com saída 0, 789 testes em 79 suítes. Não testado ao vivo; não implantado.

## Grupo 3 — tabela assíncrona e A24 (feito em 2026-11-17)

- Especificação e Red aprovados pelo dono em 17/11 (decisões: módulo único de fila/cache; ocultar `cavarFalta`/`cavador_falta` sem reembolso; divisão de `fichaCommand.ts`/`sheetUi.ts` adiada para o item 4.5 da dívida, valendo a decisão mais recente de 16/11).
- Red: 21 testes (`render-cache`, `competition-table`, `hidden-choices`), 18 falhas esperadas, 3 aprovados (`docs/auditoria-beta/pacote-cirurgico-red-grupo3.json`).
- Green: `ui/renderCache.ts` (74 linhas); `roundPoster.ts` 471 → 443 linhas; `competitionTable.ts` com `encode("png")` e cache; `SELECTABLE_RP_ATTRS`/`SELECTABLE_SKILL_IDS` em `config/rp.ts`; `fichaCommand.ts`, `sheetUi.ts`, `promise.ts` e `nationality.ts` sem linhas a mais. Nenhum teste antigo ajustado.
- Portão: `npm run check` com saída 0, 810 testes em 82 suítes. Não testado ao vivo; não implantado.

## Grupo 4 — reproduções na suíte (feito em 2026-11-17)

- Decisões do dono: reproduções já corrigidas (R01, R03, R04, R06, R10, R12) não são duplicadas, ganham a tabela Rxx → teste do pacote; as oito não corrigidas (R02, R05, R07, R08, R09, R11, R13, R14) entram no `npm run check` como "[defeito conhecido]" em `src/_tests/beta/known-defects/`, por domínio.
- Só testes e documentação. Os oito passam (o defeito continua). o render.cjs da auditoria ficou de fora: a tabela agora tem cache e fila, e a medição perdeu o sentido.
- Portão: `npm run check` com saída 0. Não testado ao vivo; não implantado.

## Grupos seguintes, preservando a ordem solicitada

1. ~~Grupo 2~~ feito (seção acima). Texto original: confirmação antes do I/O nos fluxos adiáveis, preservando abertura de modal e blacklist; isolamento por partida/lobby; cooldown compartilhado pelo router e reset. Red antes de Green e nova aprovação conforme a regra vigente.
2. Grupo 3: codificação assíncrona da tabela, fila e cache com limite/expiração reutilizando ou extraindo a abstração existente; ocultar `cavarFalta` e `cavador_falta` nas escolhas, sem apagar dados históricos. `fichaCommand.ts` tem 821 linhas e `sheetUi.ts` 513; dividir responsabilidades para respeitar 300 linhas antes de alterar esses módulos.
3. Grupo 4: inverter/integrar R01, R03, R04, R06, R10 e R12 no harness da auditoria e na suíte principal; dividir o harness atual de 362 linhas ao modificá-lo; garantir que casos fora do pacote continuem explicitamente classificados como reproduções de defeitos não corrigidos.
4. Rodar `npm run check` completo e conferir saída natural 0 antes de publicar as correções na `main`; um commit atômico por grupo. Não usar `--forceExit` para ocultar recursos abertos.

Não corrigir os demais achados da auditoria, recalibrar economia, mudar regras de drible, criar migrations, executar deploy do bot ou alterar dados de produção neste pacote.
