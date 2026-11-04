# Clubes e competições — operação

Implementação de 2026-10-13. Regras aprovadas: `plan/feature-competicoes-clubes-v1.md`. Dados da imagem de exemplo não alimentam a aplicação.

## Ativação

Node24. Banco deste workspace já recebeu o schema de competições, sem reset de saldos ou criação de campeonatos. Em outro banco com amistosos antigos, execute `npm run competitions:prepare` antes de `npm run prisma:push`: o Prisma pede confirmação genérica para o novo índice único, embora a nova coluna seja nullable. A preparação confere duplicatas e cria apenas coluna/índice, sem apagar registros. Não usar reset de banco.

Após código/schema: `npm run build`, `npm run deploy` para registrar os comandos novos e reiniciar o processo habitual. O agente não registrou comandos nem iniciou outra instância. O bot precisa ver/enviar mensagens no canal, enviar embeds e arquivos e ler histórico.

## Painel completo no /admin

`/admin` → **Gerenciar competições** oferece as 23 ações administrativas, sem precisar digitar `/campeonato-admin`. Selecione a edição e a ação; preencha os formulários (até cinco campos por etapa), avance e confira todos os dados antes de **Confirmar e executar**. Campos opcionais ficam vazios; booleanos aceitam sim/não; escolhas mostram os valores válidos. IDs de canais aceitam também menções de canal.

O botão **Ver participantes, jogos e vagas** lista os nomes e IDs da edição selecionada, em mensagens privadas paginadas. A seleção mostra as 25 edições mais recentes; edições antigas podem ser acessadas preenchendo seu ID no formulário. Prévia de competição, prévia de fase e prévia de encerramento continuam obrigatórias antes das confirmações correspondentes. Cada formulário pertence ao autor e servidor, expira em dez minutos e tem confirmação própria. Reiniciar o bot invalida os formulários abertos; abra o painel novamente.

O painel e o comando reutilizam `executeCompetitionAdmin`, mantendo validações, auditoria e idempotência. Não houve alteração de schema ou definição dos slash commands neste complemento; build e reinício ativam o submenu.

## Criar uma pré-temporada

1. Em **/admin → Criar competição**, selecione **Pré-temporada**, a temporada e o canal.
2. Marque no seletor múltiplo os clubes da Série A que deseja remover. Os 20 começam incluídos e devem restar pelo menos dois.
3. Escolha **Liga**, **Mata-mata** ou **Grupos e mata-mata**. Escolha turno único ou turno e returno nas fases de pontos corridos e jogo único ou ida e volta no mata-mata. Em grupos, o assistente sugere uma divisão válida e permite ajustar o número de grupos e classificados.
4. Crie o rascunho. Prêmios e vagas começam vazios e podem ser editados antes da publicação. **Conferir publicação** mostra o calendário inicial e só a confirmação torna a edição pública.

Em mata-mata, ou após os grupos, use `/campeonato-admin fase-previa` e `fase-abrir` para avançar a fase quando houver classificados. A numeração das rodadas da pré-temporada continua da fase anterior.

O modelo fica gravado na configuração da edição e ativa os banners de Pré-temporada no painel público. O assistente não precisa de alteração de schema nem de novo registro do slash command.

## Criar e publicar

1. `/admin` → Criar competição (Gerenciar competições abre o painel completo), ou `/campeonato-admin criar`. Escolha o modelo, a temporada e o canal. O canal separado de negociações recebe avisos sem valores financeiros; detalhes dos negócios reais continuam privados no painel `/clube`, em **Propostas** e **Financeiro**. A mensagem pública de `/previa-contratacao` pertence à simulação com dados fictícios.
2. Guarde o ID do rascunho. `/campeonato-admin participante` adiciona brasileiro pelo nome do catálogo ou `npc:ID`; informe força 0–5. Mesmo comando atualiza força/escudo no rascunho sem duplicar o participante. Limite total 2–20.
3. Estrangeiros: `/campeonato-admin npc-cadastrar` com nome/escudo https; `/campeonato-admin npcs` lista IDs. Eles não têm clube RP administrável, carteira, orçamento ou prêmio.
4. `/campeonato-admin regras`: turnos da liga/grupos, pernas do mata-mata, prorrogação, grupos e vagas por grupo. Grupos têm mesmo tamanho e pelo menos dois clubes; quantidade inicial precisa ser divisível pelo número de grupos.
5. `/campeonato-admin faixa`: identificador, título, cor #RRGGBB, início/fim, nome/tipo do destino, edição de destino opcional. Tipos: outra competição, divisão, próxima fase interna. Editar nome/cor preserva o destino omitido; `sem-destino:true` remove o vínculo explicitamente. Faixa sem destino é visual; faixas não se sobrepõem. Para grupos, aplicam-se a cada grupo. Uma faixa ligada à fase interna substitui a quantidade genérica de vagas configurada nas regras.
6. `/campeonato-admin premio`: posição e valor inteiro em reais. Não altera teto salarial e não reserva 20%. Mata-mata permite prêmios abaixo de vice, mas exige ordem explícita da staff para eliminados em `/campeonato-admin desempate`.
7. `/campeonato-admin previa`: gera e fixa sorteio/calendário e mostra imagem, participantes/forças, regras, faixas/destinos e prêmios completos. Use `/campeonato jogos` para consultar todas as páginas. Alterações estruturais no rascunho invalidam a prévia anterior.
8. `/campeonato-admin publicar confirmar:true`. Nenhum aviso ou jogo fica disponível antes da publicação. O bot publica tabela e atualiza a mesma mensagem após resultados; botões abrem grupos/rodadas.

## Jogos

- As opções de competição/jogo têm busca por nome: selecione a sugestão em vez de copiar IDs.
- `/campeonato listar`, `ver`, `jogos` e `jogo` consultam edições/jogos do servidor. Rascunhos são privados da staff. Consultas por comando/botão são privadas; a tabela fixa no canal é pública.
- `/campeonato-admin agendar`: data ISO com fuso, exemplo `2026-10-20T20:00:00-03:00`. Sem data atribuída, um jogo publicado fica disponível imediatamente. Datas futuras impedem início antecipado.
- Capitão: `/campeonato escalar jogo:ID jogadores:ID1,ID2 confirmar:true`. Cada lado confirma em até 10min; alteração/expiração permite nova confirmação. Entre 1 e 7 humanos, todos do clube, não lesionados. NPC preenchem vagas. Clube sem dono é lado NPC e não pede confirmação. NPC contra NPC tem resultado informado pela staff.
- Passe: `/passe destino:<jogador>` escolhe o recebedor. Sem destino, escolhe outro escalado do mesmo lado quando houver; com um humano, NPC completam o rodízio. O receptor pode dominar/cabecear sem travar o autor do passe.
- Depois de ambas confirmações, elenco, fichas e capitães ficam congelados. Comandos atuais de bola/defesa e `/partida status` operam no jogo oficial; usuário não entra em outro jogo simultâneo. Transferência não altera o jogo iniciado.
- Defesa: 3min exclusivos; depois um companheiro pode clicar para rolar no lugar. O resultado aguarda rolagem humana, sem resolução automática por ausência; deadlines do aviso são recuperados pelo worker. Após 24h sem lance, avisar staff e manter jogo, sem W.O. automático.
- Mata-mata empatado decisivo: prorrogação opcional 2×7 ações; em ida/volta somente na volta, pelo agregado, sem gol fora. Gols de prorrogação entram no resultado; pênaltis são placar separado.
- Pênaltis: capitães usam `/campeonato ordem-penaltis` com todos os humanos na ordem; NPC completam. `/campeonato penalti acao:Cobrar|Defender`; cinco por lado, antecipação quando decidido, depois alternadas. Todos da lista cobram antes de repetição. Atributos congelados de pênalti/defesa; empate com goleiro é defesa, não escanteio. Cobradores e goleiros humanos precisam clicar em Rolar; NPC respondem automaticamente.
- XP e lesão: apenas escalados humanos recebem +1XP e sorteio de lesão, uma vez. Lesionados não escalados recuperam um jogo quando o clube disputa oficialmente. W.O. não gera XP nem lesão/recuperação.
- Staff `/campeonato-admin resultado confirmar:true`: resultados NPC, W.O. 3–0 ou correção já existente com motivo. Jogo humano sem resultado não pode receber placar manual normal. Em W.O. decisivo, adversário avança; os gols registrados continuam 3–0.

## Avanço e encerramento

- Liga: 3/1/0; vitórias, saldo, gols pró. Igualdade de todos os critérios fica provisória até staff definir `desempate` com IDs dos participantes. Nome/ordem do banco não desempata oficialmente.
- `/campeonato-admin fase-previa`, depois `fase-abrir confirmar:true`. A prévia é vinculada aos resultados e confrontos; mudanças exigem nova prévia. Byes completam chave; grupos evitam revanche. Se matematicamente impossível, usar `permitir-revanche:true` na prévia e confirmação, sem alterar vagas silenciosamente.
- `/campeonato-admin encerrar-previa`, depois `encerrar confirmar:true`. Mostra posições, prêmios previstos/anteriores e destinos. Pagamentos, resultado, XP e vagas têm idempotência e auditoria. Prêmio entra na verba do clube, nunca na carteira do capitão; clube sem administrador não recebe.
- Destino cadastrado em rascunho recebe os classificados ao confirmar encerramento; destino ausente/publicado conserva direito pendente. `/campeonato vagas` lista direitos e status; `vincular-vaga` liga depois a edição em rascunho. Fase de entrada 0=início, 1=após fase inicial (liga aceita só 0). Entrantes diretos são incluídos junto aos vencedores quando staff abre a primeira fase seguinte. Staff pode atualizar a força herdada no rascunho de destino. Se o clube já estiver inscrito em fase diferente, resolva o rascunho antes de vincular; o bot não muda a fase de uma inscrição anterior silenciosamente.
- Rebaixamento apenas registra o destino; nenhuma ficha, contrato, clube ou verba é apagada.

## Correções especiais

- Resultado tem versões e motivo. Antes de mudar classificados de fase já aberta, use `cancelar-fases` com índice da fase a preservar e confirmação explícita. Jogos/efeitos antigos ficam no histórico; partidas novas têm novos IDs.
- `reiniciar-jogo confirmar:true` cancela a partida corrente, arquiva a versão e reabre o mesmo jogo para novas escalações. Em mata-mata ida/volta, reinicie a volta antes de corrigir/reiniciar a ida, se o agregado já foi utilizado. XP/lesão/recuperação já concedidos ao mesmo jogador não se repetem; não há estorno de efeitos passados.
- Depois de encerrar, `resultado especial:true confirmar:true` exige revisão; competição passa a `review`, sem repetir prêmios. Vagas existentes ficam pendentes de revisão.
- `vaga-revisar`: manter ou cancelar com motivo/confirmar. Cancelar remove apenas inscrição em rascunho que nasceu daquela vaga. Se destino já foi publicado, preserva participação/histórico e avisa que a staff precisa decidir consequências dos jogos futuros.
- `ajuste-premio` faz ajuste financeiro explícito, assinado, com motivo e referência única; impede saldo negativo/repetição da referência. Não estornar automaticamente valores já usados.
- Nova prévia de encerramento mostra pagamentos anteriores; reencerrar uma edição em revisão não emite prêmios de novo. Nomes/cores das faixas podem mudar durante a edição; mudar vagas requer confirmar e é bloqueado após a próxima fase abrir.

## Estado técnico

7 modelos `dreemycompetitions_*`; vínculo nullable/único em `dreemyrp_street_matches`. Worker a cada15s recupera defesa, NPC, prontidão, finalização e outbox. Avisos têm fila persistente/retry; processamento travado retorna à fila após5min. Discord tem janela limitada de deduplicação por nonce: a idempotência financeira é transacional, mas um aviso pode reaparecer após falha de rede/reinício entre envio e confirmação.

Não foram adicionados/rodados testes automatizados de competições nesta etapa; build/tipos/lint/serialização são as verificações da entrega. Validação do fluxo no Discord ainda precisa ser realizada. Verificar o checkpoint mais recente do plano para resultados exatos.

Build remove somente módulos JS obsoletos de `dist` que não têm mais fonte `.ts`; isso evita carregar os antigos `/rp-admin` e `/reloadplayers` após reiniciar. Fontes atuais e assets são preservados.

A ação antiga Agendar jogo avulso do `/admin` continua fora dos campeonatos cadastrados; para datas da competição use `/campeonato-admin agendar`, para ver jogos use `/campeonato jogos`.

Recebedor automático também vale no passe de cabeça, lateral e lançamento do goleiro. O passe a um companheiro é permitido para soltar a bola após um lance próprio, mantendo o rodízio dos demais lances. Em competição, lateral/falta/pênalti exigem a bola parada correspondente; carrinho faltoso na área marca pênalti.

## Testar mensagens de ações sozinho

Após `npm run build`, `npm run deploy` e reiniciar o bot, crie sua ficha e execute `/partida testar`. Não precisa de clube ou competição. Opções: setor1–7 (padrão6), força NPC0–5 e situação da bola. Use os comandos normais; mensagens públicas usam o molde com narração, atributo/dado efetivo, mínima, resultado e orientação. O dado exibido considera posição/bônus e limite do chute colocado; não é uma rolagem inventada.

Exemplos: chute normal em setor6; colocado em5; domínio com situação Receber passe rasteiro; cabeceio com Receber bola alta; defender com Defender ataque do NPC; faltas/pênaltis/laterais com situação correspondente; lançamento com Tiro de meta. Dribles continuam exigindo as estrelas da ficha. O teste dispensa rodízio entre pessoas; não altera dados de ficha, XP, lesões, fitness ou jogos oficiais. Sessão privada por autor/servidor dura1h e desaparece no reinício. Partida oficial/amistoso ativo tem prioridade. Use `/partida testar` novamente para reposicionar, `/partida status` para consultar e `/partida encerrar-teste` para terminar.

## Embeds e ordem das rolagens

Ao enviar comando de bola, o bot publica o embed da intenção, dado disponível, requisito e indicação do próximo passo, com botão **Rolar**. Nenhuma rolagem nem resultado acontece ao enviar. O botão pertence ao autor; depois do clique, o ataque registra o dado. Com oposição humana, o embed indica quem deve defender e aguarda: escolher defesa ou enviar `/defender` abre um segundo embed com botão Rolar. Só após esse clique sai o resultado do duelo. A defesa do goleiro tem título/atributo próprios e botão específico. O atacante não é sorteado novamente.

NPC responde automaticamente após a rolagem do humano, inclusive no teste solo. Domínio/drible sem disputa direta resolvem após seu próprio botão. Lateral/saída do goleiro não têm sorteio. Na disputa `/campeonato penalti`, cobranças e defesas humanas também usam botão; resultado espera goleiro humano. Após3min, companheiro pode rolar no lugar da defesa. A antiga resolução humana automática aos5min foi retirada por pedido do usuário.

Botões ainda não clicados expiram em10min ou ao reiniciar: reenviar o comando, se o lance não foi resolvido. Mudança de partida/estado invalida botão antigo. Ataques já rolados e pendentes ficam no JSON do jogo e sobrevivem ao reinício. Sessões iniciais de intenção não gravam mudanças de jogo. Teste: `/partida testar setor:6`, `/chute tipo:normal`, clicar **Rolar**. Build e reinício aplicam esta etapa; não é necessário registrar novamente comandos se `/partida testar` já foi registrado.
