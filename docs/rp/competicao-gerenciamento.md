# Gerenciamento guiado de competições

Todas as operações ficam em `/admin` → **Gerenciar competições**. Não existe slash `/campeonato-admin`. Os jogadores continuam usando o painel público `/competicao`.

```mermaid
flowchart LR
  A[Modelo e temporada] --> B[Clubes e forças]
  B --> C[Regras e desempates]
  C --> D[Vagas]
  D --> E[Prêmios]
  E --> F[Revisão e publicação]
  F --> G[Liberação da rodada]
  G --> H[Partidas e pendências]
  H --> I[Concluir rodada]
  I --> G
  I --> J[Revisão e encerramento]
```

## Instalar no Windows ou Linux

Extraia o conteúdo de `gerenciamento-competicao.zip` em `Downloads/att dreemy`. Entre na pasta do bot (onde está `package.json`). No Windows, tanto PowerShell quanto Git Bash aceitam:

```text
node "C:/Users/ohchrist/Downloads/att dreemy/gerenciamento-competicao/instalar.cjs"
```

No Linux, use o caminho equivalente até `instalar.cjs`. O instalador exige Node 24+, Git e dependências já instaladas (`npm ci`). Ele confere a versão antes de aplicar, salva cópia em `.rp-backups`, preserva imagens existentes, executa o build e prepara o banco de forma aditiva. Usa as variáveis existentes do `.env`; não pede tokens pelo chat.

A preparação adiciona a coluna JSON `workflow` às edições e a tabela de bônus salariais `dreemyeconomy_salary_awards`. Não usa `db push`, não remove tabelas e não altera placares, contratos ou saldos anteriores. Pode ser repetida:

```text
npm run competitions:prepare-wizard
```

Depois, reinicie a instância existente do bot. Se ainda não instalou a atualização que retirou os slash administrativos antigos, execute também `npm run deploy` no mesmo escopo de registro usado anteriormente. Esta atualização não cria slash novos.

## Criar ou retomar

Escolha uma edição existente ou **Criar nova edição**. O catálogo fica em `src/config/competitionTemplates.ts` e começa com Brasileirão: vinte clubes brasileiros e constantes preenchidas. Os campos de criação são seleções de competição, temporada e canal; não há nome/formato livres nem canal de negociações.

Edições antigas recebem a opção **Conferir ativação**. Ela preserva resultados e pagamentos e estabelece a rodada de controle pelo último jogo iniciado/concluído. Pendências anteriores aparecem no painel; não são apagadas nem resolvidas automaticamente. Um rascunho antigo sem participantes precisa ser substituído por uma nova edição de um modelo cadastrado.

O roteiro atual atende ligas de pontos corridos; o modelo disponível é Brasileirão. Outros formatos só devem entrar no catálogo com seu roteiro correspondente no código.

## Preparação

1. **Clubes e forças:** confira todos os participantes; selecione um clube se quiser mudar a constante de 0 a 5. Confirme a lista.
2. **Regras:** o Brasileirão começa em turno e returno, 3 pontos por vitória e 1 por empate. É possível escolher turno único e a ordem dos critérios (vitórias, saldo e gols). Igualdade após todos os critérios exige ordem explícita da staff no final.
3. **Vagas:** informe faixa de posições, nome, cor e destino (competição ou divisão). Faixas não podem se sobrepor. É obrigatório configurar e confirmar ou escolher **Sem vagas**.
4. **Prêmios:** cada posição recebe dois valores independentes, em reais inteiros. Transferências é crédito único; salarial é aumento do teto semanal da próxima temporada financeira. Um dos valores pode ser zero. A ausência de premiação exige escolher **Sem premiação**.
5. **Revisão:** confira canal, clubes/forças, regras, vagas e os dois destinos dos prêmios. Resumos longos também ficam completos no arquivo anexo. **Conferir publicação** gera uma prévia com confirmação. Publicar fixa a configuração; nenhuma rodada é liberada automaticamente.

Cada alteração é persistida. Voltar a uma etapa ou reiniciar o bot não perde o trabalho confirmado. Telas antigas não sobrescrevem alterações feitas por outro administrador. Confirmações duram dez minutos e são vinculadas a autor e servidor.

## Rodadas e partidas

- A staff confirma **Abrir próxima rodada** e **Concluir rodada**. O painel mostra confrontos, resultados, atrasados e bloqueios. A rodada termina pela ação confirmada da staff, sem W.O. por relógio.
- **Humano × humano:** pode ficar pendente até o fim da rodada seguinte. Um jogo da 21 permite liberar a 22, mas bloqueia concluir a 22/abrir a 23 enquanto permanecer pendente.
- **Pelo menos um lado totalmente bot:** precisa ser resolvido na própria rodada.
- A ordem entre jogo atrasado e atual é livre. Cada humano só participa de uma partida ativa por vez; outros jogadores podem jogar simultaneamente.
- Clubes com dono ou membros humanos ativos continuam humanos quando o capitão está offline ou ainda não escalou.
- Capitães confirmam escalações no `/competicao`. Em **Gerenciar partidas**, a staff também pode escolher o lado, selecionar 1 a 7 membros aptos e confirmar em nome do clube. As duas equipes humanas precisam estar prontas; contra bot, basta o lado humano.
- O canal oficial recebe abertura/conclusão de rodada, atrasos, placares, classificação e encerramento. Autor e motivo administrativos ficam no **Histórico da staff**.

## Simulação e resultado administrativo

A simulação é rápida e apresenta forças, placar final e responsável. Atualiza a tabela sem conceder XP, lesões ou recuperação. Não modifica o motor dos jogos disputados.

**Simular jogos entre bots** lista e resolve somente confrontos com ambos os lados totalmente bots, nas rodadas liberadas. Com humanos, a staff usa a simulação individual. Um clube humano sem escalação não entra no lote por esse motivo.

Partida ao vivo exige **Interromper e simular** ou **Interromper e registrar placar**, com motivo e confirmação. Se houver novo lance enquanto a prévia de interrupção está aberta, é preciso conferir outra vez. Prévia cancelada não permite sortear outro placar da mesma versão do jogo.

| Diferença de força | Favorito | Empate | Mais fraco |
| --- | ---: | ---: | ---: |
| 0 | 35% | 30% | 35% |
| 1 | 45% | 30% | 25% |
| 2 | 55% | 25% | 20% |
| 3 | 65% | 20% | 15% |
| 4 | 70% | 20% | 10% |
| 5 | 75% | 15% | 10% |

Sem vantagem de mando. Com forças iguais, ambos têm 35%. As constantes são as da edição, também para clubes humanos.

Resultados manuais mostram placar anterior e novo, pedem motivo e confirmação e recalculam a tabela. W.O. é 3–0 ou 0–3. A operação não concede XP novamente.

## Encerrar e premiar

Conclua a última rodada com todos os jogos resolvidos. Se houver igualdade nos critérios, use **Resolver igualdade final**; escolhas são salvas. Abra **Conferir encerramento e prêmios**, revise campeão, vagas e valores por posição e confirme.

Os vinte clubes nacionais recebem premiação mesmo sem dono humano. O pagamento de transferências entra uma vez no saldo do clube. O bônus salarial fica pendente até a próxima abertura de temporada financeira, aumenta o teto semanal durante essa temporada e expira no fechamento, preservando o teto base. A regra existente do dono (até 40% do teto) acompanha o teto vigente; nenhum contrato é reajustado automaticamente. `/clube` → **Financeiro** informa bônus incluído no teto e bônus reservado para a próxima temporada.

Depois de encerrar, uma alteração de placar exige **Revisão excepcional**. Ela apresenta a nova classificação e mantém os valores já pagos. Em seguida, **Conferir diferenças de premiação** apresenta os ajustes a confirmar separadamente. Não repete os prêmios inteiros. Retiradas que causariam saldo negativo ou teto incompatível com contratos ativos são bloqueadas.

Bônus de temporada financeira já encerrada não é reativado; a revisão mostra a diferença nominal e preserva salários históricos. Direitos já vinculados a outra edição exigem rever o destino antes de concluir a conciliação.

## Validação reproduzível

```text
npm run typecheck
npm run lint
npm test -- --runInBand
npm run build
```

`npm run verify:competition-workflow` exige `COMPETITION_TEST_DATABASE_URL` apontando para um PostgreSQL de teste. O verificador cria um schema aleatório, exercita upgrade aditivo, etapas, 380 jogos/38 rodadas, atrasos, staff, concorrência de pagamentos, ativação/expiração salarial, revisão e navegação pelo controlador; remove apenas esse schema ao terminar. Não usa automaticamente o banco de produção do `.env`.
