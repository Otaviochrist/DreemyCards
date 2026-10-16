# Painel de competição para jogadores

Use **`/competicao`** para abrir o guia em embed com banner e menu, no estilo dos painéis `/help` e `/admin`. Não exige cargo administrativo.

O menu reúne as oito opções públicas: encontrar competições (`listar`), classificação (`ver`), calendário (`jogos`), detalhes do confronto (`jogo`), escalação (`escalar`), vagas (`vagas`), ordem dos pênaltis (`ordem-penaltis`) e cobrar/defender na disputa (`penalti`).

Cada página explica os campos obrigatórios, mostra a sintaxe do comando e informa quem pode usá-lo. A diferença entre ID da competição e ID do jogo é explicada. As páginas de capitão explicam os jogadores e a confirmação; pênalti de disputa e pênalti durante a partida têm instruções distintas.

O painel é um guia: escolha o assunto e execute o comando exibido quando desejar consultar ou jogar. Navegar não escala jogadores nem cobra pênaltis. A resposta é pública no canal; o menu fica disponível por 10 minutos e é controlado por quem abriu o painel. Outros jogadores podem abrir o próprio `/competicao`. Depois, basta abrir `/competicao` novamente.

## Visual

- Embed dourado `#C89B3C`, escolhido para combinar com o troféu da foto enviada.
- Banner horizontal 3:1, 2172×724, adaptado da foto da comemoração e anexado ao próprio embed.
- A imagem permanece visível ao trocar de página. O envio usa um arquivo local, sem depender de um endereço externo.
- Títulos, citações em itálico e seletor por assunto seguem o estilo dos painéis existentes.

O `/help` também indica o novo comando na página de Competições.

## Instalar

1. Baixe `painel-competicao.zip` e extraia em `Downloads/Att dreemy`.
2. Na pasta do seu projeto DreemyCards, execute:

   ```bash
   bash "$HOME/Downloads/Att dreemy/painel-competicao/instalar.sh"
   npm run deploy
   ```

3. Reinicie a instância habitual do bot e envie `/competicao` no Discord.

O pacote inclui as atualizações anteriores e reconhece a instalação do Brasileirão. O instalador verifica a versão, cria backup, preserva banners existentes e gera o build. O novo banner fica em `assets/competition/competicao-banner.png`. Não é necessária alteração de schema.

## Verificar

Abra o painel com um membro comum, troque entre Classificação e Escalação e confirme a imagem e o dourado. As oito opções devem explicar os comandos públicos. O teste local cobre a abertura, navegação, manutenção do anexo, encerramento do menu e limites dos embeds; a verificação ao vivo depende da instalação, registro do comando e reinício.
