# Validação dos ciclos de partidas — 09/11/2026

Foram acrescentados 12 cenários conectados em `tests/rp-lifecycle.test.ts`, usando handlers, motor, serviços e recuperação reais do projeto. Somente as fronteiras de Discord e Prisma são simuladas. A suíte geral passou com **672 testes em 66 suítes**, além de typecheck, lint, compilação TypeScript e formatação dos arquivos alterados.

## Matriz executada

| Cenário | Caminho verificado | Resultado exigido |
| --- | --- | --- |
| Amistoso completo | Comando → lobby → pronto → 42 ações ofensivas e defesas → encerramento | Libera o participante e permite criar outro amistoso |
| Publicação após fim | Mesmo amistoso completo → falha ao enviar resumo → retry | A falha visual não prende jogador; resumo é confirmado uma vez |
| Oficial avulso | Agendamento → início → jogo completo → falha ao concluir fixture → recarga de módulos → recuperação repetida | Fixture/ponte encerradas; XP e recuperação de lesão uma vez |
| Liga | Dois capitães confirmam escalações → jogo completo → falha ao gravar resultado → recuperação repetida | Resultado com uma revisão, XP único, carreira com um jogo, jogadores livres |
| Mata-mata | Retomada de checkpoint empatado → prorrogação → checkpoint empatado após prorrogação → ordem e cobranças reais de pênaltis → resultado | Placar de pênaltis consistente e jogadores livres |
| Competição parada | Jogo ativo → 24h → ciclos repetidos → W.O. da staff | Um aviso, sem encerramento automático; W.O. libera sem XP |
| Falha na ação | Falha ao gravar o primeiro passe → rollback simulado → repetição | Nenhum progresso parcial; uma ação após sucesso |
| W.O. de amistoso | Lobby/início → 24h → recarga de módulos sem timers → worker | Estado/status encerrados e novo amistoso permitido |
| Goleiro após prazo | Amistoso → situação válida de goleiro → 24h → comando de saída | W.O. antes da jogada; status terminal e participante livre |
| Defesa e Discord | Ataque salvo → falha na resposta Discord → recarga de módulos sem timers → reaviso → defesa humana → fim | Mantém o sorteio do ataque e não resolve defesa humana sozinho |
| Desafio recusado | Desafio → recusa → novo desafio | Ambos liberados |
| Lobby expirado | Desafio → perda dos timers → passagem do prazo → componente antigo → novo desafio | Cancelamento e liberação sem depender do timer original |
| Status legado | Jogo histórico encerrado e jogo atual com placares diferentes | Exibe o registro mais recente |

A publicação está dentro do primeiro cenário automatizado; recusa e expiração são dois casos parametrizados. A tabela detalha as etapas, não representa 13 testes independentes. Nos cenários completos, o teste percorre as ações e oposições até o fim; não injeta um estado final para fazê-los passar. No mata-mata, os dois checkpoints de empate são explícitos: o teste valida a retomada e a disputa, sem alegar ter percorrido todas as ações da prorrogação.

## Problemas adicionais confirmados e corrigidos

1. `rp/live.ts` podia retornar uma partida encerrada pela ponte legada. A consulta de partida ativa agora rejeita ponte ausente, status não ativo e estado encerrado.
2. `/partida status` consultava uma partida do clube sem ordenar, podendo escolher um jogo histórico. Agora prioriza o jogo ativo já carregado e apresenta encerramento explicitamente quando aplicável. A busca ativa filtra estados encerrados: publicar um resumo antigo não pode ocultar a partida atual ao atualizar `updatedAt`.
3. Saída do goleiro e algumas defesas passavam fora da verificação comum de expiração. Agora verificam W.O. antes de alterar ângulo, placar ou relógio; defesa de cabeceio também recusa jogo já encerrado.
4. Um handler podia gravar estado encerrado sem atualizar o status da linha. `mutateStreetMatch` normaliza o estado terminal, limpa defesa/rollover e mantém status terminal, preservando cancelamento explícito. Anúncio ofensivo pendente é removido em W.O./cancelamento; anúncio final de jogo disputado continua recuperável.

Os testes de status e goleiro falharam antes das correções. As expectativas de resultado, carreira, liberação e nova partida consultam os dados persistidos pelo mesmo adaptador ao longo do cenário, em vez de substituir serviços de domínio por mocks que retornam sucesso.

## Limites da evidência

- Por decisão do usuário, nenhum PostgreSQL de produção foi acessado.
- `tests/helpers/rpLifecycleHarness.ts` simula filtros usados pelas queries, cópia das leituras, comparação de revisão, falhas de escrita e commit/rollback. Não simula o isolamento Serializable, locks, deadlocks ou a implementação de JSON path do PostgreSQL.
- Reinício é simulado removendo timers e carregando módulos novos sobre os registros preservados no adaptador. Não foi executado encerramento de um processo de produção.
- Discord, suas permissões reais, limites de API e falhas de rede reais não foram exercitados. O renderer do resumo foi chamado no cenário de publicação, mas o envio é simulado.
- Casos existentes de reconciliação de anúncio, leases, publicação duplicada e disputa aérea de duas etapas continuam na suíte geral. Não significam uma prova de todos os interleavings possíveis entre workers.
- O escopo é o futebol RP: amistosos, jogos avulsos de clube e competições. O `/match` de cartas é outro sistema e não integra esta matriz.

Sem mudança de schema, definição de slash command, dados de produção ou deploy. Para ativar as correções, é necessário publicar o build atualizado e reiniciar o bot.
