# Plano — documentação reorganizada e dívida em relação às regras de engenharia

> Continuidade para um chat novo (pessoa ou IA). Escrito em 2026-11-16. Leia primeiro o `AGENTS.md` (regras + índice) e, para o estado do código, `docs/topicos/confiabilidade.md`.
> Nada aqui foi implantado no bot. A documentação foi mesclada na `main` e enviada ao remoto em 2026-11-16 (seção 3). As decisões da seção 6 foram delegadas pelo dono e já estão tomadas.

## 1. O que foi pedido (resumo da conversa)

1. Varrer o código, documentar o que faltava e transformar o `AGENTS.md` em algo que facilite achar cada assunto, **para economizar tokens**.
2. Manter as regras de engenharia e acrescentar instruções para a documentação ficar sempre atualizada.
3. Confirmar que a memória de produção é 1 GB.
4. Investigar um teste que falhava.
5. Trazer a `main` (prioridade sobre o trabalho local) e refazer a documentação sobre ela.
6. Commitar a documentação.
7. Avaliar os pontos de dívida (arquivos grandes, casts, `toBuffer`, higiene) e executá-los **com segurança**.

## 2. Estado atual do repositório

| Branch | O que é |
| --- | --- |
| `main` | contém a documentação reorganizada, o `docs:check`, este plano e a correção de formatação do CI; enviada ao `origin/main` em 2026-11-16 |
| `docs/reorganiza-agents` | branch de trabalho, já mesclada na `main` por fast-forward; pode ser apagada |
| `docs/indice-topicos` | backup da primeira versão, feita sobre a base antiga `d6ef7e9`; superada, pode ser apagada |

Verificação em 2026-11-16 (Node 24.13): `npm run check` aprovou typecheck, lint, `docs:check` e 764 testes em 76 suítes.

Feito:

- `AGENTS.md`: bloco de regras da `main` sem alteração + índice "assunto → tópico → arquivos", mapa dos 28 slash commands, 10 regras específicas, seção "Manter a documentação atualizada", pendências.
- `CLAUDE.md` importa o `AGENTS.md` (`@AGENTS.md`); `.cursor/rules/dreemy-engineering.mdc` não foi alterado.
- `docs/topicos/`: `arquitetura`, `confiabilidade`, `cartas`, `economia-clubes`, `ficha`, `partidas`, `competicoes`, `admin-ui`, `ambiente-deploy`, `linha-do-tempo`.
- `scripts/check-docs.cjs` (`npm run docs:check`), ligado ao `npm run check` e ao CI.
- Comentário de cooldown em `src/config/economy.ts`.
- Formatação de `src/shutdown.ts` e `tests/transaction-retry.test.ts`: o `format:check` do CI falhava na `main` por essas duas quebras de linha (commits de 13/11), o que impedia os passos seguintes de rodar.

Já resolvido pela própria `main` (nada a fazer): memória `MEMORY=1024`, `REDIS_URL` no `.env.example`, teste de reinício em `tests/rp-lifecycle.test.ts`.

Economia medida: `AGENTS.md` antigo 69.949 B → novo cerca de 14,5 KB (79 % a menos por sessão); tarefa típica com um tópico, cerca de 63 % a menos.

## 3. Etapa 0 — integrar a documentação (feita em 2026-11-16)

Mesclada na `main` por fast-forward e enviada ao `origin/main`, depois de `npm run check` verde. Sem ativação no bot: é só documentação, script de verificação e formatação. Conferir no GitHub se o CI ficou verde (o `gh` não está instalado nesta máquina, então isso não foi verificado daqui).

## 4. Itens de dívida — ordem, importância e método

Regras do processo (do `AGENTS.md`): especificação curta → aprovação → testes Red → aprovação → Green → refactor; um commit por item; `npm run check` com saída 0; proibido afrouxar asserção; sem `any` nem cast inseguro em código novo.

**Atenção à sobreposição:** o `plan/beta-cirurgico-2026-11-13.md` já tem a ordem aprovada pelo dono (Grupo 2 → 3 → 4). O **Grupo 3** inclui a codificação assíncrona da tabela (`competitionTable.ts`) com fila/cache e a divisão de `fichaCommand.ts`/`sheetUi.ts`. Os itens abaixo que tocam nisso entram **dentro** do pacote, não em paralelo.

### 4.1 `toBuffer` em `src/rp/goalUi.ts` — **feito em 2026-11-16**

- Mudança: `goalPayload` codifica a imagem do placar com `await canvas.encode("png")`. Sem mudar assinatura pública, schema ou slash command.
- Especificação e testes Red aprovados pelo dono antes da implementação. Testes em `tests/goal-celebration.test.ts`: a imagem continua um PNG 1200×220 com o nome da referência do gol; `encode("png")` é chamado e `toBuffer` não; falha na codificação mantém o gol pendente, sem envio, e a tentativa seguinte entrega.
- Sem fila nem cache novos: a fila de comemorações já publica um gol por vez e cada imagem é única.
- Aceite conferido: `npm run check` verde; nenhuma ocorrência de `toBuffer(` em `src/rp/`.
- Não validado: aparência da imagem no Discord ao vivo. Ativação: build → reiniciar.

### 4.2 `toBuffer` em `src/ui/competitionTable.ts` — **dentro do Grupo 3 do pacote**

- Onde: `competitionTable.ts:170`; chamador único `competitions/ui.ts:68` (já usa `await`).
- O Grupo 3 pede mais que a troca: fila e cache com limite/expiração, **reutilizando ou extraindo** a abstração de `ui/roundPoster.ts` (`cachedPoster`, `renderQueue`) em vez de duplicar.
- Decisão (2026-11-16): **esperar o Grupo 3 completo**, na ordem já aprovada do pacote; não antecipar a troca isolada.

### 4.3 Higiene do repositório — **feito em 2026-11-16**

- `bot.log` e `.github/context-mode` saíram do índice do git (`git rm --cached`, os arquivos locais ficam) e entraram no `.gitignore`.
- Conteúdo conferido: sem token, senha ou URL de banco. `bot.log` expõe o caminho `/storage/home/<usuário>/…` do servidor; o histórico antigo continua com ele (reescrever histórico não compensa).
- Documentação: "Cuidados e higiene" de `docs/topicos/ambiente-deploy.md` (inclui o cuidado no primeiro `git pull` em pasta com `bot.log` modificado), pendência do `AGENTS.md` e a correção de `docs/auditoria-beta/correcoes.md`, que dizia por engano que o `bot.log` já era ignorado.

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

## 6. Decisões tomadas em 2026-11-16 (delegadas pelo dono: "faz tudo o que achar melhor")

1. **Mesclar e enviar a documentação**: feito (seção 3).
2. **`CLAUDE.md`**: fica como import (`@AGENTS.md`). Motivo: uma única fonte; cópia diverge. O `docs:check` falha se o import sumir.
3. **`competitionTable.ts`**: esperar o Grupo 3 do pacote cirúrgico; não antecipar.
4. **Alcance das regras de engenharia**: valem para código **novo e alterado**. Código antigo é ajustado quando for tocado (dividir o arquivo antes de acrescentar a ele); não há refatoração em massa.
5. **Ordem de execução**: 4.1 (`goalUi.ts`, feito) e 4.3 (higiene, feito) primeiro, por serem independentes; depois Grupo 2 → 3 → 4 do pacote; 4.4 (helper de JSON) quando não houver branch paralela mexendo nos mesmos arquivos.

Qualquer uma pode ser revista pelo dono; se mudar, atualize esta seção e o tópico `confiabilidade`.

Continua exigindo aprovação do dono, pelas regras do `AGENTS.md`: a especificação e os testes Red de cada item **antes** da implementação.

## 7. Como retomar num chat novo

Mensagem sugerida:

> Leia `AGENTS.md` e `plan/divida-regras-engenharia-2026-11-16.md`. Os itens 4.1 e 4.3 já estão feitos. Rode `git fetch` e confira que a `main` local está atualizada; o próximo é o Grupo 2 de `plan/beta-cirurgico-2026-11-13.md`: crie uma branch nova, apresente a especificação e os testes Red e aguarde minha aprovação antes de implementar. Rode `npm run check` antes de cada commit.
