# Clubes e competições — decisões aprovadas

Atualizado em 2026-10-13. Entrevista pela skill grilling. O usuário aprovou a prévia visual e confirmou o plano com “foi”; implementação autorizada.

## Definido

- Staff cria competições, configura regras e adiciona participantes; capitães administram clubes.
- Clubes humanos e NPC podem participar. Formatos: liga, mata-mata, grupos seguidos de mata-mata.
- Canal por competição para calendário, resultados e classificação. Negociações em canal separado, detalhes financeiros restritos às partes e à staff.
- Liga: 3 pontos por vitória, 1 por empate, 0 por derrota. Desempate por vitórias, saldo e gols marcados; persistindo, decisão da staff. Turno único ou ida e volta configurável.
- Bot gera confrontos; staff ajusta datas/prazos. Atraso avisa staff; W.O. requer decisão humana. Staff informa resultados NPC contra NPC.
- Dois clubes humanos jogam usando motor PvP adaptado a jogo oficial, com XP e lesões oficiais. Resultado alimenta classificação automaticamente.
- Mata-mata em jogo único ou ida e volta. **Staff decide se haverá prorrogação na criação da competição.** Persistindo empate decisivo, pênaltis; sem regra de gol fora.
- Staff define grupos e vagas; bot sorteia e mostra prévia. Mata-mata com sorteio e byes quando necessário; cruzamento de grupos evita revanche na primeira fase.
- Capitão confirma escalação; limite atual 7 por lado. NPC preenche vagas; lesionados não entram. Clube pode começar com capitão e NPC; sem humano no prazo, staff remarca ou aplica W.O.
- Transferências válidas permitem defender outro clube em jogos futuros da mesma competição. Elenco fica congelado no início da partida.
- Staff corrige resultado com motivo; recalcula tabela. Fase seguinte já iniciada exige cancelar explicitamente jogos afetados antes de alterar classificados.
- Premiação por colocação configurada pela staff e paga uma vez, ao confirmar encerramento, à verba de transferências do clube. Não muda teto salarial nesta versão.
- NPC sem administrador não recebe prêmio; clube com dono no encerramento recebe normalmente. Não pagar ao capitão pessoalmente.
- Correções após premiação exigem ação especial, conferência de pagamentos e auditoria; nenhum segundo pagamento automático.
- Clube pode disputar competições simultâneas; jogador não participa de dois jogos simultâneos.

## Visual em aprovação

- Referência fornecida pelo usuário: tabela do Brasileirão, título grande, rodada, escudos, PTS/J/V/SG, posições e zonas coloridas.
- Usar logo atual do bot e nome Dreemy. Logo consultada no avatar Discord do próprio bot; verde e amarelo.
- Prévia gerada: `docs/previews/dreemy-classificacao-v1.png`, 1200×1500. Dados ilustrativos, não classificação oficial.
- Escudos usados na prévia: catálogo de equipes da ESPN (`https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/teams?limit=100`). Arquivos de trabalho em `/tmp/dreemy-crests`; logo em `/tmp/dreemy-current-logo.png`. Estes arquivos temporários não são assets permanentes da aplicação.
- Legenda de zonas na prévia é demonstrativa; número de vagas/zonas da competição deve ser definido antes da implementação.
- **Pendente:** usuário aprovar a aparência. A tabela ainda não está conectada ao bot, banco ou resultados.

## Próxima etapa da entrevista

Concluir decisões ainda abertas, incluindo funcionamento de prorrogação/pênaltis no motor, configurações e nomes das zonas, NPC de cada clube, limites de participantes/grupos, prazos de prontidão, W.O./abandono e autorização final do plano. Não tratar a aprovação visual como autorização para inventar regras restantes.

## Complemento da entrevista — decisões finais aprovadas

Este complemento substitui as pendências genéricas da seção anterior.

- Faixas: staff define nome/cor/intervalo sem sobreposição; podem destinar Libertadores, Pré, Sula ou divisão inferior. Aplicação por grupo. Destinos vinculados à edição futura, confirmados no encerramento; direito preservado quando destino não existe.
- Estrangeiros são NPC sem orçamento. Edição entre 2 e 20 clubes; força NPC 0–5 por clube/edição, inclusive vagas NPC em clube humano.
- W.O. manual 3–0, sem XP/lesões/recuperação; ambos ausentes exigem staff. Após 24h sem lance, avisar staff e manter pendente.
- Prontidão 10min, defesa 3min exclusivos+2min até rolagem automática.
- XP/lesões apenas humanos da escalação confirmada; +1 XP mesmo sem executar lance. Lesionados não escalados recuperam um jogo por partida oficial realmente disputada pelo clube, nunca em W.O.
- Prorrogação configurável: 2x7 ações. Pênaltis 5+alternadas, ordem confirmada incluindo NPC; não repetir cobrador até completar lista. Ausência gera rolagem automática. Placar separado, sem somar ao saldo.
- Ida/volta com mandos invertidos; agregado desempata apenas no segundo jogo, sem gol fora.
- Prêmio integral na verba de transferências, sem reserva20%; próxima fase exige confirmação staff. Criação em rascunho com prévia completa.
- Visual aprovado pelo usuário. Valores, rodada e cores/faixas iniciais são exemplos; configuração real depende da competição.
- Plano completo: `plan/feature-competicoes-clubes-v1.md`. Aguardando confirmação final do entendimento para iniciar implementação.

## Implementação — 2026-10-13

Regras implementadas em `src/competitions/*`. Comandos `/campeonato` e `/campeonato-admin`; `/admin` cria/gerencia edições e NPC. Schema aplicado com 7 modelos de competições, vínculo nullable/único e dados anteriores preservados. Operação e limites concretos em `docs/competicoes-operacao.md`. O checkpoint do plano é a referência para validações/deploy; seções anteriores de pendências são histórico da entrevista e foram substituídas pelo plano aprovado.
