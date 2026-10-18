# Overview final de partida

O bot publica um overview no canal da partida após o encerramento, normalmente em até 15 segundos. A mensagem tem **Resumo**, **Eventos** e **Estatísticas**, com consulta pública no servidor da partida. Não cria comandos slash.

## Registro e regras

O histórico é salvo no JSON da partida, junto do resultado da ação. Intenções, previews, espera, cliques rejeitados e respostas defensivas não geram uma segunda ação de posse. Cabeceio em duas etapas só é contabilizado depois da defesa do goleiro. A contagem não altera mínimos, dados ou probabilidades do jogo.

- Gol: jogador/NPC que finalizou, com o último companheiro a completar um passe para ele como assistente. Domínio, corrida e drible mantêm o candidato; um novo passe o substitui. Perda da posse, interrupção por falta, término do período e finalização encerram a ligação. Lateral, escanteio, passe de cabeça e lançamento do goleiro podem dar assistência. Gol sem candidato válido aparece sem assistência.
- Eventos: gols, faltas, amarelos, vermelhos, segundo amarelo seguido da expulsão, cobranças da disputa de pênaltis e lesões. A ordem do registro é preservada; cada evento em jogo exibe período e lance do relógio do RP.
- Lesões: são as lesões já calculadas pelo sistema no encerramento oficial. São identificadas como **Pós-jogo**, com o afastamento em jogos. Não foi criado um sistema de lesão por carrinho durante o lance. Amistosos de rua continuam sem gerar novas lesões.
- Posse por ações: ações ofensivas do time / total de ações ofensivas registradas. Inclui passe, domínio, corrida, drible, cabeceio, finalização e cobrança/reposição. Uma ação que perde a posse conta para quem a iniciou. Não conta fechar o ângulo, responder à defesa, esperar nem a disputa de pênaltis. Sem ações, mostra um traço, não uma porcentagem inventada.
- Estatísticas: ações, finalizações, chutes no alvo, defesas do goleiro (incluindo desvio para escanteio), passes certos/tentados, dribles certos/tentados, recuperações em disputa, escanteios cobrados, faltas e cartões. Uma bola para fora não vira defesa do goleiro. Um segundo amarelo incrementa amarelos e vermelhos.

## Momentum e visual

Imagem PNG de 1200 × 760, gerada pelo Canvas já usado no projeto. Casa fica acima da linha, Fora abaixo. Os escudos usam a URL congelada na escalação ou o catálogo local; as cores são extraídas dos pixels, com ajuste de luminosidade para diferenciar tons parecidos. Amistosos sem identidade de clube usam Casa/Fora com identificadores e cores padrão. O logo vem de `assets/dreemy-logo.png`.

O eixo representa a sequência de ações, com separação dos períodos; não inventa minutos. A pressão estima ameaça recente, separada da posse: base 3; passe completo/corrida bem-sucedida 9; drible vencido 14; finalização 22; +5 por setor avançado e +4 por setor a partir do quinto. A pressão anterior do time pesa 0,62 e a adversária 0,5. Perda da bola sem gol aplica fator 0,45. O valor do gráfico é a diferença das duas pressões, limitada por uma escala de 100. Os pesos podem ser recalibrados em `matchOverview.ts`.

Gols e cartões aparecem no lado do respectivo time; a cruz indica lesão no pós-jogo. A disputa de pênaltis fica nos eventos e no placar separado, sem gerar barras de pressão ou estatísticas de finalização do tempo de jogo.

## Persistência e publicação

A publicação só fica disponível depois da última resposta defensiva, prorrogação/disputa e efeitos oficiais de encerramento. Um processo periódico recupera overviews pendentes após reinício. Usa aquisição concorrente no banco e nonce estável no Discord para reduzir publicação duplicada. Erros de envio permitem nova tentativa depois de cinco minutos. O bot precisa poder enviar embeds e anexos no canal.

A mensagem publicada e os botões consultam a partida persistida. Troca de narrador não muda a identidade do autor/assistente. Não altera schema nem exige `prisma:push`.

Partidas antigas não têm histórico retroativo. Se o acompanhamento começar com o jogo em andamento, o overview sinaliza registro parcial. O fluxo avulso antigo de `/partida iniciar` também sinaliza registro parcial, pois ainda não fornece a sequência completa das ações adversárias; seus números representam apenas o que foi registrado. A coleta completa funciona no motor de amistosos e competições. Resultados administrativos e simulações por placar não recebem uma linha do tempo inventada.

## Instalação e teste

Com Node 24 e dependências instaladas, extraia o pacote e, no terminal dentro de DreemyCards, rode `node "CAMINHO/overview-rp/instalar.cjs" --check`. Se compatível, repita sem `--check`. O instalador aceita as bases anteriores reconhecidas com ou sem a atualização de narradores, guarda backup e faz o build. Arquivos desconhecidos são recusados antes da escrita. Assets existentes são preservados. Reinicie a instância existente; não é necessário registrar slash commands novamente.

Teste uma partida nova. Complete um passe, domine e finalize; confira gol e assistência. Faça uma perda de bola e verifique que o passe anterior não gera assistência no próximo ataque. Confira os lados, cartões e números nas três abas ao terminar. Reinicie o bot antes de terminar outra partida para verificar persistência. A imagem `overview-preview.png` do pacote usa dados ilustrativos e não representa um jogo real.
