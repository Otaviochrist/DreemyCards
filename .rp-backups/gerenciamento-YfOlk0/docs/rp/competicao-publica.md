# Competições com respostas públicas

As respostas dos comandos de jogadores `/competicao` e `/campeonato` aparecem no canal para todos que têm acesso a ele. Isso inclui lista, classificação, calendário, detalhes da partida, escalação, vagas, ordem dos pênaltis e ações da disputa.

Os botões de tabela e calendário também abrem respostas públicas. O menu do guia `/competicao` continua sendo controlado por quem o abriu; todos podem ler e abrir seu próprio painel.

`/admin` e `/campeonato-admin` continuam privados. Rascunhos não aparecem nas listas públicas, e a prévia administrativa permanece no fluxo de staff.

## Instalar

1. Baixe `competicao-publica.zip` e extraia em `Downloads/Att dreemy`.
2. Na pasta do projeto DreemyCards, execute:

   ```bash
   bash "$HOME/Downloads/Att dreemy/competicao-publica/instalar.sh"
   ```

3. Reinicie sua instância habitual do bot. Se `/competicao` já aparece no Discord, não é necessário registrar comandos novamente. Caso ainda não tenha registrado os comandos do pacote anterior, rode `npm run deploy` também.
4. Teste `/competicao` e `/campeonato listar` em um canal, com outro membro acompanhando. Os resultados devem aparecer para ambos; `/admin` continua privado.

O pacote inclui as atualizações anteriores, preserva os banners, faz backup e executa o build. Não é necessária alteração de schema.
