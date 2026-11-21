# Linha do tempo das entregas (índice)

> O texto completo de cada decisão está no "Registro datado" do tópico indicado. Em caso de conflito entre registros, **vale o mais recente**.

| Data | Entrega / decisão | Tópico |
| --- | --- | --- |
| 2026-10-09 | Reforma monetária: carteira, ledger, clubes, contratos, folha, transferências | [economia-clubes](economia-clubes.md) |
| 2026-10-13 | Clubes e competições; painel completo de competições no `/admin` | [competicoes](competicoes.md) |
| 2026-10-13 | Molde das ações de RP, `/partida testar`, embeds e rolagem por botão | [partidas](partidas.md) |
| 2026-10-27 | Exclusividade de participação (uma pessoa, uma partida) | [partidas](partidas.md) |
| 2026-10-29 | Auditoria de partidas (oposição, CAS legado, `botDelivery`, fila de gols) | [partidas](partidas.md) |
| 2026-10-30 | Decisões pendentes: transferências e lesão; overview premium | [economia-clubes](economia-clubes.md), [partidas](partidas.md) |
| 2026-11-03 | Painel `/competicao`, carreira, coleta por jogador; nacionalidades | [competicoes](competicoes.md), [ficha](ficha.md) |
| 2026-11-04 | Ficha com gênero, cargos de jogador, `/previa-contratacao`, `/listar-ids-paises` | [ficha](ficha.md) |
| 2026-11-05 | Refatoração em camadas, resiliência do router, leitores de JSON | [arquitetura](arquitetura.md) |
| 2026-11-09 | Ciclo de vida da ficha/Promessa; W.O. de amistoso; validação conectada de partidas | [ficha](ficha.md), [partidas](partidas.md) |
| 2026-11-11 | Mercado completo: contratos anuais com camisa e multa, contraproposta, empréstimos (`dreemyeconomy_loans`); `/listar-ids-paises` removido (listagem no `/admin`); defesa preservada e aviso de W.O. | [economia-clubes](economia-clubes.md), [ficha](ficha.md) |
| 2026-11-12 | Auditoria beta e correções A-01…A-14, A-19 (blacklist por ID, fila de avisos, memória 1 GB, pôster, Redis, empréstimo, nacionalidade, deadlock, shutdown) | [confiabilidade](confiabilidade.md) |
| 2026-11-13 | Overview fora do event loop; copa e grupos validados em PostgreSQL real; **regras de engenharia unificadas** (AGENTS.md, CLAUDE.md, Cursor); pacote cirúrgico grupo 1 (A01 `lineupService`, A02 collector, A22 `randomSequence`) | [confiabilidade](confiabilidade.md) |
| 2026-11-15 | Lockfile completo (`@emnapi/*`) para instalação limpa | [ambiente-deploy](ambiente-deploy.md) |
| 2026-11-16 | Documentação reorganizada: AGENTS.md = regras de engenharia + índice de tópicos em `docs/topicos/`; `npm run docs:check` (verificador) no `check` e no CI; novo tópico `confiabilidade`; `CLAUDE.md` passa a importar o AGENTS.md; `format:check` do CI corrigido (`shutdown.ts`, `transaction-retry.test.ts`); decisões sobre a dívida registradas em `plan/divida-regras-engenharia-2026-11-16.md` | [confiabilidade](confiabilidade.md) |
| 2026-11-16 | Imagem do placar do gol codificada de forma assíncrona (`rp/goalUi.ts`, item 4.1 da dívida); `toBuffer` resta só em `ui/competitionTable.ts` | [confiabilidade](confiabilidade.md) |
| 2026-11-16 | Higiene: `bot.log` e `.github/context-mode` fora do versionamento e no `.gitignore` (item 4.3 da dívida) | [ambiente-deploy](ambiente-deploy.md) |
| 2026-11-17 | Pacote cirúrgico grupo 2: confirmação por adesão no router (`controllers/interactionAck.ts`), worker de competições isolado por partida/lobby, `resetCooldown` libera a chave real do rate limit | [confiabilidade](confiabilidade.md) |
| 2026-11-17 | Pacote cirúrgico grupo 3: cache único de imagens `ui/renderCache.ts` (pôster + tabela, sem `toBuffer` em `src/`); `cavarFalta`/`cavador_falta` ocultos das escolhas | [confiabilidade](confiabilidade.md), [ficha](ficha.md) |
| 2026-11-17 | Pacote cirúrgico grupo 4: reproduções da auditoria completa integradas à suíte (corrigidas → testes do pacote; oito defeitos conhecidos em `src/_tests/beta/known-defects/`) | [confiabilidade](confiabilidade.md) |
| 2026-11-17 | Boot quebrado pelo grupo 2 corrigido: `interactionAck.ts` saiu de `src/events/` (o carregador instancia todo arquivo da pasta) para `controllers/`; `tests/events-loader.test.ts` impede repetir | [arquitetura](arquitetura.md) |
| 2026-11-20 | Aba Profissão na `/ficha` (Jogador/Influencer), tabela `dreemyrp_influencers`, cargos Promessa/Sem Promessa/Influencer pela fila de cargos | [ficha](ficha.md) |
| 2026-11-20 | Cargo de gênero (Masculino/Feminino) entregue pela fila de cargos, para ficha de jogador e Influencer | [ficha](ficha.md) |
| 2026-11-20 | `fichaCommand.ts` (911 linhas) dividido em módulos `rp/ficha*.ts`, sem mudar comportamento | [ficha](ficha.md), [confiabilidade](confiabilidade.md) |
| 2026-11-20 | `controllers/adminFlow.ts` (684 linhas) dividido em despachante + mapas por domínio + botões, sem mudar comportamento | [admin-ui](admin-ui.md), [confiabilidade](confiabilidade.md) |
| 2026-11-20 | `rp/nationality.ts` e `rp/sheetUi.ts` divididos em módulos `nationality*.ts` e `sheet*Ui.ts`, sem mudar comportamento | [ficha](ficha.md), [confiabilidade](confiabilidade.md) |

Contagens de testes por data (referência histórica): 408/43 suítes (auditoria inicial) → 501/53 (30/10) → 672/66 (09/11) → 741/71 (12/11) → 749/73 (13/11, antes do pacote cirúrgico) → 764/76 (13/11, após o grupo 1) → 789/79 (17/11, após o grupo 2) → 810/82 (17/11, após o grupo 3) → 847/90 (20/11, Influencer, cargos e divisão do `/ficha`). Para o número atual rode `npm run check`.
