# Narradores de NPC — primeira entrega

## Operação

- Amistoso: no lobby, use **Narradores · Casa/Fora** antes de marcar pronto. O painel continua disponível após o início.
- Competição: após confirmar as escalações, a mensagem de abertura oferece os mesmos botões. Configure os narradores antes do primeiro lance. `/partida status` reabre o painel.
- Só o capitão do respectivo time e administradores reconhecidos pela configuração do bot atribuem ou removem narradores.
- Escolha um NPC e uma pessoa. O convite aparece no canal da partida, dura dez minutos e exige aceite da pessoa indicada. Um convidado externo não precisa de ficha própria.
- Um narrador pode ter vários NPCs. Cada NPC tem um único narrador. A troca só ocorre no aceite; remover o narrador faz o NPC aguardar substituição.
- Quem está jogando ou narrando pelo adversário não pode narrar este time.
- Para narradores, os comandos de bola existentes abrem o modal **Quem executará o lance?**. A ficha humana e os NPCs são opções distintas; passes e reposições também permitem escolher o recebedor. O botão **Rolar** permanece necessário quando a ação exige dado.
- Nos botões de defesa e de disputa de pênaltis, o personagem já indicado no lance é usado. Apenas seu controlador pode atuar por um NPC.
- Cada personagem usa a própria ficha. A expulsão do humano não impede narrar seus NPCs; a expulsão de um NPC não afeta os demais personagens.
- NPCs aliados não assumem ações automaticamente por ausência do narrador. O adversário sem humanos permanece automático.

## Reinício, troca e concorrência

Atribuições e convites ficam no JSON da partida, sem mudança de schema. Identidades, cartões, posse e rolagens ofensivas pendentes são preservados. Trocar um narrador não sorteia novamente o ataque adversário. O novo responsável prepara a defesa pelo botão da jogada existente.

Modais e botões pessoais ainda não rolados expiram após dez minutos e não sobrevivem ao reinício do processo; basta enviar o comando novamente. Alterações de atribuição invalidam escolhas anteriores. A atualização da partida usa a verificação concorrente já existente.

Partidas antigas preservam o comportamento anterior até serem configuradas pelo painel de narradores. Novas partidas recebem explicitamente o modo manual ou automático de cada time.

## Instalação

Extraia o ZIP. Com o terminal aberto na pasta do bot, execute `node "CAMINHO/DO/PACOTE/instalar.cjs" --check` e, se compatível, o mesmo comando sem `--check`. O instalador valida todos os arquivos antes de gravar, aceita LF/CRLF, guarda cópias anteriores e executa o build. Exige Node 24 e dependências já instaladas. Não registra comandos nem altera o banco. Reinicie a instância existente após instalar.

Se a versão for incompatível, nenhum arquivo é substituído. Não force a aplicação sobre outra base.

## Escopo e validação

Esta entrega implementa atribuição, aceite, substituição, seleção de personagens e integração com ações, defesas e pênaltis no motor de amistosos/competições. A abertura de um jogo oficial ainda confirma as escalações antes de oferecer o painel de narradores; a configuração é feita antes do primeiro lance, não em um novo lobby de competição.

A consolidação do PvE antigo de `/partida iniciar`, a uniformização da fórmula de força desse fluxo e a ampliação das decisões da IA continuam para a próxima etapa. Esta entrega não afirma equivalência completa entre os dois caminhos de PvE.

Os testes automatizados verificam permissões por personagem, convidados sem ficha, expulsões, seleção e retomada dos comandos, isolamento de contextos, troca durante defesa, dados preservados e separação de automação. A validação ao vivo no Discord continua necessária, especialmente para os modais e a recuperação das mensagens após reiniciar a instância.
