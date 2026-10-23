# Uma partida por pessoa

Correção preparada sobre o commit 22cf475 do GitHub. Uma pessoa não pode iniciar, aceitar entrada ou aceitar atribuição de narrador em outra partida enquanto participar/narrar uma ativa. Pode continuar jogando com a própria ficha e narrando vários NPCs dentro do mesmo jogo.

- Amistosos ativos continuam reservando seus participantes após 24 horas sem atualização. O tempo não os encerra automaticamente.
- Lobbies ainda expiram em 10 minutos. Jogos encerrados/cancelados e estados já encerrados não reservam participantes.
- A criação do lobby revalida os participantes dentro de uma transação Serializable. Entrada de jogadores, início do lobby e novos narradores têm a mesma proteção. Inícios de jogos agendados e de competição compartilham a checagem. Conflitos de transação são repetidos com uma nova verificação, conforme o wrapper já existente.
- A condição de narrador usa apenas atribuições válidas, em time manual, e não atribuições antigas para NPCs inexistentes.
- A correção não apaga, encerra nem escolhe automaticamente entre partidas duplicadas existentes. A mensagem do erro passa a explicar a necessidade de resolver o vínculo anterior.

## Aplicar no computador do bot

Pare o bot e, na raiz do projeto, execute `node /caminho/corrigir-partida-unica.cjs --check`. Se compatível, execute o mesmo comando sem `--check`. O instalador salva backup e executa o build. Depois, reinicie a instância existente. Não há alteração de schema, dependências nem definição de slash commands.

## Duplicatas já existentes

`node scripts/list-active-rp.cjs` lista os jogos ativos, datas, canais, participantes e andamento, sem alterar dados. Opcionalmente, passe um Discord ID numérico para filtrar. Identifique qual jogo deseja manter antes de qualquer encerramento/cancelamento. Jogos oficiais exigem o fluxo próprio de competição/agendamento; não faça reset geral no banco.

## Validação

Testes automatizados cobrem inatividade acima de 24h, reserva do desafiado, entrada e prontidão bloqueadas, narradores, mesma pessoa com ficha e NPC no mesmo jogo, liberação de jogos encerrados/cancelados/lobbies expirados, jogo oficial legado e revalidação após conflito Serializable simulado. O teste de concorrência simula o conflito; não substitui uma execução com duas conexões reais ao PostgreSQL. Nenhum banco do usuário ou bot em produção foi iniciado/alterado nesta validação.
