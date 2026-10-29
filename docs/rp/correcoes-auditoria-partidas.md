# Correções da auditoria PvP/PvE — 29/10/2026

Este pacote mantém as regras, os banners, o resumo horizontal e a comemoração de gol da atualização anterior. Não altera o schema, não concede prêmios e não cria/cancela partidas durante a instalação.

## Defeitos corrigidos

1. **PvE com sete humanos:** a cobrança de falta por passe é reconhecida como lance sem oposição tanto no motor quanto na seleção automática. Não depende da existência de um NPC no time humano. Passe que falha continua tendo o resultado normal de passe para fora.
2. **Gravações legadas concorrentes:** saveMatch recebe o estado original da ação. Se o jogo mudou, a gravação antiga é recusada, sem voltar placar ou posse. Atualizações de publicação concorrentes são mescladas; uma falha de revisão retenta só a persistência quando a mudança foi exclusivamente de entrega. Não rerrola o motor.
3. **Falha no anúncio automático:** o texto e a identificação do anúncio ficam salvos junto da ação em botDelivery. O worker tenta a entrega novamente sem executar a jogada outra vez. Reserva, nonce e reconciliação por histórico reduzem duplicação após interrupção. A janela de reação começa quando a entrega é confirmada, não na primeira tentativa. Defesa de uma pendência nova ainda não entregue é bloqueada. Partidas encerradas com mensagem automática pendente também são recuperadas.
4. **Fila de gols:** a seleção percorre páginas em ordem estável e consome o lote somente em partidas elegíveis. Pendências adiadas ou reservadas não ocupam todas as vagas de uma rodada. A ordem dos gols da mesma partida permanece preservada.
5. **Configuração de deploy:** DISCORD_CLIENT_ID é normalizado e precisa ser um identificador numérico antes da chamada ao Discord. Erros de configuração não exibem tokens.
6. **Documentação:** instruções atuais de operação e inventário foram separadas dos registros históricos. A memória e o manifesto de produção precisam ser conferidos na instalação real; este snapshot não inclui squarecloud.app.

## Compatibilidade e limitações

Os campos novos ficam no JSON já existente da partida. Pendências anteriores, sem botDelivery, continuam aceitando defesa conforme o comportamento anterior; o patch não inventa retroativamente anúncios perdidos antes da instalação. Para essas pendências, consultar /partida status e responder pelo comando continua disponível.

A entrega automática tenta novamente com intervalo crescente, limitado a cinco minutos por intervalo. Não descarta o lance quando o canal fica indisponível. Se o histórico necessário exceder mil mensagens ou faltar permissão de leitura, mantém a entrega pendente para revisão em vez de reenviar às cegas. Conferir os logs [amistoso] nesses casos. Repetir a mesma ação ofensiva não é a forma de recuperar uma entrega.

Não foram adicionadas regras de lesão por contato, encerramento por todos expulsos ou mudanças no botão Rolar no lugar. A ordem estrita entre mensagens de serviços diferentes (lance, comemoração, resumo) não foi redesenhada nesta correção.

## Verificação

Há testes de regressão para cobranças com sete humanos, reinício durante entrega, falha de rede, confirmação perdida, concorrência de envio, conservação da rolagem, relógio da defesa, gravação legada obsoleta e paginação da fila. O arquivo VERIFICACAO.json do pacote contém os resultados finais dos checks.

As mesmas sementes do ensaio de auditoria passaram a concluir as 30 partidas PvE; os ensaios de 30 partidas PvP e 100 partidas automáticas também concluíram. São simulações do motor, sem ligação ao Discord ou banco de produção. Não substituem um teste num amistoso no servidor.

## Instalação

O instalador confere hashes antes de escrever, aceita finais de linha Windows e cria backup em .rp-backups. Extraia o pacote fora do projeto e execute o instalador estando na raiz de DreemyCards. Pare a instância antes de instalar.

    node CAMINHO/instalar.cjs --check
    node CAMINHO/instalar.cjs

Com build concluído, reinicie a instância existente. As correções desta auditoria não mudam a definição dos comandos e não exigem deploy nem prisma:push. Se ainda não instalou as atualizações anteriores de /goleiro e /defender, registre essas opções com npm run deploy uma vez antes de reiniciar.
