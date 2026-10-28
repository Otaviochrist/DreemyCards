# Comemoração de gol

Cada gol novo e confirmado gera outra mensagem no canal da partida. A primeira parte traz o hero (1200×220) com os dois escudos, nomes e placar daquele gol. A segunda traz a comemoração, autoria e assistência em bloco de citação e itálico, seguida pelo banner `assets/action-banners/gol.png`.

A assistência só aparece quando foi registrada. NPCs usam sua identidade própria, sem mencionar o narrador como autor. Não faz ping automático. Cores e escudos usam a mesma apresentação dos clubes no resumo final; partidas sem clube registrado usam Casa/Fora e identificação C/F.

O placar do hero é um snapshot no evento de gol. Um gol publicado após outro não passa a mostrar o placar mais recente. Gols de falta, pênalti durante a partida, cabeceio e chute usam o mesmo evento confirmado. Cobrança convertida na disputa de pênaltis não aumenta o placar da partida e não gera este aviso. Não há comemoração de chute pendente, defendido, para fora ou jogo cancelado.

A pendência é salva no JSON do evento com a própria ação do jogo, sem alterar schema. Um worker a cada três segundos envia os gols novos em ordem, com dois segundos de espera inicial para que a mensagem do lance seja apresentada primeiro. Gols anteriores à instalação não são reenviados. Cada mensagem usa dois embeds no mesmo envio: hero acima, texto e banner abaixo.

A publicação reserva o evento por token e comparação de updatedAt, registra ID da mensagem e faz retentativas com intervalo crescente. Após interrupção, o nome único do anexo do hero e o nonce permitem procurar uma publicação anterior antes de reenviar. Busca limitada a 1000 mensagens; histórico maior ou ausência de permissão de histórico conserva a falha para revisão, sem repetir às cegas. Depois de seis falhas a pendência permanece marcada como failed, com erro no próprio evento. Nada disso interfere nas estatísticas, nos rankings ou nos dados do gol.

A assinatura do estado usada pelos botões de rolagem ignora apenas os metadados de entrega da comemoração, mantendo as validações de placar, posse, personagem, rolagem e fase da partida. A confirmação da publicação relê o estado e mescla apenas a entrega do evento para não desfazer um lance posterior.

Canvas gera o hero em memória. O banner é um arquivo fixo e não se cria um novo arquivo no disco para cada gol. Este pacote inclui todas as mudanças da atualização anterior de partidas; não precisa instalar os dois pacotes. Pare o bot, faça --check, instale e reinicie a instância existente. Se já registrou as novas opções de /goleiro e /defender da atualização anterior, não precisa repetir deploy por causa da comemoração. Se esta é a primeira instalação do pacote de partidas, rode npm run deploy após o build.
