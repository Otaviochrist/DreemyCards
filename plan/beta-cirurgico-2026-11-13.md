# Pacote cirúrgico de abertura do Beta

## Estado de continuidade

- Escopo autorizado: A01, A02, A22 → A05, A06, A20 → A16, A24 → integração das regressões e check completo.
- Diretrizes unificadas publicadas na `main`: `15e0c5bcc14fabd29399c9c59046baca890d5c23`.
- Mensagem: `docs: unifica regras de arquitetura, TDD e SRE com ativação automática`.
- Esse commit contém somente `AGENTS.md`, `CLAUDE.md` e `.cursor/rules/dreemy-engineering.mdc`. Conteúdos remoto/local conferidos; os dois Markdown são idênticos e o Cursor acrescenta apenas o frontmatter `alwaysApply: true`.
- Antes da publicação, `npm run check` aprovou typecheck, lint e 749 testes em 73 suítes. A execução com marcador de saída confirmou `DREEMY_CHECK_EXIT_CODE=0` sem `--forceExit`.
- Git local: `.git` não permite escrita; `git fetch` falhou ao gravar `FETCH_HEAD`. A publicação foi feita pela integração GitHub, com parent conhecido e atualização da ref `main` condicionada ao SHA esperado, sem force push.
- A branch local continua em `ffd4374`; não confundir esse HEAD com o remoto já atualizado. Na próxima publicação, verificar novamente a `main` e usar seu HEAD atual como parent.
- Grupo 1: Green/Refactor concluído e publicado na `main` em `8b0fdc09a4e4baf6244eba7912e7f6b82eb9f2d0`, após revisão dos 15 testes Red e check verde. Ref remota conferida após a publicação.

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

## Grupos seguintes, preservando a ordem solicitada

### Grupo 2 — especificação e Red para revisão

**Schema:** nenhuma alteração. Sem acesso a PostgreSQL/Redis/Discord reais nos testes.

**A05 — interação:** estados inicial → confirmação adiada → autorização → execução ou aviso seguro. A confirmação deve terminar antes de iniciar blacklist/Redis nos caminhos adiáveis. Um bloqueio ou erro de consulta não executa o handler; componente já confirmado recebe aviso privado sem sobrescrever o painel. Abertura de modal mantém `showModal` como resposta inicial e continua passando pela blacklist. IDs de collectors locais permanecem fora da confirmação do router. Na fase Green, preservar visibilidade das respostas e evitar confirmação duplicada nos handlers existentes.

**A06 — worker:** manter as transições atuais (`live` evolui pelo motor; lobby vencido retorna a `scheduled`). Isolar erro de leitura/recuperação/avanço por partida e erro de atualização/enfileiramento por lobby; seguir para o próximo registro e drenar a outbox. Manter a trava do ciclo e liberá-la após erro. Não incluir o problema separado de atomicidade lobby/outbox nem paginação dos 100 registros neste grupo.

**A20 — cooldown:** uma única API deve consumir e limpar a mesma chave por ação/usuário. Redis indisponível/connecting usa o fallback existente; falha de DEL não pode rejeitar a liberação local. Preservar a janela e o isolamento entre usuários/comandos, sem criar outro cache. A chamada de reset deve ser aguardada quando passar a ser assíncrona.

| Teste novo em `src/_tests/beta/` | Cobertura | Red |
| --- | --- | --- |
| `router-ack.test.ts` | R03; ordem ACK/blacklist; bloqueio de slash e componente; erro seguro; modal; IDs locais | 5 falham, 3 passam |
| `competition-runtime.test.ts` | R04; falhas em leitura/recovery/advance; lobby/update/outbox; fluxo normal; não sobreposição e recuperação do ciclo | 6 falham, 1 passa |
| `cooldown.test.ts` | R06; memória/Redis; conexão pendente; fallback por erro; isolamento; DEL com falha; borda de expiração | 6 falham, 1 passa |

Resultado: **22 testes, 17 falhas de comportamento esperadas e 5 aprovados**, saída 1. Fixtures completas e tipadas em `competition-fixtures.ts`; Discord/Prisma reais com I/O substituído, Redis simulado e timers encerrados. Nenhum `any`/cast inseguro nos arquivos novos; maior arquivo com 157 linhas.

Validação do Red: `npm run typecheck` e lint dos quatro arquivos novos aprovados com saída 0. As falhas do Jest são as asserções dos defeitos, sem erro de compilação ou de inicialização de suíte.

Evidência: `docs/auditoria-beta/pacote-cirurgico-red-grupo2.json`. O Red permanece local e não integra o commit verde da `main`. Nenhum arquivo de produção do grupo 2 foi alterado.

```powershell
node ./node_modules/jest/bin/jest.js --runInBand --runTestsByPath src/_tests/beta/router-ack.test.ts src/_tests/beta/competition-runtime.test.ts src/_tests/beta/cooldown.test.ts --json --outputFile=docs/auditoria-beta/pacote-cirurgico-red-grupo2.json
```

**Parada solicitada:** aguardar revisão/aprovação do usuário antes de Green/Refactor do grupo 2. A suíte local agora contém as falhas esperadas do Red; o check completo verde de 764 testes corresponde ao commit do grupo 1 já publicado.

### Continuidade após aprovação

1. Grupo 2: confirmação antes do I/O nos fluxos adiáveis, preservando abertura de modal e blacklist; isolamento por partida/lobby; cooldown compartilhado pelo router e reset. Red antes de Green e nova aprovação conforme a regra vigente.
2. Grupo 3: codificação assíncrona da tabela, fila e cache com limite/expiração reutilizando ou extraindo a abstração existente; ocultar `cavarFalta` e `cavador_falta` nas escolhas, sem apagar dados históricos. `fichaCommand.ts` tem 821 linhas e `sheetUi.ts` 513; dividir responsabilidades para respeitar 300 linhas antes de alterar esses módulos.
3. Grupo 4: inverter/integrar R01, R03, R04, R06, R10 e R12 no harness da auditoria e na suíte principal; dividir o harness atual de 362 linhas ao modificá-lo; garantir que casos fora do pacote continuem explicitamente classificados como reproduções de defeitos não corrigidos.
4. Rodar `npm run check` completo e conferir saída natural 0 antes de publicar as correções na `main`; um commit atômico por grupo. Não usar `--forceExit` para ocultar recursos abertos.

Não corrigir os demais achados da auditoria, recalibrar economia, mudar regras de drible, criar migrations, executar deploy do bot ou alterar dados de produção neste pacote.
