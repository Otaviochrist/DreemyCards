# Competições (campeonatos, painel público, assistente da staff, pênaltis, rankings)

> Leia antes de: mexer em `/competicao`, `/campeonato-admin`, "Gerenciar competições" do `/admin`, tabela/rodadas (imagens), prêmios, vagas/destinos, pênaltis, rankings.
> Partida em si (motor/defesa/rolagem): [partidas.md](partidas.md). Dinheiro dos prêmios: [economia-clubes.md](economia-clubes.md).

## Mapa de arquivos

| Arquivo | Papel |
| --- | --- |
| `competitions/service.ts` (784 L) | núcleo: rascunho, sorteio persistido, participantes, regras, faixas, prêmios, publicação, fases, encerramento |
| `competitions/editionService.ts`, `calendarService.ts`, `resultService.ts` | fachadas de domínio sobre `service.ts` (edição/faixas/prêmio/desempate; calendário; resultados e ajuste de prêmio) — o comando só despacha |
| `competitions/config.ts` | `CompetitionConfig`, `DEFAULT_CONFIG`, `configOf`, `validateConfig`, `isPreseason`, `requireStaff`, `json()` (escrita) |
| `competitions/json.ts` | leitores `readWorkflow`, `readLineup`, `readMatchResult` (**obrigatórios** para ler JSON) |
| `competitions/schedule.ts`, `standings.ts` | liga/mata-mata/grupos; classificação 3/1/0 (vitórias, saldo, gols pró; empate total → staff) |
| `competitions/workflow.ts`, `workflowState.ts` | assistente guiado da staff (`prepareWizardAction`/`confirmWizardAction`, bloqueios por rodada, problemas de publicação) |
| `competitions/live.ts`, `penalties.ts`, `settlement.ts` | jogo oficial (escalação congelada, NPC por ciclo, ponte street), disputa de pênaltis, `settleFixture`/`staffResult`/`adjustPrize` |
| `competitions/runtime.ts` | worker de 15 s: NPC, defesa, efeitos, prazo 24 h (avisa staff), tabela; erro em uma partida ou lobby é logado e não interrompe os demais; chama `drainOutbox` ao fim de todo ciclo |
| `competitions/outbox.ts` | fila durável `dreemycompetitions_outbox` com tentativas, espera crescente e descarte de item/canal morto (A-02) — ver [confiabilidade.md](confiabilidade.md) |
| `competitions/playerPanel.ts` (686 L) | `/competicao`: sessões por autor, abas Classificação/Artilharia/Assistências/Calendário/Partida/Escalação/Vagas/Pênaltis |
| `competitions/ui.ts`, `ui/competitionTable.ts`, `ui/roundPoster.ts` | tabela na mesma mensagem, botões de grupos/jogos, arte da rodada |
| `competitions/playerRankings.ts`, `career.ts` | artilharia/assistências por edição; carreira por jogador |
| `competitions/autocomplete.ts`, `channels.ts`, `communication.ts`, `simulation.ts` | autocomplete, validação de canal, avisos sem valores, chances da simulação administrativa |
| `controllers/competitionWizard.ts` (935 L) | assistente do `/admin` (`admin:flow:`), pré-temporada |
| `controllers/competitionAdminPanel.ts`, `competitionCreateUi.ts`, `competitionHelpUi.ts` | painel "Gerenciar competições" (23 ações, `admin:competition:`), modal de criação, cores/banner |
| `commands/rp/competicaoCommand.ts`, `campeonatoCommand.ts` | `/competicao` (painel público); `campeonatoCommand.ts` **não é mais slash command**: exporta `executeCompetitionPlayer` (listar/ver/jogos/jogo/escalar/vagas/ordem-penaltis/penalti), chamado por `playerPanel.ts`. Menções a `/campeonato` no registro datado abaixo são históricas |
| `commands/admin/campeonatoAdminCommand.ts` | `/campeonato-admin` + `executeCompetitionAdmin` (executor compartilhado com o painel do `/admin`) |
| `config/competitionTemplates.ts`, `preseason.ts` | modelos de competição que a staff pode criar (adicione novos aqui), pré-temporada |

Tabelas: `dreemycompetitions_{npcs,editions,participants,fixtures,results,entitlements,outbox}`; `street_matches.competitionFixtureId` (nullable/único). Edição: `config` e `workflow` são JSON (usar leitores).

## Regras vigentes

- Cada edição tem 2–20 participantes; liga, copa ou grupos→copa; grupos iguais (mínimo 2); turnos/pernas 1/2; força NPC 0–5 por lado/edição. Brasileiros = os 20 da Série A; estrangeiros = cadastro NPC separado (escudo https), sem orçamento/prêmio.
- Prévias (sorteio/calendário fixados) são exigidas antes de confirmar publicação, fase ou encerramento. Nada fica visível antes de publicar. Faixas sem sobreposição; destinos futuros: direito pendente se o destino não existe; rebaixamento não apaga clube.
- Jogo: até 7 humanos por lado, NPC completa; elenco/fichas/capitães congelados; lesionado não entra; usuário não joga duas partidas ao mesmo tempo; períodos 21/21 ou prorrogação 7/7; disputa 5 + alternadas, separada do placar. Humanos clicam para bater/defender pênaltis (sem automação humana).
- XP +1 e lesão só para escalados; recuperação para lesionados não escalados; chaves pessoa/fixture impedem repetir efeitos. W.O. da staff = 3–0 sem efeitos.
- Prêmios integrais por transferência, só para clubes com dono no encerramento; pós-premiação exige revisão explícita (ajuste assinado com motivo/ref única). Resultado é versionado; fases dependentes são canceladas antes de correção; reiniciar volta antes de alterar a ida do mata-mata; liga não usa agregado.
- Painel público (`/competicao`): edição na sessão; trocar ação mantém a edição, **Competições** limpa; liga esconde pênaltis; detalhe de partida só tem **Voltar**. Cores: `COMPETITION_PANEL_COLOR` 0xc89b3c (painel), `COMPETITION_TABLE_COLOR` 0x055d38 (tabela/rodada/pênaltis/lances NPC). Abre na rodada atual (`workflow.activeRound` → primeira com jogo pendente → última). Assets: `assets/competition/`, fontes `BarlowCondensed-*`.
- Estatística por jogador: `recordAction` (`rp/matchOverview.ts`) → `overview.players[discordId]`; `settleFixture` congela `playerActions` (só escalados) no resultado; correção da staff sem estado preserva o anterior.
- Avisos de negociação não expõem valores; detalhes só para as partes/staff.

## Operação

Ativação típica: build + reinício; `npm run deploy` só se mudou definição de slash command. Outro banco: `npm run competitions:prepare` **antes** de `prisma:push` (também `competitions:prepare-wizard`). `npm run verify:competition-workflow` valida o fluxo. Detalhe operacional passo a passo: `docs/competicoes-operacao.md`; decisões: `docs/competicoes-decisoes.md`; plano: `plan/feature-competicoes-clubes-v1.md`.

## Testes

`tests/competition-create.test.ts`, `competition-help.test.ts`, `competition-panel.test.ts`, `competition-penalty-roll.test.ts`, `competition-public.test.ts`, `competition-rankings.test.ts`, `competition-workflow.test.ts`, `brasileirao.test.ts`, `brasileirao-command.test.ts`, `career.test.ts`.

## Docs relacionados

`docs/competicoes-operacao.md`, `docs/competicoes-decisoes.md`, `docs/competicao-rankings.md`, `docs/rp/brasileirao.md`, `docs/rp/competicao-{gerenciamento,interativa,publica}.md`, `docs/rp/painel-competicao.md`.

## Registro datado

### Clubes e competições — implementação de 2026-10-13

- Plano/continuidade: `plan/feature-competicoes-clubes-v1.md`; operação: `docs/competicoes-operacao.md`; decisões: `docs/competicoes-decisoes.md`. Visual em `docs/previews/dreemy-classificacao-v1.png` foi aprovado; dados são exemplos, não seeds.
- Implementação autorizada pelo usuário (“foi”). Schema de competições já aplicado neste banco com7 modelos `dreemycompetitions_*`; coluna nullable/única `street_matches.competitionFixtureId`. Nenhum saldo resetado, edição criada, comando registrado ou processo reiniciado pelo agente.
- `/campeonato`: listar/ver/jogos/jogo/escalar/vagas/ordem-penaltis/penalti; autocomplete por nome. `/campeonato-admin`: criação, NPC, participantes/regras/faixas/prêmios, prévias, publicação, calendário/resultados, fases, encerramento, vagas/revisão, reinício de jogo e ajuste financeiro. `/admin` tem18 ações; Competições inclui criar, gerenciar/atalhos e NPC. `/help` tem9 páginas.
- Clubes brasileiros administráveis continuam os20; estrangeiros são cadastro NPC separado com escudo, sem orçamento. Cada edição tem2–20 participantes; liga, copa ou grupos→copa. Grupos iguais com mínimo2; turnos/pernas1/2; força NPC0–5 por lado/edição.
- `src/competitions/service.ts/schedule.ts/standings.ts`: rascunho/sorteio persistido, prévias exigidas antes de confirmar publicação/fase/encerramento, classificação3/1/0 (vitórias/saldo/gols pró), empate completo resolvido por staff, faixas sem sobreposição e destinos futuros. Direitos ficam pendentes se destino não existir; entrada na fase0/1 de rascunho de destino; rebaixamento não apaga clube.
- `live.ts/penalties.ts/settlement.ts`: até7 humanos por lado, NPC completam, elenco/fichas/capitães congelados; lesão impede entrada e usuário não joga duas partidas simultâneas. Jogos usam street bridge oficial, com npcConst por lado, períodos21/21 ou prorrogação7/7, disputa5+alternadas separada do placar. Goleiro sai apenas do lado próprio, em atualização concorrente segura.
- XP+1/lesão só dos escalados, recuperação dos lesionados não escalados; chaves pessoa/fixture impedem repetir efeitos. W.O. staff3–0 sem efeitos. Prontidão10min, defesa3min exclusivos e depois companheiro pode clicar para rolar, sem rolagem humana automática; abandono24h avisa staff sem encerrar automaticamente. Deadline recuperado após restart.
- Prêmios integrais em transferências, sem reserva20% e sem mexer no teto salarial; só clubes com dono no encerramento. Pós-premiação: revisão explícita, sem outro pagamento automático; ajuste assinado com motivo/ref única. Resultado versionado e fases dependentes canceladas antes de correção. Reiniciar volta antes de alterar ida do mata-mata; liga não usa agregado.
- `runtime.ts` no ready/a cada15s: resolve NPC/defesa/efeitos e outbox persistente, coalescendo atualizações da tabela. `ui.ts/competitionTable.ts`: tabela na mesma mensagem, botões de grupos/jogos e escudos permanentes; copa mostra confrontos em embed. Avisos de negociação não expõem valores; detalhes restritos às partes/staff.
- Outro banco: `npm run competitions:prepare` antes de `prisma:push` prepara vínculo/índice sem ignorar alertas genericamente. Build limpa somente JS obsoleto sem fonte com `scripts/clean-dist.cjs` (removidos os antigos rp-admin/reloadplayers). Validar schema antes do runtime novo.
- Build/tipos/lint/formatação e builders verificados; 27 slash commands,18 ações /admin,9 páginas de ajuda. Testes automatizados de competições não executados/adicionados; Discord ao vivo e deploy/reinício pendentes. Suites existentes continuam9/89 do último teste da reforma monetária, não representam cobertura nova de competições.


#### Complemento: painel completo de competições (2026-10-13)

- `/admin` → Gerenciar competições contém todas as 23 ações de `/campeonato-admin`, com seleção de edição, formulários de até cinco campos por etapa, revisão completa dos dados e botão de confirmação. Consulta auxiliar lista participantes, jogos e vagas com IDs.
- `src/controllers/competitionAdminPanel.ts`: menu, sessões por autor/guild com TTL de 10 minutos, etapas, autorização/blacklist e confirmação. `interactionCreate.ts` roteia `admin:competition:*` antes dos handlers administrativos genéricos.
- Executor compartilhado exportado por `src/commands/admin/campeonatoAdminCommand.ts`: `executeCompetitionAdmin`; painel usa interface explícita de opções/respostas, sem duplicar operações de serviço. Alterações no builder aparecem automaticamente no submenu/formulário.
- Sem alteração de schema/registro de slash commands: ativação por build e reinício. Fluxo Discord ao vivo não verificado neste complemento.


### Painel /competicao e carreira — 03/11/2026

- **Fluxo do painel** (`src/competitions/playerPanel.ts`): a edição escolhida fica na sessão; trocar de ação no menu reabre a mesma edição sem pedir a competição. Para trocar de edição use **Competições** (limpa a edição). **Voltar** de tabela/rankings/calendário/vagas vai para o início. Menu e botões sem emojis.
- **Classificação**: mensagem só com o embed da tabela (sem banner do painel, sem título/descrição, sem aviso de desempate provisório).
- **Calendário e rodadas**: embed só com a imagem `src/ui/roundPoster.ts` (1 rodada por página, Anterior/Próxima, select da partida). Abre na rodada atual: `workflow.activeRound` (versão 1) → primeira rodada com jogo não concluído → última. Voltar do jogo mantém a rodada. Placar gravado aparece entre os escudos; sem placar mostra só "x". Arte segue a referência aprovada (1024×576 a 2×): fundo `assets/competition/rodada-bg.jpg` (gerado), ícone `assets/competition/dreemy-player-icon.png`, fontes `BarlowCondensed-Black/BlackItalic` (OFL), escudos convertidos para branco monocromático, nomes curtos (Bragantino, Athletico-PR, Atlético-MG, Vasco).
- **Detalhe da partida** no painel: apenas botão Voltar (sem menu, Início ou atalhos de pênaltis).
- **Liga**: edição `format === "league"` esconde Ordem dos pênaltis e Disputa de pênaltis do menu (`leagueOnly` na sessão).
- **Cores dos embeds seguem a imagem exibida** (`src/controllers/competitionHelpUi.ts`): `COMPETITION_PANEL_COLOR` 0xc89b3c (banner dourado do painel e assistente da staff); `COMPETITION_TABLE_COLOR` 0x055d38 (tabela, rodada, mata-mata, lista de jogos, lances NPC e pênaltis de competição). `rpActionEmbed(text, color?)` aceita cor; lances humanos de `/chute`, `/passe` etc. em competição ainda usam a cor padrão do RP.
- **Carreira** (`/ficha` → Carreira; `src/competitions/career.ts`, `src/rp/careerUi.ts`): só jogos oficiais de competição concluídos e escalados (`lineup.sheets`); W.O. e disputa de pênaltis não contam; NPC nunca. Abre na temporada mais recente, com navegação por ano e Total. Números: jogos, V/E/D, gols, assistências, participações por jogo, precisão de passe, conversão (gols/chutes), dribles vencidos, desarmes certos, defesas do goleiro (só goleiro), jogos sem sofrer gol (goleiro e zagueiro). Porcentagem sempre com total, ex. `75% (3/4)`, vazio `— (0/0)`. Seletor de usuário abre a carreira de outro jogador; opção disponível após configurar a ficha.
- **Coleta por jogador**: `recordAction` (`src/rp/matchOverview.ts`) grava `overview.players[discordId]` (passes, completedPasses, shots, dribbles, wonDribbles, tackles, wonTackles, shotsFaced, saves). Desarme tentado = qualquer lance não-chute/não-domínio em que o humano é o defensor; certo = `resolution.recovered`. `settleFixture` congela `playerActions` (somente escalados) no JSON do resultado; correção da staff sem estado preserva o `playerActions` anterior. Sem mudança de schema.
- **Prévia de carreira**: `scripts/career-preview.ts seed <guildId> <discordId>` cria edições fechadas "Prévia de carreira (teste)" (2025 e 2026, 10 jogos, `createdBy = "career-preview"`); `remove <guildId>` apaga só elas. Em 03/11/2026 foi semeado no guild `1553889922467897386` para o usuário `851423710350409759`; a prévia foi removida em 04/11/2026.
- Ativação: build + reinício; não exige deploy de slash commands nem `prisma:push`.



