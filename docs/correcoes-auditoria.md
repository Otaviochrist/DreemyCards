# Correções da auditoria — DreemyCards 5.0.1

Esta atualização corrige os problemas listados na auditoria de16/10/2026. Não altera o schema, saldos, contratos, catálogo, escudos ou o histórico dos campeonatos. Os testes não iniciam o bot nem acessam o banco de produção.

## O que mudou

- Rolagens: fichas dos novos amistosos são congeladas ao iniciar. Ataques contra uma resposta manual persistem a ficha usada e o sorteio; cabeceio seguido de defesa do goleiro mantém o mesmo atacante e o chute fixado. Treino/respec posterior não modifica o resultado anunciado.
- Evolução: a melhoria relê XP, atributos e slots em uma transação Serializable, com repetição em conflito. O débito preserva XP novo e impede usar painéis antigos para ignorar limites.
- Servidores: comandos, seleção de personagens, defesa e componentes do amistoso verificam o servidor. Partidas antigas usam o canal original para identificar o servidor.
- Destinatários: jogadores sem NPC atribuído também podem escolher Bot1, Bot2 etc. no modal de passe, cabeceio de passe e reposições com destinatário. Isso não lhes dá permissão de controlar o NPC.
- PvE: `/amistoso constante:3` sem `desafiado` abre o lobby contra equipe automática; com `desafiado`, continua PvP. Basta marcar Pronto(Casa) após organizar seus jogadores/narradores.
- Jogos agendados novos: `/partida iniciar` passa a usar o mesmo motor de amistosos/competições, com fichas congeladas e equipe adversária automática. Os IDs antigos continuam funcionando no painel administrativo. Início, fitness e agendamento são transacionais.
- NPCs: a constante determina o dado-base em todos os modos, d12+constante. Constante3=d15, antes das regras de posição. O humano não aumenta o dado do adversário ao treinar. NPCs alternam passes curtos/longos, corridas, dribles, cabeceios e chutes conforme o estado; a decisão não consome os sorteios dos dados. O rodízio é preservado e não são repostas vagas de expulsos.
- Encerramento: XP e recuperação usam registros únicos por partida/jogador e são concluídos na mesma transação do estado final e do agendamento. Reinício ou erro parcial pode ser recuperado pelo worker sem repetir os efeitos. O overview do jogo agendado é publicado pelo registro principal, evitando publicar também a cópia administrativa.
- Redis: o controle de frequência usa uma operação Lua atômica; a memória de fallback tem expiração e limite de entradas.
- Imagens: download limitado durante a leitura, validação do endereço no momento da conexão e de cada redirecionamento; limite de tamanho antes da decodificação. Imagens de cartas são desenhadas em sequência. PNG/JPEG/WebP/GIF até2 milhões de pixels são aceitos; formato/dimensão incompatível usa o visual substituto. SVG/AVIF ficam nesse último caso.
- Rankings: lê somente a revisão vigente e busca estados completos apenas para jogos ao vivo ou históricos que precisem recuperar estatísticas antigas.
- Atualização: versão5.0.1 identificável, instalação com backup e verificação de hashes; SquareCloud usa npm ci com o lockfile.

## Instalação em Linux, macOS ou Windows

1. Pare sua instância existente do bot antes de instalar.
2. Extraia `correcoes-auditoria.zip`.
3. Abra o terminal na pasta do DreemyCards, onde fica `package.json`.
4. Substitua o caminho abaixo pelo caminho da pasta extraída. Use o caminho completo entre aspas, inclusive no Windows:

```text
node "CAMINHO/correcoes-auditoria/instalar.cjs" --check
node "CAMINHO/correcoes-auditoria/instalar.cjs"
npm run deploy
```

O instalador faz o build. A atualização de slash commands é necessária porque `desafiado` passou a ser opcional e `constante` fica antes dele. Não exige bash, npm install, migração nem prisma:push. No Windows, `node "C:\Users\seu-usuario\Downloads\correcoes-auditoria\instalar.cjs" --check` funciona no PowerShell.

Se houver incompatibilidade, o instalador recusa antes de copiar código. Não force nem substitua arquivos manualmente. O backup fica em `.rp-backups/auditoria-*`; `arquivos-novos.json` identifica os arquivos que não existiam antes. Se o build falhar, mantenha o processo parado e confira a mensagem e o backup antes de reiniciar.

Depois, reinicie a instância existente pelo gerenciador que você já usa. Não rode uma segunda instância junto da primeira.

## Roteiro de teste no Discord

1. Execute `/amistoso constante:3` sem adversário. Confirme que abre o lobby com Fora automático, organize narradores de Casa e marque Pronto(Casa).
2. Use `/passe`; escolha sua ficha e um NPC destinatário. Confira se a bola fica com esse personagem, sem conceder controle a quem não o narra.
3. No PvP, anuncie um passe e role. Faça uma melhoria na ficha antes de o defensor responder. O dado/resultado anunciado precisa continuar o mesmo. Nos jogos novos, o treino passa a valer na próxima partida.
4. Envie um comando ou tente abrir a defesa em outro servidor. O bot deve recusar sem mudar a partida.
5. Comece um jogo agendado pelo capitão. O adversário deve agir sozinho quando ganhar a posse. O humano continua precisando clicar para rolar suas ações e defesas; NPCs aliados manuais aguardam narrador.
6. Termine uma partida oficial. Confira XP apenas dos escalados, recuperação dos lesionados em descanso, eventos, overview e ausência de recompensa em dobro após reiniciar.
7. Consulte Artilharia e Assistências da competição; NPCs continuam fora desses rankings. Amistosos e jogos avulsos não entram em uma edição de campeonato.
8. Confira `/time` e o gráfico de momentum com fotos/escudos usuais. Um recurso inválido deve usar o visual substituto sem interromper o comando.

## Limites e compatibilidade

- Partidas antigas já em andamento não são convertidas de motor no meio da jogada. Ataques criados antes de instalar não possuem a nova cópia da ficha; não é possível reconstruir retroativamente atributos que já mudaram. Prefira uma partida nova para validar a correção completa.
- Jogos antigos já concluídos não recebem recompensas novamente. Se uma versão antiga caiu depois de aplicar apenas parte dos efeitos e sem registros individuais, a conciliação desse histórico precisa ser manual: o código não adivinha quem já recebeu.
- O adversário automático usa regras do jogo; não há modelo de IA/LLM integrado.
- Lesão causada por carrinho durante o lance continua sendo a funcionalidade futura combinada; esta atualização não introduz um sistema médico.
- Testes automatizados cobrem motores, handlers simulados, transações simuladas com rollback, concorrência e recursos inválidos. É necessário fazer o roteiro no seu Discord e banco, pois autenticação, permissões, serviço Redis real e carga do host não são comprovados por esses testes.

## Salvar a versão no GitHub

Após instalar, validar e revisar `git status --short`, salve no seu repositório os arquivos alterados desta atualização. Não inclua `.env`, backups, `node_modules` ou `dist`. Faça commit e push; nos outros computadores use `git pull --ff-only`, `npm ci`, `npm run build` e, quando os comandos mudarem, `npm run deploy`. O pacote não publica nada automaticamente.
