# Atualização do commit36bc700 para DreemyCards5.0.1

Este pacote foi preparado diretamente sobre o commit36bc700f3c4f7de58c002c9e227a2bce6679bf49 do repositório Otaviochrist/DreemyCards, publicado em15/10/2026. Seu computador e o GitHub estavam nessa mesma versão; executar git pull novamente não traz as alterações que ainda estavam nos pacotes desta conversa.

O pacote reúne gerenciamento de competições, narradores, overview, rankings e as correções da auditoria. O instalador valida os arquivos antes de copiar, cria backup e faz o build. Não usa bash. Não publica commits, inicia processos, registra comandos ou executa SQL automaticamente.

## Instalação no seu Windows

1. Pare a instância existente do bot.
2. Extraia `atualizacao-36bc700.zip` na pasta `C:\Users\ohchrist\Downloads\att dreemy`.
3. No Git Bash, entre na pasta do seu projeto:

```bash
cd "$HOME/Downloads/DreemyCards"
```

4. Confira o pacote e instale; os comandos encadeados param se houver erro:

```bash
node "$HOME/Downloads/att dreemy/atualizacao-36bc700/instalar.cjs" --check &&
node "$HOME/Downloads/att dreemy/atualizacao-36bc700/instalar.cjs"
```

5. Prepare os dois recursos de banco exigidos pelas atualizações de gerenciamento e registre os comandos:

```bash
npm run competitions:prepare-wizard &&
npm run deploy
```

O preparador de banco está em `scripts/prepare-competition-wizard.cjs`. Ele usa o `.env` existente e apenas garante, com IF NOT EXISTS, a coluna JSON workflow em dreemycompetitions_editions e a tabela dreemyeconomy_salary_awards com seus índices. Se o mesmo banco já foi atualizado no outro PC, a preparação é idempotente. Não exclui tabelas, dados, fichas, saldos ou competições. Não é necessário prisma:push nem aceitar perda de dados para esta diferença de schema.

6. Reinicie a instância existente e confira a versão:

```bash
node -p "require('./package.json').version"
```

Ela deve mostrar5.0.1. O comando git log continuará mostrando36bc700 até você salvar as alterações em um novo commit.

Se o projeto ainda não tiver node_modules, rode npm ci antes de usar o instalador. As versões das dependências no lockfile são iguais às do commit36bc700; o ajuste no lockfile atualiza a identificação da versão do projeto.

## Conferência no Discord

- `/admin`: gerenciamento passo a passo, premiação salarial e de transferências.
- `/amistoso constante:3` sem desafiado: lobby contra equipe automática.
- Narração de NPCs aliados, seleção de personagem/destinatário, preservação de rolagens e defesa humana por clique.
- Partida nova: overview, gols/assistências e rankings de competição sem NPCs.

Consulte também `docs/correcoes-auditoria.md` para o roteiro de regressão e limitações das partidas antigas já abertas. A afirmação de que a auditoria isolada não alterava o schema referia-se à base mais recente do outro computador; o pacote desta base anterior inclui as duas adições de gerenciamento descritas acima.

## Salvar no GitHub depois de testar

Revise os arquivos antes de publicar:

```bash
git status --short
git diff --stat
git add src prisma scripts tests docs package.json package-lock.json .gitignore eslint.config.mjs squarecloud.app
git diff --cached --stat
git commit -m "Atualiza gerenciamento, narradores e correcoes do RP 5.0.1"
git push origin main
```

`.env`, node_modules, dist e .rp-backups não são incluídos nesses comandos. O arquivo .gitignore atualizado também ignora os backups dos instaladores. O pacote preserva seus escudos e configurações de hospedagem, ajustando somente o comando BUILD conhecido do SquareCloud para npm ci.

Nos outros computadores, depois de esse commit estar no GitHub, o fluxo passa a ser git pull --ff-only, npm ci, npm run build e npm run deploy quando mudar a definição dos comandos. Assim os PCs usam a mesma versão sem reinstalar pacotes incrementais.
