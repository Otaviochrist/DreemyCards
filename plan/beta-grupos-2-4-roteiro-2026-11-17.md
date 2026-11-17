# Roteiro de execução — pacote cirúrgico do beta, grupos 2 a 4

> Escrito em 2026-11-17 pelo orquestrador (Opus) para o modelo executor. Leia antes: `AGENTS.md` (regras de engenharia + regras específicas) e `plan/beta-cirurgico-2026-11-13.md` (escopo aprovado). Este arquivo diz **como** executar; o escopo continua sendo o do plano de 13/11.
> Branch de trabalho: `fix/beta-grupo2`, criada a partir da `main` em `3523662`. A branch antiga `fix/beta-blockers` (commit `2947e6d` "a") só é fonte de arquivos: está baseada em `ffd4374`, desatualizada, **não mesclar**.

## 0. Regras que o executor não pode quebrar

1. **Nunca editar, apagar, comentar ou afrouxar** asserções em `src/_tests/beta/*.test.ts`. Se um teste parecer errado, pare e reporte ao orquestrador.
2. Zero `any`, zero `as Tipo` / `as unknown as Tipo` em código novo ou alterado (o `as const` é permitido). Campos `Json` do Prisma: leitores de `competitions/json.ts` / `rp/stateJson.ts`; escrita com `json()`.
3. Arquivo alterado não pode passar de 300 linhas. Se já passa (ex.: `matchCommand.ts` com 305), só são permitidas mudanças que **não acrescentam linhas**; acrescentar exige dividir antes.
4. Handlers não ganham Prisma, regra de economia nem Canvas. Nenhuma `$transaction` aberta durante Discord/Redis/Canvas.
5. Erro ao jogador: só mensagem segura (`MESSAGES.*`, `userErrorText`); detalhe técnico vai para `console.error`.
6. Sem schema, migrations, deploy, `prisma:push` nem acesso a banco real ou produção.
7. Portão de cada grupo: `npm run check` com saída 0, sem `--forceExit` e sem aviso de handle aberto. Não rodar `prettier --write` (CRLF é falso positivo; ver `AGENTS.md`, regra 9).
8. **Não commitar nem dar push.** O orquestrador revisa o diff e commita (um commit por grupo).
9. Documentação acompanha (tabela "Manter a documentação atualizada" do `AGENTS.md`); `npm run docs:check` faz parte do `check`.

## 1. Grupo 2 — A05, A06, A20 (Red pronto, Green depende da aprovação do dono)

### Estado do Red (conferido em 2026-11-17 sobre a `main` atual)

Os arquivos vieram de `fix/beta-blockers` sem alteração: `src/_tests/beta/router-ack.test.ts`, `competition-runtime.test.ts`, `cooldown.test.ts` e `competition-fixtures.ts`. Resultado: **22 testes, 17 falham por comportamento, 5 passam**; sem erro de compilação. Evidência: `docs/auditoria-beta/pacote-cirurgico-red-grupo2.json`.

Os 5 que já passam e **devem continuar passando**: modal preserva `showModal`; blacklist impede abrir modal; IDs de collector local intocados; partida ausente ignorada com fluxo normal; janela do cooldown sem reset.

### Passo 2.1 — A20 cooldown (menor risco, fazer primeiro)

Arquivos: `src/security/rateLimit.ts`, `src/commands/economy/matchCommand.ts`, `src/commands/utils/teamCommand.ts`, `tests/security.test.ts`.

Defeito: o router consome o cooldown por `checkRateLimit` (`rateLimit.redis.ts`, Redis ou memória `ratelimit:<ação>:<usuário>`), mas `/match` e `/time` liberam com `resetCooldown` de `rateLimit.ts`, que limpa **outro** mapa em memória. O reset não tem efeito.

Implementação:
- `rateLimit.ts`: `resetCooldown(action, userId): Promise<void>` passa a delegar para `resetRateLimit` de `rateLimit.redis.ts`, que já faz DEL com tolerância a falha e limpa a memória. Sem outro cache.
- Remover `consumeCooldown` e o mapa `lastUse` se não houver uso em `src/` (hoje só `tests/security.test.ts` usa). Ajustar esse teste antigo para a API única **sem afrouxar o que ele garante** (isolamento por usuário/comando e janela). Se o ajuste exigir enfraquecer uma asserção, pare e reporte.
- `matchCommand.ts:125` e `teamCommand.ts:47`: `await resetCooldown(...)`. Mesma linha, sem linhas novas.
- Conferir o `resetRateLimit` contra os testes: com Redis `connecting` ou com disjuntor aberto não chama DEL; com DEL falhando resolve `undefined` e limpa a memória.

Aceite: os 7 testes de `cooldown.test.ts` passam; `tests/security.test.ts` verde.

### Passo 2.2 — A06 worker de competições

Arquivo: `src/competitions/runtime.ts` (55 linhas).

Implementação:
- Envolver o processamento de **cada partida** (`findUnique` → `recoverCompetitionDefense` → `advanceCompetition`) em `try/catch` próprio, com `console.error` contendo o `fixture.uuid` e a mensagem do erro; seguir para a próxima.
- Envolver **cada lobby** (`updateMany` → `findUniqueOrThrow` → `outbox.upsert`) da mesma forma.
- `drainOutbox` continua rodando ao final do ciclo, mesmo depois de falhas por registro. A falha de `findMany` (a lista inteira) continua indo para o catch do ciclo.
- Manter a trava `busy` com `finally`; manter `take: 100`; não mexer em atomicidade lobby/outbox nem paginação (fora do escopo).
- Trocar `fixture.readyDeadline!` por guarda explícita (o filtro `lt` já garante; usar `if (!fixture.readyDeadline) continue`), sem `!` novo.

Aceite: os 7 testes de `competition-runtime.test.ts` passam; `tests/` de competições continuam verdes.

### Passo 2.3 — A05 confirmação antes do I/O no router (maior risco)

Arquivos: `src/events/interactionCreate.ts` (245 linhas, cuidado com o limite), `src/controllers/commandStructure.ts`, `src/commands/utils/positionCommand.ts`, `src/rp/overviewUi.ts`.

**Decisão de desenho (aprovada pelo dono em 2026-11-17, junto com o Red do Grupo 2 e o Sonnet como executor): confirmação por adesão (opt-in).** Hoje muitos handlers roteados chamam `deferReply`, `reply`, `update` ou `showModal` por conta própria. Confirmar tudo no router quebraria esses handlers (`InteractionAlreadyReplied`). Por isso o router só confirma o que estiver declarado como adiável.

- Slash: `Command` ganha um campo opcional e somente leitura, por exemplo `readonly ack?: { ephemeral: boolean }`. Se estiver definido, o router faz `deferReply` (efêmero conforme o campo) **antes** de `isUserBlacklisted`, do comando inexistente e do rate limit. Sem o campo, o comportamento atual se mantém. `PositionCommand` declara `{ ephemeral: true }` (o `handleExecution` já tem a guarda `!deferred && !replied`).
- Componentes: uma lista única no router dos prefixos adiáveis por `deferUpdate`. Inicialmente só `OVERVIEW_PREFIX` (botão). Confirmar **depois** do filtro `routed` (IDs locais continuam fora) e **antes** de `isUserBlacklisted`. Modais e `register:open` ficam fora (a confirmação deles é o `showModal`).
- `overviewUi.ts`: `handleOverview` passa a confirmar só se ainda não confirmou (`if (!i.deferred && !i.replied) await i.deferUpdate()`). A consulta duplicada à blacklist dentro dele pode sair, porque o router já a faz. Se sair, rodar os testes de overview existentes.
- Blacklist, erro de consulta e cooldown negados depois da confirmação continuam passando por `safeReplyError`: componente → `followUp` efêmero, sem editar o painel; slash → `editReply` com `MESSAGES.blacklisted`. Erro de consulta: log `console.error(texto, describe(interaction), error)` (o teste exige esse formato de 3 argumentos) e mensagem genérica.
- Ordem de comando com `ack`: confirmar → blacklist → comando existe → rate limit → `chooseActor` / `announceRpRoll` → `handleExecution`. Conferir que `chooseActor` e `announceRpRoll` devolvem `false` para comandos não RP; **não** declarar `ack` em comando que possa abrir modal ou escolher a visibilidade por subcomando.
- Se `interactionCreate.ts` passar de 300 linhas, extrair a política de confirmação para um módulo próprio (ex.: `src/controllers/interactionAck.ts`) e registrar no mapa de arquivos de `docs/topicos/arquitetura.md`.

Fora deste grupo (registrar como candidatos, **não** implementar): `ack` para `/time`, `/obter`, `/pack`, `/money` e prefixos `rp:roll:`, `competicao:` etc. Cada um precisa de leitura do handler e de conferência ao vivo da visibilidade.

Aceite: os 8 testes de `router-ack.test.ts` passam, incluindo os 3 que já passavam; `tests/` de router, overview e position verdes.

### Passo 2.4 — Documentação e portão do Grupo 2

- `plan/beta-cirurgico-2026-11-13.md`: acrescentar a seção "Grupo 2 — especificação e Red" (copiar de `git show fix/beta-blockers:plan/beta-cirurgico-2026-11-13.md`, linhas 56–82, atualizando a base para `3523662`) e, ao final, "Implementação do grupo 2" no mesmo formato do grupo 1.
- `docs/topicos/confiabilidade.md`: A05/A06/A20 corrigidos, com "não testado ao vivo".
- `docs/topicos/arquitetura.md`: o novo campo `ack` de `Command` e a lista de prefixos confirmados pelo router (tabela do router).
- `docs/auditoria-beta/correcoes.md`: entradas A-05, A-06, A-20.
- `AGENTS.md`, "Pendências conhecidas": "grupos 1–2 feitos; 3–4 pendentes".
- `docs/topicos/linha-do-tempo.md`: uma linha de 2026-11-17.
- `npm run check` → saída 0. Reportar ao orquestrador: diff resumido, contagem de testes e linhas dos arquivos tocados.

## 2. Grupo 3 — tabela assíncrona e ocultação de `cavarFalta` (Grupo 2 commitado em `14a7892`)

### Especificação (aprovada pelo dono em 2026-11-17: módulo único de fila/cache; ocultar sem reembolso; divisão dos arquivos grandes fica para o item 4.5)

**Schema:** nenhuma mudança. Nenhum dado apagado ou migrado.

**3A — tabela de classificação (`ui/competitionTable.ts`)**
- Hoje há duas implementações de fila/cache: `ui/roundPoster.ts` (`cachedPoster`: TTL 10 min, 24 entradas, fila única, pedido simultâneo compartilhado, falha não fica no cache) e `ui/matchMomentum.ts` (16 entradas / 16 MB, slot próprio). A tabela não tem nenhuma.
- Extrair o `cachedPoster` para `src/ui/renderCache.ts`: `createRenderCache({ ttlMs, maxEntries, maxBytes })` → `{ get(parts, render), clear() }`, com **uma fila de renderização compartilhada pelo processo** (pôster e tabela nunca vivos ao mesmo tempo, por causa do teto de 1 GB). O `roundPoster.ts` passa a usá-lo sem mudar o comportamento (os testes de `tests/round-poster.test.ts` continuam passando sem edição). O `matchMomentum.ts` fica como está (fora do escopo).
- `competitionTable` troca `toBuffer` por `await canvas.encode("png")` dentro da fila e do cache (TTL 10 min, 24 entradas, 32 MB). A chave é o conteúdo (título, subtítulo, rodada, linhas, zonas, pré-temporada), **sem** o horário "ATUALIZADO". A imagem em cache mostra o horário em que aqueles dados foram desenhados.
- Estados de uma entrada: ausente → renderizando (pedidos iguais aguardam a mesma promessa) → pronta até expirar → removida por TTL, limite de entradas ou de bytes. Erro de codificação: a promessa rejeita, a entrada sai do cache, a fila segue para o próximo e o pedido seguinte tenta de novo. Não há estado persistente; o encerramento não muda.

**3B — `cavarFalta` / `cavador_falta`** (auditoria A24: atributo e habilidade sem efeito no motor)
- Em `config/rp.ts`: listas derivadas `SELECTABLE_RP_ATTRS` (sem `cavarFalta`) e `SELECTABLE_SKILL_IDS` (sem `cavador_falta`). `RP_ATTRS` e `RP_SKILLS` continuam completos, porque os leitores (`stateJson.ts`, `store.ts`) precisam aceitar fichas antigas.
- Escolhas que passam a usar as listas derivadas: faces de Promessa (`fichaCommand.ts:456`), menu de habilidade (`sheetUi.ts:467`) e texto de habilidades do cadastro (`sheetUi.ts:483`).
- Validação no servidor (um menu antigo ainda aberto não pode furar a regra): `promise.ts` `isPromiseAttribute` e `nationality.ts:316` rejeitam o valor oculto com a mensagem segura atual.
- Fichas que já têm o atributo treinado ou a habilidade: mantêm os dados e a exibição. Não há reembolso (fora do escopo; decisão separada se o dono quiser). No respec de Promessa, uma face antiga `cavarFalta` deixa de vir pré-selecionada e o jogador escolhe outra.

**Arquivos com mais de 300 linhas** (`fichaCommand.ts` com 821 linhas, `sheetUi.ts` com 513, `roundPoster.ts` com 471): as mudanças neles trocam só o identificador da lista, sem acrescentar linhas. No `roundPoster.ts` a extração **reduz** o tamanho. Pela decisão de 2026-11-16 (vale a mais recente), a divisão desses arquivos fica no item 4.5 da dívida, não neste grupo.

### Mapeamento original

Fluxo obrigatório: especificação curta → aprovação do dono → Red → aprovação → Green.

Mapeamento já feito:
- `src/ui/competitionTable.ts:170` usa `toBuffer`; chamador único `src/competitions/ui.ts:68` (já usa `await`).
- Fila e cache existentes estão em `src/ui/roundPoster.ts` (`cachedPoster`, `renderQueue`; 471 linhas). **Extrair** essa fila/cache para um módulo neutro (ex.: `src/ui/renderCache.ts`) com limite de entradas, limite de bytes e expiração, e reutilizá-lo nos dois. Não criar uma segunda fila. Essa extração também reduz o `roundPoster.ts`.
- `cavarFalta` / `cavador_falta`: aparecem em `src/config/rp.ts`, `src/config/playerRoles.ts` e `src/rp/types.ts`. Ocultar nas **escolhas** (menus e opções), sem apagar dados históricos nem tipos lidos do banco. Encontrar os pontos de escolha com `grep` nos montadores de menu da ficha.
- `src/commands/rp/fichaCommand.ts` (821 linhas) e `src/rp/sheetUi.ts` (513): só dividir se o Grupo 3 precisar alterá-los. Método do plano da dívida, item 4.5: testes de caracterização primeiro → extrair por responsabilidade → testes passam sem edição → um commit por arquivo.

Red sugerido: PNG válido via `encode("png")` sem `toBuffer`; segunda chamada idêntica servida do cache; expiração e limite de memória; fila sequencial (duas renderizações não rodam ao mesmo tempo); erro de codificação não envenena o cache; opções de escolha não contêm `cavarFalta`, mas um registro histórico com ele continua legível.

## 3. Grupo 4 — integrar as reproduções ao harness e à suíte

**Decisões do dono (2026-11-17):** (1) as reproduções já corrigidas (R01, R03, R04, R06, R10, R12) **não** são duplicadas: saem do harness e ganham uma tabela Rxx → teste que cobre a correção; (2) as não corrigidas (R02, R05, R07, R08, R09, R11, R13, R14) entram no `npm run check` como **defeito conhecido**, divididas por domínio, com "[defeito conhecido]" no nome. Quem corrigir uma delas inverte o teste junto. Só testes, sem código de produção. O conteúdo abaixo é o mapeamento original; onde divergir, valem as decisões acima.

- O harness da auditoria completa **não está na `main`**. Trazer de `fix/beta-blockers`: `scripts/audit-completa/{jest.config.cjs,render.cjs,reproducoes.test.ts}` e `docs/auditoria-completa-2026-11-13*.{md,json}`. Conferir se ainda compilam contra a `main`.
- `reproducoes.test.ts` tem cerca de 361 linhas: dividir por domínio (cartas, router, competições, cooldown, aleatoriedade) **ao** modificá-lo.
- Inverter R01, R03, R04, R06, R10 e R12: deixam de "reproduzir o defeito" e passam a afirmar a correção. Os demais Rxx continuam classificados explicitamente como defeitos não corrigidos.
- Integrar ao `npm run check`, ou documentar por que o harness fica separado, e atualizar `docs/topicos/ambiente-deploy.md`.

## 4. Protocolo entre orquestrador e executor

1. O executor recebe **um passo por vez** (2.1, 2.2, 2.3, 2.4) e para ao final de cada um com: arquivos tocados, linhas finais de cada arquivo, saída resumida dos testes do passo.
2. O orquestrador revisa o diff (regras da seção 0) antes de liberar o próximo passo.
3. Bloqueio (teste parece errado, limite de 300 linhas, handler que quebra com a confirmação): o executor para e descreve o caso; não contorna sozinho.
4. Depois do passo 2.4 verde, o orquestrador commita o Grupo 2 e pede ao dono a aprovação da especificação do Grupo 3.
