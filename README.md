# DreemyCards

Bot de Discord para servidores de futebol com dois sistemas que compartilham a mesma base de jogadores e de usuários:

1. **DreemyCards (economia de cartas)**: packs, compra e venda de jogadores, montagem de elenco e partidas de cartas entre usuários.
2. **DreemyChampions (roleplay de futebol)**: fichas de jogador com atributos e carreira, clubes da Série A, amistosos de rua, partidas PvE, campeonatos e uma camada financeira de salários e transferências.

Projeto em **português (pt-BR)**: todas as mensagens para o usuário estão nessa língua.

---

## Sumário

- [Requisitos](#requisitos)
- [Instalação local](#instalação-local)
- [Configuração (`.env`)](#configuração-env)
- [Scripts npm](#scripts-npm)
- [Primeira execução](#primeira-execução)
- [Comandos do bot](#comandos-do-bot)
- [Como o código é organizado](#como-o-código-é-organizado)
- [Testes e qualidade](#testes-e-qualidade)
- [Deploy](#deploy)
- [Documentação adicional](#documentação-adicional)
- [Contribuindo](#contribuindo)
- [Licença](#licença)

---

## Requisitos

- **Node.js 24** ou superior (`.nvmrc` = `24`). `npm run build` e `npm start` recusam versões anteriores.
- **PostgreSQL** (o projeto foi usado com Neon). O schema é gerenciado pelo Prisma.
- **Aplicação no Discord Developer Portal** com um bot criado (token e client ID).
- **Redis** (opcional) para rate limit compartilhado entre processos. Sem ele, o controle fica em memória local.

## Instalação local

```bash
git clone https://github.com/Otaviochrist/DreemyCards.git
cd DreemyCards
npm ci
cp .env.example .env   # preencha as variáveis (ver abaixo)
npm run prisma:push    # cria as tabelas no banco
npm run dev            # roda em modo watch com tsx
```

Para rodar a versão compilada:

```bash
npm run build
npm start
```

## Configuração (`.env`)

O template completo está em [`.env.example`](.env.example). Resumo:

| Variável | Obrigatória | Para que serve |
| --- | --- | --- |
| `DATABASE_URL` | sim | Conexão PostgreSQL usada em runtime. |
| `DATABASE_DIRECT_URL` | não | Endpoint direto para `prisma:push` (sem pooler). Em hosts Neon, o script remove `-pooler` automaticamente. |
| `DISCORD_TOKEN` | sim | Token do bot. `MAIN_TOKEN` também é aceito como fallback. |
| `DISCORD_CLIENT_ID` | sim para `npm run deploy` | ID da aplicação do Discord. |
| `DISCORD_GUILD_ID` | não | Servidor de staff. Habilita o `/admin` e registra comandos só nele com `npm run deploy`. |
| `ADMIN_GUILD_IDS` | não | Outros servidores de staff, separados por vírgula. |
| `REDIS_URL` | não | `redis://` ou `rediss://`. Usado para rate limit distribuído. |
| `EMOJI_DENY`, `EMOJI_OK`, `EMOJI_ARROW` | não | Emojis da aplicação no formato `<:nome:id>`. Sem eles, o bot usa Unicode. |

### Intents e permissões

- O bot usa **somente a intent `Guilds`**. Ele não opera em mensagens privadas.
- A consulta de nacionalidade e de contagem de cargos lê membros pela API REST e **exige o Server Members Intent** ativado no Developer Portal.
- O comando `/admin` só funciona em servidores de staff **e** para quem tem a permissão Administrator no servidor.

## Scripts npm

| Script | O que faz |
| --- | --- |
| `npm run dev` | Roda `src/index.ts` com `tsx watch`. |
| `npm run build` | Gera o cliente Prisma, limpa JS obsoleto de `dist/` e compila com `tsc`. |
| `npm start` | Executa `dist/index.js` (exige Node 24). |
| `npm run deploy` | Registra os slash commands no Discord. Rode sempre que mudar nome, subcomando ou opção de um comando. |
| `npm run prisma:push` | Aplica o schema no banco (o projeto **não usa migrations**). |
| `npm run economy:initialize` | Cria carteiras e orçamentos de clubes. Idempotente e não concede o bônus de novo. |
| `npm run competitions:prepare` | Prepara o banco antes do `prisma:push` quando já existem amistosos antigos (ver `docs/competicoes-operacao.md`). |
| `npm run seed:test-players` / `seed:test-match` | Popula um catálogo e uma partida de teste. **Não use em produção.** |
| `npm run verify:economy` | Integração da economia em um schema Postgres temporário, descartado ao final. |
| `npm test` | Suíte Jest. |
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Checks usados pelo CI. |
| `npm run check` | Typecheck + lint + testes. |

## Primeira execução

1. Suba o banco com `npm run prisma:push`.
2. Rode `npm run economy:initialize` uma única vez para criar as carteiras.
3. Carregue o catálogo de cartas (o bot lê a linha `dreemycards_players` com `fdc="1"`; use o seed de teste apenas em desenvolvimento).
4. Registre os comandos: `npm run deploy`.
5. Inicie o bot com `npm run dev` ou `npm start`.
6. No Discord, use `/registrar` para criar o seu time, depois `/help` para ver o menu de ajuda.

## Comandos do bot

A lista completa e as descrições aparecem no `/help`. Resumo por área:

**Cartas e economia**

- `/registrar`: cria o time (nome e sigla). Quase tudo depende disso.
- `/pack`: packs bronze, prata, ouro e lendário, além do pack diário gratuito.
- `/obter`: uma carta a cada hora. Repetidas são vendidas automaticamente.
- `/shop mostrar | comprar | vender`: loja de jogadores, com busca por nome ou ID.
- `/money`: saldo e aparência da carteira.
- `/elenco`: coleção com filtros e paginação.
- `/position auto | set` e `/time`: escalação e campo em imagem.
- `/match @usuario`: partida de cartas entre dois usuários, com placar ao vivo.
- `/historico`: últimos resultados.

**Roleplay de futebol**

- `/ficha`: ficha do jogador (atributos, treino, redistribuição, aparência, nacionalidade e carreira).
- `/clube`: painel do clube (elenco, financeiro, propostas, contratações, transferências e gestão).
- `/amistoso desafiado constante`: amistoso de rua em PvP, com lobby e convites.
- `/partida iniciar | status | testar | encerrar-teste`: partida agendada do clube e sessão de teste individual.
- `/competicao`: painel público com classificação, jogos, escalação, vagas e pênaltis.
- `/campeonato`: consulta e ações do jogador em campeonatos (listar, ver, jogos, escalar, vagas, ordem e disputa de pênaltis).
- Ações na bola: `/passe`, `/correr`, `/dominar`, `/drible`, `/cabeceio`, `/chute`, `/goleiro`, `/bola-parada` e `/defender`.
- `/previa-contratacao`: simula uma contratação de jogador sem clube, com proposta e contraproposta no canal.
- `/listar-ids-paises`: lista nomes e IDs dos cargos do servidor (respostas privadas; `apenas-paises:Sim` filtra só as seleções).

**Staff**

- `/admin`: painel efêmero com blacklist, dinheiro, cartas, partidas, RP, competições e recarga do catálogo. Ações destrutivas pedem confirmação por botão.
- `/campeonato-admin`: criação e gestão de campeonatos (também acessível pelo `/admin`).

## Como o código é organizado

```
src/
  index.ts          # boot: banco → economia → cliente → catálogo → eventos → comandos → login
  events/           # interactionCreate.ts é o ÚNICO roteador de interações
  commands/         # um arquivo por comando (classe que estende Command)
  controllers/      # UI e regras de interface (embeds, menus, collectors, painéis)
  economy/          # carteira, clubes, contratos e folha salarial (transações Serializable)
  competitions/     # campeonatos: edição, calendário, classificação, ao vivo e liquidação
  rp/               # motor do jogo de bola, fichas, clubes, amistosos e partidas
  config/           # preços, atributos, Série A, nacionalidades e cargos
  security/         # blacklist, rate limit, auditoria e validação de ambiente
  ui/               # tema, cores, mensagens padrão e geração de imagens (canvas)
prisma/schema.prisma # modelo de dados completo
tests/              # suíte Jest
scripts/            # seeds, verificações e utilitários de manutenção
docs/               # documentação de regras e operação
```

Convenções importantes:

- **Comandos e eventos** são carregados por varredura de diretório. Arquivos e pastas com prefixo `_` são ignorados.
- **Dinheiro** é sempre `BigInt` em reais inteiros. `formatMoney` só para exibição. Movimentos de dinheiro passam pela carteira e por uma transação Serializable.
- **JSON do Prisma** é lido apenas por leitores tipados (`src/competitions/json.ts`, `src/rp/stateJson.ts`), nunca com `as` direto.
- **Motor de jogo** (`src/rp/engine.ts`) é puro: recebe `random` como parâmetro, o que permite testes determinísticos.
- **Mensagens de erro** usam `replyError` ou `replySceneError`, que tratam interações já respondidas ou adiadas.

Para o mapa detalhado, veja o arquivo [`AGENTS.md`](AGENTS.md) e os tópicos em [`docs/topicos/`](docs/topicos/).

## Testes e qualidade

```bash
npm run check    # typecheck + lint + testes
```

O CI (`.github/workflows/ci.yml`) roda em todo push na `main` e em todo pull request: `npm ci`, `prisma generate`, `typecheck`, `lint`, `format:check` e `test`.

Formatação: Prettier com 4 espaços, `printWidth` 140 e aspas duplas.

## Deploy

O `squarecloud.app` na raiz descreve a aplicação para a SquareCloud (Node 24, `npm ci && npm run build` para build e `npm start` para execução). O bot também roda em qualquer host que aceite Node 24.

Fluxo típico após uma atualização:

1. `git pull`
2. Se o schema mudou: `npm run prisma:push` apontando para o banco correto.
3. `npm run build`
4. Reiniciar o processo.
5. `npm run deploy`, somente se a definição de um slash command mudou.

Alterações apenas de menus internos (como o da `/ficha` ou do `/clube`) não exigem novo registro.

## Documentação adicional

- [`AGENTS.md`](AGENTS.md): contexto técnico completo do projeto, incluindo regras de arquitetura e histórico de decisões.
- [`docs/topicos/`](docs/topicos/): um tópico por assunto (arquitetura, ficha, partidas, competições, economia, deploy…).
- [`docs/competicoes-operacao.md`](docs/competicoes-operacao.md) e [`docs/competicoes-decisoes.md`](docs/competicoes-decisoes.md): campeonatos.
- [`docs/rp/`](docs/rp/): regras de partidas, defesa, faltas, comemorações e campeonatos.
- [`docs/overview-rp.md`](docs/overview-rp.md): painel de resumo e estatísticas da partida.
- [`docs/narradores-rp.md`](docs/narradores-rp.md): narradores de partida.

## Contribuindo

1. Crie uma branch a partir da `main`.
2. Rode `npm run check` antes de abrir o pull request.
3. Se mudar o schema, inclua a instrução de `prisma:push` na descrição do PR. O projeto não usa migrations.
4. Se mudar a definição de um slash command, avise que `npm run deploy` é necessário.

## Licença

Distribuído sob a licença **GPL-3.0-only**.
