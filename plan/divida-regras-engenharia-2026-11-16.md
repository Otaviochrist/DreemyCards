# Plano — documentação reorganizada e dívida em relação às regras de engenharia

> Continuidade para um chat novo (pessoa ou IA). Escrito em 2026-11-16. Leia primeiro o `AGENTS.md` (regras + índice) e, para o estado do código, `docs/topicos/confiabilidade.md`.
> Nada aqui foi implantado nem enviado ao remoto. Itens marcados **[decisão do dono]** não devem ser executados sem resposta explícita.

## 1. O que foi pedido (resumo da conversa)

1. Varrer o código, documentar o que faltava e transformar o `AGENTS.md` em algo que facilite achar cada assunto, **para economizar tokens**.
2. Manter as regras de engenharia e acrescentar instruções para a documentação ficar sempre atualizada.
3. Confirmar que a memória de produção é 1 GB.
4. Investigar um teste que falhava.
5. Trazer a `main` (prioridade sobre o trabalho local) e refazer a documentação sobre ela.
6. Commitar a documentação.
7. Avaliar os pontos de dívida (arquivos grandes, casts, `toBuffer`, higiene) e executá-los **com segurança**.

## 2. Estado atual do repositório

| Branch | Commit | O que é |
| --- | --- | --- |
| `main` | `a302918` | igual ao `origin/main`; intocada |
| `docs/reorganiza-agents` (atual) | `1eb9be3` | documentação refeita sobre a `main` + `npm run docs:check`. **Só local, sem push.** |
| `docs/indice-topicos` | `37ad9c0` | backup da primeira versão, feita sobre a base antiga `d6ef7e9`. Pode ser apagada depois da etapa 0. |

Verificação em 2026-11-16 (Node 24.13): `npm run check` aprovou typecheck, lint, `docs:check` e 764 testes em 76 suítes.

Feito e incluído em `1eb9be3`:

- `AGENTS.md`: bloco de regras da `main` sem alteração + índice "assunto → tópico → arquivos", mapa dos 28 slash commands, 10 regras específicas, seção "Manter a documentação atualizada", pendências.
- `CLAUDE.md` importa o `AGENTS.md` (`@AGENTS.md`); `.cursor/rules/dreemy-engineering.mdc` não foi alterado.
- `docs/topicos/`: `arquitetura`, `confiabilidade`, `cartas`, `economia-clubes`, `ficha`, `partidas`, `competicoes`, `admin-ui`, `ambiente-deploy`, `linha-do-tempo`.
- `scripts/check-docs.cjs` (`npm run docs:check`), ligado ao `npm run check` e ao CI.
- Comentário de cooldown em `src/config/economy.ts`.

Já resolvido pela própria `main` (nada a fazer): memória `MEMORY=1024`, `REDIS_URL` no `.env.example`, teste de reinício em `tests/rp-lifecycle.test.ts`.

Economia medida: `AGENTS.md` antigo 69.949 B → novo 14.424 B (79 % a menos por sessão); tarefa típica com um tópico, cerca de 63 % a menos.

## 3. Etapa 0 — integrar a documentação **[decisão do dono]**

1. Revisar `1eb9be3` (em especial: `CLAUDE.md` deixou de ser cópia e passou a importar o `AGENTS.md`; o CI ganhou o passo `docs:check`).
2. `git switch main && git pull --ff-only` (conferir se a `main` remota andou).
3. `git merge --ff-only docs/reorganiza-agents` (ou rebase da branch se a `main` tiver andado; depois `npm run docs:check`, que aponta módulos novos sem documentação).
4. `npm run check` → `git push`.
5. Apagar `docs/indice-topicos` quando o conteúdo estiver na `main`.

Sem ativação no bot: é só documentação e script de verificação.

## 4. Itens de dívida — ordem, importância e método

Regras do processo (do `AGENTS.md`): especificação curta → aprovação → testes Red → aprovação → Green → refactor; um commit por item; `npm run check` com saída 0; proibido afrouxar asserção; sem `any` nem cast inseguro em código novo.

**Atenção à sobreposição:** o `plan/beta-cirurgico-2026-11-13.md` já tem a ordem aprovada pelo dono (Grupo 2 → 3 → 4). O **Grupo 3** inclui a codificação assíncrona da tabela (`competitionTable.ts`) com fila/cache e a divisão de `fichaCommand.ts`/`sheetUi.ts`. Os itens abaixo que tocam nisso entram **dentro** do pacote, não em paralelo.

### 4.1 `toBuffer` em `src/rp/goalUi.ts` — importância média-alta, esforço S, fora do pacote

- Onde: `goalUi.ts:83`, `new AttachmentBuilder(canvas.toBuffer("image/png"), …)` dentro de `goalPayload`, que já é aguardado em `rp/goalPublisher.ts:73`.
- Mudança: `const hero = await canvas.encode("png")` antes de montar o payload. Sem mudar assinatura pública, schema ou slash command.
- Red: em `tests/goal-celebration.test.ts`, teste que falha se `toBuffer` for chamado e passa com `encode` (espiar o canvas), além de manter as asserções atuais do payload.
- Erro/cancelamento: se `encode` rejeitar, o `publishGoal` já trata falha de entrega pela fila; confirmar no teste que o gol continua na fila e não é marcado como publicado.
- Aceite: `npm run check` verde; nenhuma ocorrência de `toBuffer(` em `src/rp/`.

### 4.2 `toBuffer` em `src/ui/competitionTable.ts` — **dentro do Grupo 3 do pacote**

- Onde: `competitionTable.ts:170`; chamador único `competitions/ui.ts:68` (já usa `await`).
- O Grupo 3 pede mais que a troca: fila e cache com limite/expiração, **reutilizando ou extraindo** a abstração de `ui/roundPoster.ts` (`cachedPoster`, `renderQueue`) em vez de duplicar.
- Decisão a pedir **[decisão do dono]**: antecipar só a troca `toBuffer` → `encode` (S, sem cache) ou esperar o Grupo 3 completo, na ordem já aprovada. Recomendação: seguir a ordem do pacote.

### 4.3 Higiene do repositório — importância baixa, esforço S

- `git rm --cached bot.log` e `git rm --cached -r .github/context-mode`; acrescentar `bot.log` e `.github/context-mode/` ao `.gitignore`.
- Conteúdo conferido: sem token, senha ou URL de banco. `bot.log` expõe o caminho `/storage/home/<usuário>/…` do servidor; o histórico antigo continua com ele (reescrever histórico não compensa).
- Depois: atualizar "Higiene pendente" em `docs/topicos/ambiente-deploy.md` e a pendência do `AGENTS.md`.

### 4.4 Helper único para escrita de JSON — importância baixa-média, esforço S/M

- Hoje: 27 `as unknown as …InputJsonValue` em 17 arquivos de `src/` (`rp/scheduledMatch.ts` 3, `rp/sheetService.ts` 3, `rp/store.ts`, `rp/streetMatch.ts`, `rp/botDelivery.ts`, `rp/nationality.ts`, `controllers/adminFlow.ts`, `commands/rp/amistosoCommand.ts` com 2 cada; os demais com 1). Já existe `json()` em `src/competitions/config.ts:30`.
- Proposta: mover `json()` para um módulo neutro (ex.: `src/functions/prismaJson.ts`), reexportar em `competitions/config.ts` para não quebrar imports, e trocar os 27 pontos de forma mecânica. Comportamento em runtime idêntico.
- Red: teste que varre `src/` e falha se existir `as unknown as` fora do módulo do helper (mesma ideia do `docs:check`), ou regra `no-restricted-syntax` no ESLint. Esse teste fica vermelho antes e verde depois.
- Risco: baixo (só tipos). Contra: toca 17 arquivos; fazer quando não houver branch paralela mexendo neles.
- Decisão já tomada na conversa: o helper é o único cast permitido na escrita; leitura continua pelos leitores de `competitions/json.ts` e `rp/stateJson.ts`.

### 4.5 Arquivos com mais de 300 linhas (21) — importância média, esforço L, risco alto

- **Não** fazer refatoração em massa. Dividir só quando o arquivo for alterado, começando pelos de maior mudança em 60 dias: `commands/rp/fichaCommand.ts` (821 linhas, 17 commits), `rp/sheetUi.ts` (513, 16), `controllers/adminFlow.ts` (667, 15), `commands/rp/clubeCommand.ts` (673, 13), `rp/streetPlay.ts` (518, 12), `rp/engine.ts` (727, 11). `controllers/competitionWizard.ts` (935) quase não muda: deixar por último.
- `fichaCommand.ts` e `sheetUi.ts` já estão no Grupo 3 do pacote.
- Método por arquivo: (1) testes de caracterização que fixam o comportamento atual; (2) extrair por responsabilidade (handler → serviço → UI) sem mudar comportamento; (3) os testes de caracterização passam **sem edição**; (4) um commit por arquivo; (5) atualizar o mapa de arquivos do tópico (o `docs:check` cobra).

## 5. O que nenhuma etapa consegue validar sozinha

- **Discord ao vivo**: aparência de imagens e painéis depois de qualquer mudança em Canvas/UI — conferência do dono.
- **PostgreSQL real**: a suíte simula o banco. Concorrência de verdade só com `scripts/audit-beta/` contra um banco de **teste** (`AUDIT_ALLOWED_HOST`), nunca produção.
- **Trabalho paralelo**: antes de dividir um arquivo, conferir se outra branch (`codex/*`, `fix/*`) mexe nele.

## 6. Decisões pendentes do dono

1. Mesclar `docs/reorganiza-agents` na `main` e dar push (etapa 0)?
2. `CLAUDE.md` como import (`@AGENTS.md`, estado atual) ou cópia exata das regras como estava na `main`?
3. `competitionTable.ts`: antecipar a troca simples ou esperar o Grupo 3?
4. Ordem entre este plano e o pacote cirúrgico: recomendação é 4.1 e 4.3 agora (independentes), depois Grupo 2 → 3 → 4 do pacote, com 4.4 encaixado quando não houver branch paralela.
5. As regras de engenharia valem só para código novo/alterado (interpretação adotada) ou exigem refatorar o código antigo?

## 7. Como retomar num chat novo

Mensagem sugerida:

> Leia `AGENTS.md` e `plan/divida-regras-engenharia-2026-11-16.md`. Estamos na branch `docs/reorganiza-agents` (`1eb9be3`), sem push. Comece pela etapa indicada por mim; siga o fluxo especificação → Red → aprovação → Green e rode `npm run check` antes de cada commit.
