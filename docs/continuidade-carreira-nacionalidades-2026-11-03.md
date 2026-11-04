# Continuidade — carreira, identidade e nacionalidades

Atualizado em 04/11/2026. Este registro reúne as decisões do usuário e o estado da implementação. A prévia de contratação ainda precisa ser conferida no Discord.

## Decisões confirmadas pelo usuário

- Nacionalidade é escolhida na criação: **nome e gênero → nacionalidade → posição → habilidade**.
- Exatamente **40 seleções**, incluindo Inglaterra e Escócia. A lista e os IDs reais fornecidos pelo usuário estão em `src/config/nationalities.ts`.
- Salvar nacionalidade na ficha e entregar o cargo correspondente no Discord.
- Remover apenas outros cargos de nacionalidade; preservar cargos de clube, staff e quaisquer outros.
- Escolha permanente, sem opção de troca por enquanto. Reset da ficha não deve permitir mudar nacionalidade.
- Não migrar nem solicitar nacionalidade para fichas antigas: o projeto está em testes.
- Exibir **bandeira + nome do país** na ficha e na carreira.
- Sem bônus em atributos ou rolagens. A escolha será a referência de seleção em futuras competições; campeonatos de seleções não fazem parte desta entrega.
- A atribuição dos cargos é exclusiva do servidor que possui esses IDs. O fluxo reconhece o servidor pela presença dos cargos configurados; os IDs não são reutilizáveis por outro servidor.
- Se a entrega do cargo falhar, salvar ficha/nacionalidade e avisar o jogador que o cargo está pendente.
- **Limite de 25 pessoas por seleção, contando TODOS os membros com o cargo no Discord**, mesmo sem ficha. Não contar simplesmente fichas no banco.
- Corrigir `/listar-ids-paises` para excluir Internacional, Fama Nacional, Grêmio, Fluminense, Coritiba, Bahia e São Paulo: suas bandeiras são decorativas.

## Carreira e ficha — implementações anteriores nesta conversa

- Navegação importada da outra cópia em `C:\Users\ohchrist\Documents\ChatGPT\dreemy`: abre temporada mais recente, permite anos anteriores e Total, sem o antigo limite de dez temporadas.
- Seletor de jogador fica acima dos botões. Ordem dos controles: **Total · ← · Visual · →**, omitindo setas sem destino.
- Visual usa banner e cor hexadecimal compartilhados com a ficha; botão aparece para a própria carreira. Handler existente pede reabrir a ficha para visualizar a alteração.
- Hero: **Nome do jogador · Posição · Clube**. Nome escolhido em modal antes da posição, armazenado em `stats.playerName`; fichas antigas usam nome Discord como fallback.
- Escudo real do clube via `src/ui/clubBanner.ts` em thumbnail do embed. O Discord não insere imagem local no meio do texto do título.
- Histórico de clubes deriva das escalações oficiais; linha em citação **Time jogado:** ou **Times jogados:**, com nomes/emojis separados por `/`.
- Títulos por temporada e no Total: apenas edições encerradas, em que o jogador disputou jogos pelo participante campeão. Usa a classificação final existente em `finalPositions`; não inventa conquistas.
- Todas as posições mantêm jogos, V/E/D, gols, assistências e títulos.
- Goleiro: defesas e jogos sem sofrer gol. Zagueiro: desarmes e jogos sem sofrer gol. Meia: passes. **Ponta e centroavante compartilham todas as métricas ofensivas**: passes, conversão, dribles, gols por jogo e participações por jogo.
- Se houve mais de uma posição no período, a exibição considera as funções registradas nesse período.
- Arquivos principais: `src/commands/rp/fichaCommand.ts`, `src/competitions/career.ts`, `src/rp/careerUi.ts`, `src/rp/sheetIdentity.ts`, `src/rp/sheetUi.ts`.

## Prévia de teste alterada no banco

O usuário autorizou simular 2025 com Internacional e Fluminense. Foi executado `scripts/career-preview.ts update-clubs` e verificado por leitura posterior:

- Jogos 1 e 2: Internacional.
- Jogos 3 e 4: Fluminense.
- Estatísticas preservadas; alterações restritas à edição `createdBy = "career-preview"`, temporada 2025.
- O script exige exatamente uma edição dessa prévia, quatro jogos e um único jogador, antes de alterar.
- A prévia anterior documentada no AGENTS usa guild `1553889922467897386` e jogador `851423710350409759`; a presença dos cargos de nacionalidade nesse servidor foi confirmada pela API do Discord.
- Em 04/11, as duas edições de prévia foram removidas com seus 10 jogos e resultados. Partidas oficiais ficaram fora da limpeza.

## Comando `/listar-ids-paises`

- `src/commands/utils/listarIdsPaisesCommand.ts`: busca cargos reais com `guild.roles.fetch()`, ordena e responde de forma efêmera. Lista todos por padrão, inclusive `@everyone`. Use `apenas-paises:Sim` para filtrar.
- `src/controllers/countryRoles.ts`: normaliza nomes Unicode estilizados e reconhece bandeiras/nomes de países. A correção atual prioriza os 40 IDs conhecidos e exclui os sete falsos positivos citados acima.
- Divide mensagens abaixo do limite de 2.000 caracteres. Anexa `cargos-servidor.txt` (nome + ID) e `ids-cargos.txt`. Com o filtro, os arquivos são `cargos-paises.txt` e `ids-paises.txt`.
- Nenhum ID é inventado na resposta. Dados sintéticos existem apenas nos testes.
- A nova opção exige `npm run deploy` no ambiente alvo.

## Nacionalidades — implementação atual

- `src/config/nationalities.ts`: 40 seleções com código estável, nome, bandeira e roleId fornecido pelo usuário; limite 25.
- `src/rp/nationality.ts`: menus por continente, contagem REST paginada, criação transacional e entrega do cargo. O banner é `assets/position-banners/ficha-nationality.png`. Oculta países sem vaga e continentes sem opções, considerando o cargo que o próprio jogador já possui.
- O fluxo de `/ficha` detecta cargos configurados após o modal de nome e gênero. Nesse servidor exige nacionalidade antes de posição e habilidade. Nos demais servidores, segue direto para posição.
- `countryRoleCount` usa `guild.members.list({limit: 1000, after, cache: false})` e percorre todas as páginas; nunca usa `role.members.size` como contagem completa.
- A contagem exige **Server Members Intent habilitado no Discord Developer Portal**. Como a consulta é REST, o código continua com apenas `Guilds` nos Gateway intents. Não ativar `GuildMembers` na conexão sem necessidade.
- Se a consulta completa falhar, bloquear a conclusão e explicar como a staff deve conferir o intent. Uma seleção realmente cheia pede outra escolha.
- Quem já tem o cargo escolhido não ocupa uma segunda vaga.
- Novos dados em `dreemyrp_sheets.stats`: `nationality`, `nationalityGuildId`, `nationalityRolePending`, `nationalityRoleDeliveryId`, `nationalityRoleDeliveryState`; preservar `playerName`, `playerGender`, aparência e dados já presentes.
- Identidade e nacionalidade continuam no JSON da ficha. A fila separada de cargos de ficha e clube usa `dreemyrp_role_sync`, já aplicada ao banco de runtime desta sessão.

### Concorrência e falhas

Foi corrigida a primeira implementação, que fazia alterações Discord antes do commit da ficha. A versão atual:

1. Obtém advisory lock transacional por guild, consulta cargos reais e verifica a capacidade.
2. Considera entregas em andamento que ainda não aparecem como cargo para evitar duas confirmações sobre a última vaga. Isso é uma reserva técnica temporária; fichas com falha definitiva de entrega não contam como membros.
3. Salva ficha, nacionalidade e reserva `issuing`, e **confirma a transação antes de chamar a API de alteração de cargos**.
4. Adiciona o cargo escolhido; remove os anteriores **individualmente** (`roles.remove(roleId)`), pois `remove(array)` em discord.js faz PATCH do conjunto baseado em cache e pode apagar o cargo recém-adicionado ou cargos alheios.
5. Atualiza somente campos de entrega por SQL JSONB, com comparação do identificador da entrega, preservando outros campos.

Estados de entrega: `issuing` (em execução), `done` (sucesso), `failed` (falha definitiva/permissão ou remoção pendente após grant), `uncertain` (resposta de rede ambígua). Em `failed`, a ficha continua salva e o usuário recebe aviso; não reservar vaga baseada só nessa ficha. Em `uncertain`, manter a proteção contra uma entrega tardia até conferência da staff. Se o cargo já estiver no Discord, a reserva não é contada novamente.

Não há worker de reconciliação nesta versão. Para pendências, a staff deve conferir os cargos reais, o estado da entrega e o limite antes de corrigir. Atribuições manuais de cargos por administradores/outros bots podem ultrapassar 25; o fluxo de criação protege as entregas feitas pelo Dreemy.

## Revisão final de reset e visual

- O reset administrativo preserva a identidade e todos os campos de entrega do cargo, incluindo o identificador e o estado. Continua limpando a aparência e a progressão.
- `saveSheetLook` atualiza banner e cor diretamente no JSON atual do banco em uma operação atômica, preservando o estado de entrega e as demais chaves.

## Validação e próximos passos

- Validação final em 04/11/2026 com Node 24: `npm run check` aprovou TypeScript, lint e **585 testes em 61 suítes**. Prettier passou nos arquivos TypeScript alterados.
- Testes atuais em `tests/nationality.test.ts`: 40 seleções agrupadas por continente; paginação além de 1000; recusa do 26º; aceite do 25º; membro já com cargo; permissões; consulta indisponível; lock ocupado; nacionalidade imutável; commit antes do cargo; falha de commit; reserva da última vaga; resposta de rede perdida.
- `tests/country-roles.test.ts`: regressões dos sete cargos falsos positivos.
- `tests/ficha-name.test.ts`: cobre o fluxo nome e gênero → nacionalidade → confirmação da posição → habilidade em um servidor simulado, incluindo o aviso de cargo pendente.
- Ativação: habilitar Server Members Intent no Portal; garantir Gerenciar Cargos e cargo do bot acima dos 40 cargos; build e reinício. `/ficha` não mudou definição de slash command. `/listar-ids-paises` exige registro se ainda não estiver disponível.
- A validação da interface de contratação no Discord permanece pendente. Para a operação da fila de cargos e o estado da prévia, veja a seção de 04/11 no `AGENTS.md`.

## Outros materiais desta conversa

- Mensagens de entrada/saída foram fornecidas como templates de embed no chat; não foram instaladas no bot.
- Banner horizontal 3:1 gerado a partir da ilustração do jogador de camisa 7; não foi integrado aos assets do bot. Arquivo gerado: `C:\Users\ohchrist\.codex\generated_images\01a1a3ae-02f7-7093-b4f7-57f2f343fded\exec-3fad82af-5f0d-417e-82fe-893eff9d18e0.png`.
- Não publicar mensagens no Discord nem modificar servidores por inferência a partir desses templates.
