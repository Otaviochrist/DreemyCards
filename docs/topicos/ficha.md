# Ficha do RP: criação, treino, Promessa, identidade, cargos e carreira

> Leia antes de: mexer em `/ficha`, atributos/dados, treino/XP, Promessa, reset/encerramento de personagem, nacionalidade, cargos do Discord, carreira ou `/listar-ids-paises`.
> Constantes de motor/atributos ficam em `src/config/rp.ts` (veja [partidas.md](partidas.md) para o uso em jogo).

## Mapa de arquivos

| Arquivo | Papel |
| --- | --- |
| `commands/rp/fichaCommand.ts` | `/ficha` (painel com collector): modal nome + Homem/Mulher → nacionalidade → posição → habilidade (+ Promessa), treino, redistribuir |
| `rp/fichaHub.ts` | opções do menu: Criar/Configurar ficha, Ver ficha, Carreira, Atribuir treino, Treinar, Redistribuir (`fichaHubChoices`) |
| `rp/sheetUi.ts` | embeds/páginas da ficha, treino, resultado de treino |
| `rp/sheetLook.ts` | aparência (banner `https` + cor) em `sheets.stats`; botão `ficha:look` + modal |
| `rp/sheetIdentity.ts` | nome do jogador em `stats` (sem coluna nova) |
| `rp/sheetService.ts` | `respecPrice`, `respecSheet`, `resetCharacter` (tudo em `financialTransaction`) |
| `rp/store.ts` | `getSheet`, `resolveTraining`, `parseDice`/`parseTrained`, `rollTrainingOutcome`, `saveMatch` (legado), `activeClubFor`, `clubRoster` |
| `rp/promise.ts` | sorteio e alocação de Promessa, custo de treino com desconto |
| `rp/nationality.ts`, `config/nationalities.ts`, `controllers/countryRoles.ts` | 40 seleções/IDs de cargos, limite de 25 por país, reserva + entrega do cargo |
| `controllers/adminFlow.ts` (ações `cargos_ids`, `cargos_paises_ids`) | listagem privada de IDs de cargos/países em TXT — o slash `/listar-ids-paises` foi **removido** (11/11); `npm run deploy` retira o comando antigo do Discord |
| `rp/playerRoles.ts`, `config/playerRoles.ts` | 46 cargos (registro, posição, habilidade, fintas, clube) no servidor configurado; fila `dreemyrp_role_sync` |
| `rp/careerUi.ts`, `competitions/career.ts` | `/ficha` → Carreira (estatísticas oficiais) |
| `ui/fichaBanner.ts`, `ui/canvas.ts` | banner/ficha em imagem; assets em `assets/ficha-*.jpg`, `assets/position-banners/` |
| `rp/dice.ts`, `config/rp.ts` | dados d12→d17, `RP_SKILLS`, `RP_ATTRS`, `MINIMA`, `TRAINING_OUTCOME_CHANCES` |

Tabelas: `dreemyrp_sheets` (inclui `dailyTrainingDay`, `promiseDiscounts`, `stats` JSON = look + identidade + nacionalidade), `dreemyrp_sheet_archive` (snapshot de personagens encerrados), `dreemyrp_promise_rolls`, `dreemyrp_role_sync`.

## Regras vigentes

- **Escolhas ocultas** (2026-11-17, A24): `cavarFalta` e a habilidade `cavador_falta` não têm efeito no motor e não são mais oferecidos (faces de Promessa, menu e texto de habilidade); o servidor recusa escolha nova (`isPromiseAttribute`, `createNationalSheet`). Use `SELECTABLE_RP_ATTRS`/`SELECTABLE_SKILL_IDS` (`config/rp.ts`) para escolhas; `RP_ATTRS`/`RP_SKILLS` seguem completos para ler fichas antigas, que mantêm dados e exibição (sem reembolso).
- Atributos d12 (padrão 12, máx. 17 treinado), `TRAINABLE_SLOTS` = 3 treináveis, 1 habilidade (`RP_SKILLS`), fintas (2★ em 1–4, 3★ em 5–8, 4★ em 9–11, 5★ em 12 no d12 de criação ou reset).
- XP: +1 por jogo oficial concluído (sem teto diário); treino 1×/dia (`dailyTrainingDay`): +1 XP em 197/200, +0 em 1/200, +2 em 1/200, lesão de 1 jogo em 1/200. Aumentar um dado custa 5 XP (`XP_PER_ROLL_UPGRADE`) e preserva o excedente; com Promessa os 3 primeiros custam 4 XP (`PROMISE_XP_COST`, `promiseDiscounts` decrementa a cada aumento de dado).
- **Promessa**: um sorteio d12 por **personagem** (`dreemyrp_promise_rolls`); 11 ou 12 = Promessa → o jogador distribui 3 faces (+1 em atributos, no máx. 3 treináveis e d17) e ganha `PROMISE_DISCOUNTS` = 3 descontos. Reabrir o cadastro não muda o resultado pendente; redistribuir não cria outro personagem nem renova descontos.
- Redistribuir (re-escolher os 3 treináveis): 1ª vez grátis, depois `respecPrice` (base R$ 10.000) debitado da carteira na mesma transação da ficha.
- **Resetar ficha** apaga definitivamente (sem snapshot) e permite novo cadastro com novo sorteio. **Encerrar personagem** guarda snapshot para consulta da staff e também libera novo personagem com novo sorteio. `resetCharacter` mantém UUID esperado, bloqueio de participação, contratos, sucessão, ledger e fila de cargos na mesma transação.
- Nacionalidade: permanente, sem bônus, exibida com bandeira; **limite 25 conta todos os membros com o cargo no Discord** (consulta REST paginada); falha na contagem bloqueia a conclusão, falha na entrega do cargo preserva a ficha e o bot tenta de novo sozinho com espera crescente, até 12 vezes, antes de deixar para a staff (`startNationalityRoleRetry`, A-10). A consulta de vagas ao Discord roda **antes** da transação e vale 10 s (`OCCUPANCY_TTL_MS`); a conclusão entra numa fila por seleção (espera máx. 30 s) e o banco soma as entregas em andamento via `stats.nationalityRoleDeliveredAt` para o limite de 25 continuar exato (A-09). Ficha confirmada antes de qualquer efeito Discord; lock transacional + reserva de entrega.
- Cargos (`playerRoles`): enfileira dentro da transação de criação/reset/mudança de vínculo, tenta após o commit e retoma pendências no ready e a cada 15 s; abrir a ficha sem configuração também agenda. Sem sincronização retroativa; a versão do registro protege contra remoção de atualização posterior.
- `stats.playerGender` é preservado pelo reset comum (ainda não concede cargo de gênero). Carreira exige ficha configurada.
- Carreira: só jogos oficiais de competição concluídos e em que o jogador foi escalado; W.O. e disputa de pênaltis não contam; NPC nunca. Detalhes de métricas no registro abaixo e em [competicoes.md](competicoes.md).

## Operação

Banco sem a coluna `dailyTrainingDay` (ou a tabela `dreemyrp_role_sync`) dá Prisma P2021/P2022 → `npm run prisma:push` no banco alvo. `scripts/career-preview.ts seed|remove <guildId>` cria/remove edições de prévia de carreira (`createdBy = "career-preview"`).

## Testes

`tests/ficha-hub.test.ts`, `ficha-name.test.ts`, `sheet-look.test.ts`, `nationality.test.ts`, `country-roles.test.ts`, `player-roles.test.ts`, `promise-lifecycle.test.ts`, `character-lifecycle.test.ts`, `admin-sheet-reset.test.ts`, `rp-training-atomic.test.ts`, `career.test.ts`.

## Docs relacionados

`docs/continuidade-carreira-nacionalidades-2026-11-03.md` (decisões, arquivos e limpeza da prévia), `docs/auditoria-arquitetura-2026-11-09.md`.

## Registro datado

### Continuidade — nacionalidades e carreira (03/11/2026)

- Leia `docs/continuidade-carreira-nacionalidades-2026-11-03.md` antes de continuar estas alterações. O arquivo reúne decisões, arquivos modificados, intervenção restrita na prévia de teste, validações e pendências.
- Nacionalidades: 40 seleções/IDs reais em `src/config/nationalities.ts`; criação nome e gênero → nacionalidade → posição → habilidade, permanente, sem bônus, exibida com bandeira/nome. Entregar cargo e remover outros países individualmente; fichas antigas não são migradas.
- Limite de 25 conta TODOS os membros com o cargo no Discord. Consulta REST paginada requer Server Members Intent no Portal, sem alterar Gateway intents do cliente. Falha na contagem bloqueia conclusão; falha na entrega preserva ficha e avisa cargo pendente.
- Persistência em `sheets.stats`, sem schema novo. Concorrência protegida por lock transacional e reserva de entrega antes das chamadas de cargo; ficha deve estar confirmada antes de qualquer efeito Discord. Preservar identidade/reserva no reset e em edição de aparência.
- A prévia de carreira de 2025/2026 foi removida do banco de teste. Consulte o registro de continuidade para o escopo da limpeza.


### Ficha, cargos e prévia de contratação — 04/11/2026

- `/ficha` pede nome e Homem/Mulher no mesmo modal. `stats.playerGender` é preservado pelo reset comum e volta pré-selecionado na reconfiguração. O campo ainda não concede cargo de gênero. Carreira exige ficha configurada.
- O menu de nacionalidade usa o banner `assets/position-banners/ficha-nationality.png`, agrupa seleções por continente e oculta as lotadas, exceto para quem já tem o cargo. O aceite revalida o limite.
- `/listar-ids-paises` lista todos os cargos por padrão, inclusive `@everyone`. A opção `apenas-paises:Sim` aplica o filtro anterior. A resposta e os arquivos TXT são privados.
- `src/rp/playerRoles.ts` sincroniza 46 cargos de registro, posição, habilidade, fintas e clube no servidor configurado em `src/config/playerRoles.ts`. Enfileira na transação da criação, do reset ou da mudança de vínculo, tenta depois do commit e retoma pendências no ready e a cada 15 segundos. Abrir a ficha sem configuração também agenda a atualização. Não há sincronização retroativa. Nacionalidade usa a entrega separada em `src/rp/nationality.ts`.
- A tabela `dreemyrp_role_sync` já foi aplicada ao banco de runtime usado nesta sessão após o erro P2021. Em outros bancos, use `npm run prisma:push` antes do build e reinício. Falhas de entrega preservam a pendência. A versão do registro protege contra a remoção de uma atualização posterior.
- `/previa-contratacao` simula a contratação de jogador sem clube. Formulário e revisão privados. Proposta, contraproposta e desfecho usam uma mensagem pública no canal, com botões restritos a quem iniciou. Saldo, salário, duração de um ano, camisa e multa opcional são fictícios. O fluxo real de `/clube` continua com propostas privadas, contrato por temporada e sem contraproposta. Compra e empréstimo estão fora desta prévia.
- A definição atualizada de `/listar-ids-paises` e o novo `/previa-contratacao` precisam de `npm run deploy` nos ambientes que ainda não receberam essas definições.



### Ciclo de vida da ficha — 09/11/2026

- Decisão do usuário: Promessa é uma oportunidade por **personagem**, não por conta. Reabrir o cadastro não altera o resultado pendente. Redistribuir não cria outro personagem nem renova descontos.
- **Resetar ficha** apaga definitivamente a ficha, sem snapshot, e permite cadastro completo com novo sorteio. **Encerrar personagem** guarda snapshot para consulta da staff e também permite novo personagem com novo sorteio. Essa regra substitui a restrição histórica de consumo por conta após arquivamento.
- `src/rp/sheetService.ts` → `resetCharacter` coordena as mutações em `financialTransaction`, sem receber interação Discord. Mantém UUID esperado, bloqueio de participação, contratos, sucessão, ledger e fila de cargos na mesma transação. O painel apenas autoriza, confirma e apresenta.
- `getOrCreatePromiseRoll` preserva sorteio não consumido e renova marca antiga consumida somente na ausência de ficha ativa. Reset/arquivamento apagam o marcador do personagem anterior.
- Router verifica blacklist dos componentes persistentes e modais, inclusive aparência. Collectors locais mantêm sua guarda própria; não adicionar uma segunda resposta do router aos seus IDs.
- Reset e W.O. usam leitores de estado; jogos já encerrados não são cancelados novamente ao fechar clube. `uncaughtExceptionMonitor` registra falha fatal sem impedir a saída padrão do Node; o host deve supervisionar o reinício.
- Continuidade: `docs/auditoria-arquitetura-2026-11-09.md`. Sem schema ou definição nova de slash command; ativação exige build e reinício. Esta entrega é local, sem deploy ou alteração de dados de produção.
- Validação local deste lote: `npm run check` aprovou typecheck, lint e 650 testes em 65 suítes; formatação dos arquivos TypeScript alterados aprovada.


