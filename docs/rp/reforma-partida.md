# Partidas: regras e resumo horizontal

## Regras

- Primeira resposta a chute: Ignorar, Desarme ou Carrinho. Ignorar não rola dado: chute abaixo da mínima vira tiro de meta; chute válido ainda aguarda goleiro. Não permite ignorar passe, cabeceio ou defesa GK.
- O desarme/carrinho é resolvido antes de encerrar um chute abaixo da mínima. Defesa vencedora recupera em jogo; carrinho conserva o custo extra e riscos de falta/cartão. A mínima do chute continua necessária para alcançar o goleiro.
- Falta batida ao gol responde com defesaFalta; cobrança por passe não tem duelo de desarme. Lançamento GK não tem desarme; a recepção pode ter domínio ou disputa de cabeceio.
- Lançamento GK não usa nem ativa o bloqueio de passes longos consecutivos. Continua sendo uma distribuição com recepção alta e estatística de passe.
- /goleiro tipo:Defesa GK responde à finalização pendente com o atributo próprio (defesaGk, defesaFalta ou defesaPenalti). Não abre um novo ataque nem substitui o defensor designado.
- Vantagem no próprio lance: passe completado ou disputa ofensiva vencida acima da mínima continua apesar de contato faltoso. Sem sucesso ofensivo, cobra falta/pênalti normalmente. Não existe janela de próxima ação ou retorno após um chute válido defendido: a oportunidade ofensiva já foi concretizada.
- Cartão e falta são registrados uma vez ao concluir a ação. Na finalização dividida em marcador e goleiro, os dados da infração ficam persistidos até a defesa GK. Reinício não perde a infração.
- Não foi criado sistema de lesão por contato nem comando para rolar lesão. O registro pós-jogo existente foi preservado. A solicitação de lesão posterior ao contato precisa de definição separada.

## Imagem

Canvas nativo, 1600px de largura, altura entre 1162 e 1278px conforme eventos. Estatísticas e eventos lado a lado, gráfico abaixo; oito eventos por página, navegação no botão Eventos. Os nomes são snapshots do Discord quando disponíveis; NPCs usam identificação própria. Não inventa nomes, número de camisa ou minutos: relógio usa tempo e turno. Lesões registradas como pós-jogo continuam identificadas como pós-jogo.

Todos os eventos registrados permanecem acessíveis, inclusive faltas e cartões. Dados antigos sem estatísticas completas são marcados como parciais. Gols e assistências continuam seguindo o ranking por usuários humanos existente, sem incluir NPCs.

Cores de clubes brasileiros são consistentes; outros escudos usam extração de cor. Equipes com cores similares recebem diferença de luminosidade; posição Casa/acima e Fora/abaixo, legenda textual e borda clara nas barras de Fora complementam a cor. Não é preciso cadastrar emojis para o resumo.

Fluxo de Ataque estima pressão por avanço, setor, drible e finalização. Chute no alvo pesa mais, passe defensivo pouco, perda da bola reduz a pressão e defesa não conta como novo ataque. O gráfico não mede posse. A porcentagem de ações não é exibida como posse; distribuição de ações continua disponível na aba Estatísticas.

## Publicação e memória

A tarefa fica no JSON overview da partida, gravado com o encerramento, sem tabela nova. Worker existente reserva por comparação de updatedAt e token, reserva de 5 minutos, uma renderização por vez no processo, retentativas persistidas com intervalos crescentes (máximo oito tentativas). Reinício recupera reservas expiradas. Falha definitiva permanece registrada, não é descartada e não bloqueia outras tarefas.

Publicação usa anexo de Buffer direto no Discord. Não cria um PNG por jogo no disco. Cache de imagens finais: máximo 16 MB/16 entradas. Escudos locais: no máximo 24 imagens confiáveis; fontes registradas uma vez. O cache de download remoto existente continua limitado.

Nonce mais referência estável no rodapé permitem reconciliar envio seguido de interrupção antes da confirmação no banco. Busca até 1000 mensagens recentes até a primeira tentativa; histórico maior ou falta de permissão mantém falha para revisão, evitando envio repetido às cegas. Recomenda-se uma instância do bot. IDs da mensagem e dados do resumo permanecem no banco; o link temporário do Discord não é tratado como arquivo permanente.

Para consultar/liberar tarefa esgotada após corrigir a causa:

    node scripts/retry-overview.cjs UUID --check
    node scripts/retry-overview.cjs UUID

Use --legacy para partida no motor antigo. O script não altera placar, XP ou estatísticas e recusa resumo já enviado ou reserva ainda ativa.

## Instalação

Pare o bot, rode instalar.cjs --check na raiz do projeto, depois sem --check. Há backup e verificação de compatibilidade antes de qualquer escrita. O pacote já contém os quatro banners (escanteio, falta, pênalti e lançamento GK) e as correções anteriores de defesa de NPC e menções válidas.

Build e registro de comandos são necessários, pois /defender e /goleiro ganharam opções. Depois de build concluído:

    npm run deploy
    npm start

Não precisa alterar schema ou executar prisma:push. Não cria ou cancela partidas no banco. Teste num amistoso de teste antes de usar jogos oficiais. Não deve haver duas instâncias do bot respondendo ao mesmo token.
