# Defesa do NPC e expulsão da ficha humana

O seletor de personagem oferecia todos os personagens controlados, mesmo quando a oposição pendente já exigia um NPC específico. Ao escolher outro, o controlador correto recebia a mensagem genérica de que a defesa pertencia a ele mesmo.

A defesa agora usa o `pendingDefenderId` do lance. Se o narrador controla esse NPC apto, a intenção já é encaminhada para a ficha correta e oferece o botão Rolar; não há uma escolha enganosa entre personagens que não podem responder. Sem o controle do NPC exigido, a autorização continua bloqueada. A ficha humana expulsa não entra nos candidatos. Sua expulsão não impede narrar um NPC apto.

O status e o erro identificam separadamente o personagem e seu narrador. Defesas humanas preservam as regras de companheiro após três minutos; defesas de NPC continuam exigindo o narrador atribuído. Nenhuma rolagem, cartão ou dado persistido é alterado pela instalação.

Instalação: com o processo parado, na raiz do projeto, execute `node /caminho/corrigir-defesa-npc.cjs --check` e depois o mesmo sem `--check`. O instalador cria backup e executa o build. Reinicie a instância existente e envie `/defender` novamente na mesma partida. Não precisa de deploy, alteração de schema ou começar outro jogo.

O instalador aceita as versões conhecidas do seletor, incluindo a correção de partida única, preservando essa checagem. Se o arquivo divergir, recusa antes de sobrescrever. Inclui testes de narrador com ficha humana expulsa, escolha do NPC indicado apesar de múltiplas atribuições, bloqueio de NPC expulso e identificação do defensor.
