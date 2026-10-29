# Reposição do goleiro e confirmação do defensor

Goleiro que segura uma finalização fica com a posse no1/7 de seu time. Quando sua ficha é conhecida, também fica registrado como portador. O lançamento GK bem-sucedido parte do1/7 para o3/7, com a recepção alta já prevista pelas regras. Chute, cabeceio, falta ou pênalti para fora deixam tiro de meta no1/7. Gol continua saída do meio; empate na defesa do goleiro continua escanteio.

Desarme ou carrinho que recupera o lance mantém o setor invertido da disputa e atribui a bola à ficha vencedora. Interceptação de passe e disputa de cabeceio também conservam a identidade de quem recuperou. O passe seguinte usa esse portador e os dados da própria ficha; a seleção de recebedor permanece disponível. O controle de posse existente bloqueia outro personagem tentando usar a bola.

O motor já usava o dado do defensor indicado; não usava automaticamente a ficha humana do narrador. O que faltava era confirmação explícita no comando e identificação do portador na recuperação. No /defender, o narrador confirma o NPC indicado, sem poder substituí-lo por outra ficha. Quem controla somente a própria ficha humana não ganha esse modal. Nos botões, a etapa Preparar defesa/Rolar já apresenta a ficha indicada antes da rolagem e continua sendo a confirmação do personagem.

Não há mudança de schema nem registro de comandos. Pare o bot, faça --check, instale e reinicie. O pacote leve muda quatro arquivos de código e acompanha testes e documentação. O pacote completo atualizado contém as mesmas correções e as atualizações anteriores.

O goleiro da equipe automática também escolhe lançamento quando segura a bola, em vez de seguir a seleção de ações dos jogadores de linha.
