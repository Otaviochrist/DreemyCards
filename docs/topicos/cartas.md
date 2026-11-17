# Sistema 1 — Cartas (DreemyCards)

> Leia antes de: mexer em `/registrar`, `/pack`, `/obter`, `/shop`, `/elenco`, `/position`, `/time`, `/match`, `/historico`, `/money` (visual), catálogo de jogadores ou preços.
> Dinheiro/carteira (compartilhado com o RP): [economia-clubes.md](economia-clubes.md).

## Comandos

| Comando | Arquivo | Resumo |
| --- | --- | --- |
| `/registrar` | `commands/utils/registerCommand.ts` + `components/registerComponents.ts` | cria o time (nome 4–24 chars `[\p{L}\p{N} .'-]` + sigla); botão `register:open` → modal `register:modal` |
| `/pack` | `commands/economy/packCommand.ts`, `controllers/packUi.ts` | hub; pagos bronze R$3 mil (3), prata R$6 mil (3), ouro R$10 mil (4), lendário R$15 mil (5); diário grátis (3 cartas/24 h) |
| `/obter` | `commands/utils/obterCommand.ts` | 1 carta a cada 1 h (`users.obterCooldown`); repetida vende na hora; Manter/Vender por botão |
| `/shop mostrar\|comprar\|vender` | `commands/economy/shopCommand.ts` | autocomplete por nome ou ID; `SHOP_BLOCKED_NAMES` bloqueia compras específicas |
| `/elenco` | `commands/utils/elencoCommand.ts` | coleção paginada com filtros |
| `/position auto\|set`, `/time` | `commands/utils/positionCommand.ts`, `teamCommand.ts`, `services/lineupService.ts`, `controllers/formationController.ts`, `ui/teamPanel.ts`, `ui/lineupImage.ts`, `ui/canvas.ts` | escalação (p[2], ca, mc[3], gol, zag[4]) e imagem do campo; `/position` e o editor do `/time` usam o mesmo serviço (`changeLineup`, `loadLineup`, `lineupSuggestions`), que valida posse/posição e grava dentro de `financialTransaction` com retry (A01 do pacote cirúrgico) |
| `/match @usuario` | `commands/economy/matchCommand.ts`, `controllers/matchController.ts`, `matchLock.ts` | partida de cartas PvP |
| `/historico` | `commands/economy/historicoCommand.ts`, `controllers/matchHistory.ts` | últimos resultados |
| `/money` | `commands/economy/moneyCommand.ts`, `controllers/moneyUi.ts` | saldo pessoal (carteira nova) + aparência (cor/banner) |

## Dados e regras

- **Catálogo**: linha única `dreemycards_players` com `fdc="1"`; arrays JSON por raridade + `all_players`; índices em memória em `client.catalog` (por ID e por nome normalizado, minúsculas sem acento) — `controllers/playersManager.ts`. Raridades: bronze, prata, ouro, especial, secreto. Seeds (`npm run seed:test-players`/`seed:test-match`) upsertam nessa linha; `/admin` → "Recarregar catálogo" recarrega `client.catalog`. Tipos em `types/player.ts` (números podem vir como string em dados antigos).
- **Usuário** (`dreemycards_users`): `elenco` (IDs), `jogadores` (JSON com escalação congelada), `vantages` (JSON `premium`/`booster`), cooldowns de pack diário (BigInt ms), `blacklist` (campo **legado**: a fonte do bloqueio agora é `dreemysecurity_blacklist`; não escreva nele diretamente). **`money` é legado arquivado: não gastar nem atualizar** (a carteira atual é `dreemyeconomy_wallets`).
- **Preços**: `PRICE_TABLE` em `config/economy.ts` por overall (60–99; abaixo de 60 = 0), compra e venda separadas; revenda 1 %. Packs/chances/cooldowns também em `config/economy.ts`.
- **Compra/venda**: `controllers/economyManager.ts` com `$transaction` Serializable; conflito P2034 → `{ ok: false, reason: "conflict" }`. Vender remove a carta da escalação (`clearPlayerFromLineup`).
- **Recompensas** (`awardCardsWithStatus`): entrega, venda de repetidas, débito e cooldown numa única transação. `/obter` grava a carta antes da mensagem; **Manter** só confirma e **Vender** usa `sellPlayer` sem pagar a repetida de novo.
- **Match de cartas**: desafio expira em 60 s; 1 por vez por usuário (`matchLock`); simulação de 90 min (tick 5 s = 45 s/minuto) com placar editado ao vivo. Chance do time 1 ter o lance = `skill^2.5` normalizada (floor 25 %, cap 75 %); evento gol/falha/falta; desfecho em `dreemycards_matches`. "Uma partida por vez" vale para cartas (`matchLock`) e, separadamente, para o RP.
- Cooldowns de `/time` (10 s) e `/match` (15 s): `COMMAND_COOLDOWNS_MS`.

## Testes

`tests/economy.test.ts`, `matchController.test.ts`, `formation.test.ts`, `players.test.ts`, `fixtures.ts`.

## Registro datado

- 2026-10-09/13: recompensas de cartas integradas à carteira (ver [economia-clubes.md](economia-clubes.md#registro-datado)).
