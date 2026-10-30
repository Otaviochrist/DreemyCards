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

O produto é um PNG publicado no Discord, renderizado com o Canvas existente. O resumo mede **1600 × 1320**; Estatísticas usa **960 × 1480**; Eventos usa **960 × 1040–1860**, com altura adaptada à quantidade de eventos (até oito por página). As abas mantêm seus contratos de interação. As versões verticais melhoram a leitura no celular; uma imagem não possui responsividade de página web. O conteúdo também está disponível em texto e os anexos recebem descrição alternativa.

A identidade usa azul-marinho, superfícies azuis profundas, amarelo Dreemy e cores contextuais dos clubes. Mantém `assets/dreemy-logo.png`, escudos proporcionais e fallback local. A fonte Barlow Condensed SemiBold é distribuída localmente com licença OFL; Noto Sans continua no corpo. Tokens e dimensões ficam em `src/ui/overviewTheme.ts`; apresentação pura, desenho, assets, gráfico e composição estão separados em módulos `overview*`. A fachada `matchMomentum.ts` mantém os exports anteriores.

O eixo representa a sequência registrada, com separação dos períodos, sem inventar minutos. A fórmula existente em `matchOverview.ts` não foi alterada: finalização pesa 12, mais 18 no alvo, 12 por gol e 3 por setor além do quarto; drible mantido pesa 12 mais 3 por setor perigoso; corrida mantida pesa 6 mais 4 por avanço e 2 por setor perigoso; passe completo pesa 1 mais 3 por avanço e 2 por setor perigoso. A pressão anterior do time pesa 0,55 e a adversária 0,3; perda sem gol/finalização aplica 0,15. Reinicia nos períodos, após gol e tiro de meta. O gráfico usa a diferença limitada a ±100, agregando séries densas em até 280 barras.

Gols e cartões são associados à sequência efetivamente registrada e ao lado do time. Lesões pós-jogo e cobranças da disputa ficam na lista de eventos, sem inventar pontos no gráfico. Pênaltis aparecem separados do placar principal. Sem tentativas, a taxa mostra “Sem tentativas”; sem dados, mostra indisponibilidade. Não calcula xG, minutos reais ou posse por tempo a partir de ações.

O cache de PNG continua limitado a 16 imagens/16 MB, com renderização serializada. Inclui a visualização e o contexto da partida na chave, sem invalidar por campos internos de entrega. Não é garantia de capacidade de produção.

## Persistência e publicação

A publicação só fica disponível depois da última resposta defensiva, prorrogação/disputa e efeitos oficiais de encerramento. Um processo periódico recupera overviews pendentes após reinício. Usa aquisição concorrente no banco e nonce estável no Discord para reduzir publicação duplicada. Erros de envio permitem nova tentativa depois de cinco minutos. O bot precisa poder enviar embeds e anexos no canal.

A mensagem publicada e os botões consultam a partida persistida. Troca de narrador não muda a identidade do autor/assistente. Não altera schema nem exige `prisma:push`.

Partidas antigas não têm histórico retroativo. Se o acompanhamento começar com o jogo em andamento, o overview sinaliza registro parcial. O fluxo avulso antigo de `/partida iniciar` também sinaliza registro parcial, pois ainda não fornece a sequência completa das ações adversárias; seus números representam apenas o que foi registrado. A coleta completa funciona no motor de amistosos e competições. Resultados administrativos e simulações por placar não recebem uma linha do tempo inventada.

## Ativação e teste

Com Node 24, execute `npm run check`, `npm run format:check` e `npm run build`. Reinicie a instância existente para ativar os arquivos compilados. Esta alteração não muda schema nem definição de slash commands; não exige `prisma:push` ou novo registro de comandos.

Para gerar cenários locais sem banco ou Discord: `node -r tsx/cjs scripts/preview-overview.ts`. As imagens em `docs/previews/overview-premium/` usam dados ilustrativos. O relatório de continuidade está em `plan/feature-overview-premium-v1.md`; a validação está em `docs/overview-premium-validacao.md`.

Teste no Discord uma partida nova e confira as três abas, permissões de anexos, paginação e leitura em celular. Confira assistência após passe e sua limpeza após perda de posse. Reinicie antes de terminar outra partida para conferir recuperação. Essa verificação operacional não foi executada pelo agente nesta entrega.
