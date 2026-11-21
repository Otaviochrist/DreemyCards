# Painel `/admin`, `/help`, UI (embeds, Canvas, assets)

> Leia antes de: adicionar/alterar ação da staff, mexer em `/help`, tema/cores/mensagens, geração de imagem (Canvas), banners/escudos/fontes.
> Competições no painel: [competicoes.md](competicoes.md). Segurança do admin: [arquitetura.md](arquitetura.md#segurança).

## `/admin` (staff)

Painel efêmero de 10 min (`ADMIN_PANEL_MS`), embed + menu (`admin:select`); inputs por modal (`admin:modal:*`), ações destrutivas pedem confirmação por botão (`admin:confirm:`/`admin:cancel:`). Só em guild configurada **e** com Administrator. Toda ação passa por `audit()`.

- `commands/admin/adminCommand.ts` (collector), `controllers/adminUi.ts` (`ADMIN_ACTIONS`, constantes de prefixo), `controllers/adminFlow.ts` (seleção do painel e despachante dos modais; reexporta `handleAdminButton`). Dividido em 2026-11-20: `adminModalContext.ts` (contexto/tipo dos handlers), `adminConfirmations.ts` (confirmações pendentes, TTL e limite), `adminDestructiveModal.ts` (reset/encerrar com confirmação), `adminButtons.ts` (confirmar/cancelar), e um mapa de ações por domínio: `adminEconomyModals.ts`, `adminSheetModals.ts`, `adminMatchModals.ts`, `adminUserModals.ts`, `adminCompetitionModals.ts`.
- **Nova ação**: adicione a chave em `ADMIN_ACTIONS` (`adminUi.ts`), o formulário em `adminUi.ts` e a execução no mapa do domínio certo (`admin*Modals.ts`; as destrutivas em `adminDestructiveModal.ts` + `adminButtons.ts`) e, se alterar dinheiro/estado, chame `audit()` e use `financialTransaction`.
- Ações atuais (22): `competicao_criar`, `competicao_gerenciar` (painel de 23 ações = `/campeonato-admin`), `competicao_npc`; `economia_temporada`, `economia_janela`, `economia_aporte`, `economia_relatorio`; `blacklist` (grava em `dreemysecurity_blacklist` por Discord ID via `setUserBlacklisted`; aceita qualquer ID válido), `money` (exige motivo), `player` (cartas); `partida_listar`, `partida_remover`, `partida_resetar`; `agendar` (jogo oficial avulso), `wo`, `lesao`; `ficha_encerrar`, `ficha_consultar`, `ficha_resetar` (sem ficha de jogador, apaga o cadastro de Influencer, se houver); `catalogo_recarregar`; `cargos_ids` e `cargos_paises_ids` (listagem privada de IDs de cargos/países, ex-`/listar-ids-paises`).
- `/campeonato-admin` e o submenu do `/admin` usam o mesmo executor `executeCompetitionAdmin`; alterações no builder aparecem no formulário.

## `/help`

`commands/utils/helpCommand.ts` (comando, collector) e `controllers/helpUi.ts`: `HELP_PAGES` (9 páginas: competições, início, começar, cartas, jogo, loja, extra, RP, clube) com menu; créditos lista flaxeey + christ. Ao criar/alterar comando, atualize a página correspondente.

## UI e imagens

| Arquivo | Papel |
| --- | --- |
| `ui/theme.ts` | `BRAND`, `COLORS`, `EMOJI`, `MESSAGES`, `replyError`/`replySceneError`/`replySuccess`, `brandFooter`, `formatMoney` |
| `ui/canvas.ts`, `ui/lineupImage.ts` | imagem do campo do `/time` e utilitários de desenho (`@napi-rs/canvas`) |
| `ui/fichaBanner.ts`, `ui/clubBanner.ts` | banners de ficha e de clube |
| `ui/competitionTable.ts`, `ui/roundPoster.ts`, `ui/renderCache.ts` | tabela e arte da rodada (1024×576 a 2×; escudos monocromáticos); `renderCache.ts` é o cache (TTL, entradas, bytes) com fila de uma imagem por vez para o processo todo, usado pelo pôster (10 min, 24 entradas, 48 MB, JPEG) e pela tabela (10 min, 24 entradas, 32 MB, PNG); ambos com `canvas.encode`; o horário "ATUALIZADO" da tabela não entra na chave (A-05) |
| `ui/teamPanel.ts` | embed e imagem do `/time` (`teamEmbed`, `teamImage`) |
| `ui/overview*.ts`, `ui/matchMomentum.ts` | overview Canvas: `overviewTheme.ts` (tema), `overviewChart.ts` (gráfico), `overviewDrawing.ts` (primitivas), `overviewPresentation.ts` (dados/layout), `overviewRenderer.ts` (páginas), `overviewTeamAssets.ts` (escudos/cores); `matchMomentum.ts` é a fachada com fila e cache (codifica com `canvas.encode`) |
| `ui/remoteImage.ts` | download seguro de imagem (https, 5 MB, 2 Mpx, bloqueio de IP privado) |
| `controllers/packUi.ts`, `moneyUi.ts`, `helpUi.ts` | visual de packs, de `/money` (aparência por usuário em `functionalities`), de `/help` |

`assets/`: `action-banners/` (um PNG por ação), `club-banners/` (+`index.json`, `source/`), `competition/` (fundo da rodada, ícone, fontes), `competition-crests/` (escudos de NPC), `fonts/`, `position-banners/`, banners de ficha/treino/packs, `club-hub-banner.jpg`. Scripts: `scripts/build-club-banners.cjs`, `scripts/preview-overview.ts`.

## Testes

`tests/club-banners.test.ts`, `competition-help.test.ts`, `ficha-hub.test.ts`, `overview-*.test.ts`, `match-momentum.test.ts`, `remote-image*.test.ts`, `admin-sheet-reset.test.ts`. Prévias visuais: `docs/previews/`.

## Docs relacionados

`docs/design/pack-bronze-premium.md` (marca e refinamento dos packs), `docs/overview-rp.md`, `docs/overview-premium-validacao.md`, `plan/feature-overview-premium-v1.md`.

## Registro datado

(O histórico do overview e do painel de competições está em [partidas.md](partidas.md#registro-datado) e [competicoes.md](competicoes.md#registro-datado).)

- 2026-11-20: `controllers/adminFlow.ts` (684 linhas, acima do limite de 300) foi dividido sem mudar comportamento. O despachante `handleAdminModal` monta um contexto (`client`, `interaction`, `actorId`, `field`, `done`, `fail`) e procura a ação em um mapa por domínio; ação fora dos mapas responde "Ação desconhecida." como antes. As ações destrutivas continuam pedindo confirmação antes do `deferReply`. `handleAdminButton` mora em `adminButtons.ts` e é reexportado por `adminFlow.ts`, então `interactionCreate.ts` e os testes não mudaram. Os casts antigos (`as AdminAction`, `as unknown as InputJsonValue`) foram movidos como estavam; continuam dívida de tipagem.
