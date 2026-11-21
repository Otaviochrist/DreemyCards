# Economia (carteira) e clubes do RP

> Leia antes de: mexer em saldo/ledger/carteira, contratos, ofertas, folha, temporada financeira, janela de transferências, `/clube`, `/money`, `/previa-contratacao`, ações `economia_*` do `/admin`.
> Cartas/packs/loja: [cartas.md](cartas.md). Prêmios de competição: [competicoes.md](competicoes.md).

## Mapa de arquivos

| Arquivo | Papel |
| --- | --- |
| `economy/wallet.ts` | `financialTransaction` (Serializable, retry P2034/P2002), `ensureWallet`, `moveWallet`, `ledger`, `walletBalance`, `initializeWallets` |
| `economy/clubs.ts` | regra financeira dos clubes: `claimClub`, `proposeContract`, `counterOffer`, `acceptOffer`/`rejectOffer`, `marketOriginTerms`, `releasePayment`, `leaveClub`, `changeOwner`, `openSeason`/`closeSeason`, `processPayroll`, `setTransferWindow`, `grantClub`, `initializeClubs`, `validateWages` |
| `economy/contractTerms.ts` | termos do mercado (`MarketKind`: contrato, transferência, empréstimo, rescisão), limites (`CONTRACT_SALARY_MAX` R$ 60.000/semana, `TRANSFER_FEE_MAX` R$ 20.000.000, camisa 1–99), `offerApproval`, `loanWages`, `annualContractEnd`, `activeContract` |
| `economy/loans.ts` | `openLoan`, `requireNoLoan`, `processLoans` (retorno no vencimento; empréstimo inconsistente fica pendente sem parar a folha) |
| `controllers/clubOfferFlow.ts`, `rp/clubOfferUi.ts` | fluxo público de proposta/contraproposta/aceite por botão e modal (prefixo `clube:contrato:`, roteado em `interactionCreate.ts`); revisão numerada por oferta |
| `economy/payroll.ts` | scheduler (ready + a cada 60 s); `nextPayrollAt` persistido |
| `economy/salaryAwards.ts` | ativação/expiração de prêmios salariais por temporada |
| `rp/clubService.ts` | fachada do painel `/clube` (`ServiceResult`) sobre `economy/clubs.ts` |
| `commands/rp/clubeCommand.ts` | painel único `/clube` (sem subcomandos), collector próprio, banner `assets/club-hub-banner.jpg`; opções: Clube e elenco, Assumir clube, Financeiro, Propostas, Contratar ou renovar, Propor transferência, Propor empréstimo, Contratar pela multa, Liberar jogador, Sair do clube, Transferir gestão |
| `commands/rp/previaContratacaoCommand.ts` | `/previa-contratacao`: simulação fictícia (ver registro 04/11) |
| `config/economy.ts` | preços de compra, revenda 1 %, packs, `RESPEC_BASE_PRICE` 10k (1ª grátis), cooldowns |
| `config/clubEconomy.ts` | faixas A–D da Série A (verba única e teto semanal), `OWNER_WAGE_PERCENT` 40, `OPERATING_EXPENSE_PERCENT` 20, `OFFER_TTL_MS` 72 h, `nextPayrollDate` |
| `config/serieA.ts`, `clubStrength.ts`, `clubBanners.ts` | 20 clubes, força inicial 0–3 (editável), banners 1024×341 (`scripts/build-club-banners.cjs`) |
| `controllers/adminEconomyModals.ts` (despachado por `adminFlow.ts`) | ações `economia_temporada`, `economia_janela`, `economia_aporte`, `economia_relatorio`, `money` |

Membros (`dreemyrp_members`): `role` owner/player e `leftAt` (saída); clube em `dreemyrp_clubs` (`ownerId`, `npcConst`; nome único da Série A).

Tabelas: `dreemyeconomy_{wallets,ledger,clubs,seasons,salary_awards,contracts,offers,loans}` (contratos com `shirtNumber`, `releaseClause`, `validUntil`; ofertas com `loanMonths`, `borrowerShare`, `sourceContractId`, `channelId`, `guildId`, `revision`, `counterBy`), `dreemyrp_{clubs,members,invites}`.

## Regras vigentes (resumo; detalhe no registro abaixo)

- Carteira por Discord ID, `balance` BigInt em reais inteiros, R$ 10.000 iniciais **uma vez**; `legacyMoney` guarda o dinheiro antigo. **Todo** gasto/receita passa por `wallet.ts` + ledger transacional. Consultar `/money` de outra pessoa não cria carteira. RP recebe carteira sem registrar time de cartas.
- Clube assume livremente (inclusive sozinho); 1 clube ativo por usuário; até 7 humanos; só os 20 da Série A (estrangeiros são NPC de competição, sem orçamento). `dreemyeconomy_clubs` usa o nome do clube como chave: orçamento/saldo sobrevivem a reset e clubes vagos, sem renovar verba.
- Salário não consome o saldo de transferências: o teto semanal controla contratos; sistema emite só a folha devida; sobra não acumula. Temporada é manual (sem máximo de semanas), sem salário entre temporadas. Chave única usuário/semana impede pagamento duplo; períodos históricos de contrato/membro definem atrasos.
- Transferência: três partes (vendedor, comprador, jogador), janela da staff aberta, saldo conferido no aceite final; vendedor recebe 80 %, 20 % ficam em `expenseReserve` (liquidada ao fechar a temporada). Verba inicial e aporte são isentos.
- **Mercado (11/11)**: oferta persistida 72 h, com **contraproposta** e revisão numerada (só quem recebeu os termos aceita aquela revisão); proposta, contraproposta e aceite são publicados no canal de origem pela fila. Contrato **anual** (`validUntil`, com camisa 1–99 e multa opcional), pago semanalmente nas temporadas abertas; propostas e contratos antigos mantêm o regime por temporada. Compra definitiva, empréstimo e contratação pela multa usam o mesmo fluxo de revisão. O jogador pode pagar a multa da própria carteira ao sair; outro clube pode pagar a multa integral ao clube de origem **durante a janela**, com aceite do jogador.
- **Empréstimo**: 1 a 6 meses dentro do contrato anual de origem; as partes aprovam a divisão do salário; o clube de origem reserva a vaga e o salário original no teto; a folha registra a divisão e o bot restaura o vínculo de origem no vencimento (`processLoans`). Empréstimo inconsistente fica pendente (log + `dreemycards_audit` `loan.blocked`, listado no relatório econômico do `/admin`) sem parar a folha; clube de origem sem dono também deixa pendente.
- Convites antigos `dreemyrp_invites` não contratam nem pagam salário. `/previa-contratacao` continua sendo simulação fictícia.
- Reset da ficha fecha contratos; sucessor com salário acima de 40 % do teto precisa renegociar (anunciado e lançado no ledger).
- Prêmios de competição entram integralmente em transferências, sem reserva de 20 % e sem alterar o teto salarial.
- Ajuste pessoal de dinheiro no `/admin` exige motivo e usa a carteira nova.

## Pendente / não implementado

- Regras de transferência aprovadas em 30/10 (duas janelas automáticas, saída após 10 jogos, rescisão por outro clube a 125 %, máx. 3 trocas por jogador/temporada) continuam **apenas propostas**: a janela é aberta/fechada manualmente pela staff (`setTransferWindow`). A multa rescisória do mercado atual é a `releaseClause` definida em cada contrato, não a regra de 125 %. Plano: `plan/feature-economia-clubes-v1.md`, seção "Pendente — adequar economia ao sistema de transferências aprovado".
- Parcela salarial de receitas de campeonato deverá afetar o teto da temporada seguinte — calibrar quando campeonatos pagarem de verdade.
- Bilheteria e premiação automática além do definido em competições: não implementados.

## Operação

`npm run economy:initialize` (idempotente, uma vez) · `npm run verify:economy` (schema Postgres temporário aleatório via endpoint direto; apaga só ele — **nunca** usar para gerar dados no schema ativo). Ordem após mudança de schema: Node 24 → `prisma:push` → `economy:initialize` → build → reiniciar → `deploy`.

## Testes

`tests/economy.test.ts`, `club-economy.test.ts`, `club-contracts.test.ts`, `club-role-queue.test.ts`, `club-banners.test.ts`, `character-lifecycle.test.ts` (sucessão/contratos).

## Registro datado

### Reforma monetária de 2026-10-09

- Plano e continuidade: `plan/feature-economia-clubes-v1.md`. Leia o registro de progresso antes de continuar. Mudanças locais anteriores de ficha/treino/assets foram preservadas.
- Checkpoint em 2026-10-13: implementação finalizada, build/typecheck/lint e integração em banco isolado aprovados. Em 2026-10-09 o schema foi aplicado e 5 carteiras inicializadas (R$50.000 totais naquele momento). Discord ainda não teve comandos registrados ou processo reiniciado por esta implementação. O plano registra os passos de ativação.
- Carteira: `dreemyeconomy_wallets` por Discord ID, `balance` BigInt em reais inteiros, R$10.000 iniciais **uma vez**, `legacyMoney` guarda o dinheiro antigo. Todos os gastos/receitas passam por `src/economy/wallet.ts` e ledger transacional; não usar `dreemycards_users.money` para lógica atual. RP recebe sem registrar time de cartas. Consultar `/money` de outra pessoa não cria carteira.
- `src/config/economy.ts`: preços atuais de compra; revenda1%; obter1h; packs3k/6k/10k/15k. `RESPEC_BASE_PRICE`10k, primeira grátis.
- `src/config/clubEconomy.ts`: faixas da Série A2026, verba única1m/750k/500k/300k; tetos semanais60k/45k/30k/20k; dono≤40%. Clube assume livremente, até sozinho.
- Salário **não** consome saldo de transferências: teto semanal controla contratos, sistema emite só folha devida, sobra não acumula. Temporada manual, sem máximo de semanas nem requisito de atividade; sem salário entre temporadas. Risco aprovado: emissão máxima685k/semana; staff controla duração.
- `src/economy/clubs.ts`: ofertas persistidas72h, contrato por temporada; transferência exige três partes, janela da staff e saldo no aceite final. Vendedor recebe80%;20% fica em `expenseReserve`, liquidada ao fechar temporada. Verba inicial/aporte isentos.
- `dreemyeconomy_clubs` usa nome real como chave: orçamento e saldo sobrevivem a reset/clubes vagos, sem renovar verba. Reset da ficha fecha contratos; sucessor com salário acima40% precisa renegociar.
- Folha: `src/economy/payroll.ts` no ready e a cada minuto; segunda00h São Paulo (03UTC), `nextPayrollAt` persistido; períodos históricos de contratos/membros determinam pagamentos atrasados; chave única usuário/semana impede duplo pagamento. Transações Serializable com retries.
- `/clube` → **Financeiro**: membros veem resumo, dono/staff veem contratos/lançamentos. Propostas, aceites e recusas ficam em **Propostas**, sem digitar ID; convites antigos `dreemyrp_invites` não contratam nem concedem salário.
- `/admin`: Temporada financeira (abrir/encerrar com confirmação), Janela, Aporte com motivo, Relatório econômico. Ajuste pessoal de dinheiro exige motivo e usa carteira nova.
- Boot inicializa carteiras/clubes idempotentemente. Operação explícita: `npm run economy:initialize`. Após schema usar Node24, prisma:push, initialize, build, reiniciar, deploy. Wrapper prisma:push usa DATABASE_DIRECT_URL opcional ou remove -pooler em hosts Neon; runtime mantém DATABASE_URL.
- `npm run verify:economy`: teste em schema aleatório do mesmo Postgres, via endpoint direto; apaga apenas esse schema ao terminar. Não usar esse script para gerar dados no schema ativo.
- Campeonatos, tabela, bilheteria e prêmios ainda não implementados por decisão do usuário. Parcela salarial de receitas futuras deverá afetar teto da próxima temporada; calibrar essa fase quando campeonatos forem criados.

- Recompensas de cartas: `awardCardsWithStatus` integra entrega, venda de repetidas, débito e cooldown em transação única. `/obter` salva a carta antes da mensagem; o botão Manter só confirma e Vender usa `sellPlayer`, sem pagar repetidas novamente. Falha de Discord/reinício não perde a recompensa já gravada.
- Fechamento financeiro reavalia vencimentos dentro da transação e liquida a folha antes de encerrar. Reset de ficha anuncia e registra o encerramento do contrato de sucessor acima de 40% no resultado e no ledger.


### Decisões pendentes — transferências (30/10/2026)

- Transferências: usuário aprovou duas janelas (rodadas18–21; última partida da temporada até3ª da seguinte), saída após10 jogos ou antes com janela aberta, capitão rescinde com motivo, sem rescisão antes10 com janela fechada, empréstimos somente com janela aberta, máximo3 trocas por jogador/temporada e rescisão por outro clube a125% do valor do jogador. Registrar como regra desejada, não como implementação verificada. Plano de revisão econômica e lacunas: plan/feature-economia-clubes-v1.md, seção “Pendente — adequar economia ao sistema de transferências aprovado”.

