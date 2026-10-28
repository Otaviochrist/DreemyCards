# Menções seguras para NPCs

`npc:away:0` identifica um personagem interno, não um usuário Discord. A API rejeita esse valor no campo allowed_mentions.users. O fluxo agora filtra todos os IDs antes de enviar menções explícitas nas respostas do motor de rua e no processamento automático dos amistosos. Para a defesa, usa o controlador humano persistido, quando disponível.

A correção não altera rolagens, cartões, atribuições ou estado da partida. Mantém a correção anterior de seleção do defensor. A instalação aceita tanto o código original conhecido quanto o pequeno ajuste anterior de menções.

Com o bot parado, execute o instalador na raiz do projeto, primeiro com --check. Execute sem --check para instalar com backup, gerar o build e conferir src e dist. O instalador refaz o build mesmo se a fonte já estiver corrigida, para recuperar dist desatualizado.

`node scripts/check-rp-mentions.cjs` mostra a pasta conferida, verifica os dois módulos na fonte e no build e testa o filtro com um ID de NPC e um ID humano. Ele não acessa o banco nem o Discord. Uma conferência bem-sucedida valida os arquivos, não um processo antigo que tenha permanecido aberto; reinicie a instância existente após o sucesso.

Depois use /partida status antes de repetir /passe. Um lance pode ter sido salvo antes de a mensagem falhar. Havendo defesa pendente, use /defender e resolva esse lance. Não precisa recomeçar a partida nem registrar comandos novamente.
