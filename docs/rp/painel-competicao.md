# Painel de competição para jogadores

Use **`/competicao`** para navegar pelas competições publicadas do servidor. O painel é público. Os controles pertencem a quem abriu a sessão e duram 10 minutos.

- Ao abrir o comando, escolha a edição. O painel abre na **Classificação**, com abas para **Artilharia**, **Assistências** e **Calendário e rodadas**. **Trocar edição** volta à lista.
- Rankings contam jogadores humanos e excluem a disputa de pênaltis.
- O calendário abre na rodada atual. Use **Anterior** e **Próxima** para navegar entre rodadas. O calendário mostra os confrontos na arte da rodada.

O início usa o banner local do painel e a cor dourada `#C89B3C`. Classificação e calendário mostram a arte da tabela ou da rodada em embed verde `#055D38`. A arte da rodada usa os placares salvos e os escudos monocromáticos.


## Pré-temporada

Edições do modelo **Pré-temporada**, ou edições antigas cujo nome começa com **Pré-temporada**, usam a arte preta e dourada. O **Calendário** mostra jogos pendentes com um X entre os escudos, sem dia ou horário. **Resultados** mostra os placares concluídos, incluindo W.O. com placar registrado. Cada arte mostra até quatro partidas. As setas **←** e **→** trocam a página na mesma mensagem, e **Anterior** e **Próxima** trocam a rodada. Os avisos públicos usam a mesma arte: calendário na publicação e na abertura de rodada, resultados na conclusão. As setas do aviso ficam vinculadas à sessão da pessoa da staff que executou a ação. A classificação de liga ou grupos também usa fundo preto, detalhes dourados e escudos monocromáticos.

A implementação está em `src/competitions/playerPanel.ts`. Para ativar em uma instalação que ainda não tem o comando, faça o build, reinicie o bot e registre os comandos com `npm run deploy`. Para a operação da staff, consulte [Operação das competições](../competicoes-operacao.md).
