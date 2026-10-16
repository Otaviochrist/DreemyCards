# Competição em um único painel interativo

O comando público é **`/competicao`**, sem subcomandos. As consultas e ações são feitas no próprio painel por seletores, botões e escolha de jogadores. `/campeonato` deixa de ser registrado. Os comandos administrativos permanecem separados e privados.

## Como usar

1. Abra `/competicao`.
2. Escolha **Classificação**. O painel oferece as competições publicadas; selecione a edição ou clique em Abrir quando houver uma só. A tabela real aparece dentro do painel, com navegação de grupos quando aplicável.
3. Em **Calendário e rodadas**, escolha a competição e a partida. Use Anterior/Próxima para navegar. O painel mostra o confronto, o andamento e as escalações.
4. Em **Escalação**, escolha a partida e selecione os humanos pelo seletor de usuários do Discord, sem copiar IDs. Salvar guarda a lista; Confirmar prontidão marca seu time como pronto. A confirmação continua exigindo o capitão, os jogadores do clube e a data disponível.
5. Em **Ordem dos pênaltis**, selecione um cobrador por vez. A lista mostra a ordem exata. É possível desfazer, limpar e confirmar. Expulsos e jogadores do adversário não são aceitos.
6. Em **Disputa de pênaltis**, escolha a partida e clique em Cobrar ou Defender. Isso prepara sua ação; o dado só é lançado quando você clica em **Rolar**. O motor verifica a vez do cobrador/goleiro.
7. **Vagas e destinos** mostra os destinos já conquistados da edição escolhida.

Todos os resultados ficam públicos no canal. Outro membro pode clicar para abrir sua própria navegação pública, sem reutilizar a seleção de jogadores de outra pessoa. Painéis expiram após dez minutos de inatividade e podem ser reabertos. O banner e o dourado são mantidos.

## Instalação obrigatória para esta mudança

1. Baixe `competicao-interativa.zip` e extraia em `Downloads/Att dreemy`.
2. Na pasta do seu projeto DreemyCards, execute:

   ```bash
   bash "$HOME/Downloads/Att dreemy/competicao-interativa/instalar.sh"
   npm run deploy
   ```

3. Reinicie a instância existente do bot. Esta etapa carrega o novo fluxo de botões e seletores.
4. Envie **um novo `/competicao`**. O rodapé deve dizer **Painel interativo · respostas públicas**, e Classificação deve oferecer a seleção de competição em vez de instruir a usar outro comando.

O registro é necessário para remover o comando `/campeonato` antigo do escopo configurado. O instalador faz backup, preserva os banners existentes e executa o build. O pacote inclui as atualizações anteriores, inclusive o Brasileirão com vinte clubes.

## Sobre mensagens antigas privadas

O Discord não permite mudar uma resposta já enviada de privada para pública. Abra um painel novo após atualizar e reiniciar. Os seletores antigos do guia, quando reconhecidos pelo novo código, abrem uma nova resposta pública com o fluxo interativo.

## Verificação

Os testes locais percorrem seleção de edição, tabela real, calendário e partida, escalação sem envio antecipado, confirmação, ordem dos cobradores, erros recuperáveis, proteção de rascunhos/servidor, navegação por outro membro e migração de painéis privados antigos. A disputa aguarda Rolar, valida a vez e conserva a partida original se o painel principal mudar de seleção.

Nenhum jogo de produção é criado ou alterado pela verificação local. A confirmação no Discord depende de instalar, registrar os comandos e reiniciar.
