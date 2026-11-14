# Diretrizes de Engenharia, Arquitetura e Confiabilidade (DreemyCards)

Estas regras são obrigatórias em todas as sessões de desenvolvimento, refatoração ou correção de bugs neste repositório.

## 1. Fluxo de Trabalho: Spec-Driven + TDD
- **Especificação Antes do Código:** Nunca implemente uma mecânica nova direto em TypeScript. Apresente primeiro um plano curto contendo: impacto no `schema.prisma`, estados possíveis dos registros e comportamento em caso de erro ou cancelamento. Só escreva código após aprovação.
- **TDD em Regras de Negócio (`services/`):**
  1. **Red (Testes Primeiro):** Crie ou atualize o arquivo `.test.ts` cobrindo o fluxo principal, limites de borda e cenários de erro/concorrência *antes* da implementação. Rode os testes para confirmar a falha e aguarde aprovação.
  2. **Green (Implementação):** Escreva o código mínimo para passar nos testes. **É proibido apagar, comentar ou afrouxar asserções de testes** para fazê-los passar.
  3. **Refactor:** Limpe a estrutura mantendo a suíte verde.

## 2. Arquitetura e Controle de Complexidade
- **Separação Estrita de Camadas:**
  - **Handlers (`commands/`, `interactions/`):** Apenas validam entrada/permissões, confirmam a interação (`deferReply` / `deferUpdate`), chamam um **Service** e montam a resposta. É proibido colocar queries do Prisma, regras de economia ou renderização de Canvas diretamente nos handlers.
  - **Services (`services/`):** Concentram regras de negócio puras e orquestração de transações.
- **Limite de Tamanho:** Mantenha arquivos com **no máximo 300 linhas** e responsabilidade única. Se uma alteração ultrapassar esse limite ou misturar domínios, divida o módulo antes de continuar.
- **Reuso Obrigatório:** Antes de criar filas, caches, formatadores ou wrappers de banco, pesquise em `src/` se já existe abstração semelhante (ex.: fila e cache de renderização). Não duplique infraestrutura.
- **Tipagem Estrita:** Zero `any` (explícito ou implícito) e zero casts inseguros (`as Tipo` ou `as unknown as Tipo`) para silenciar o compilador. Valide entradas externas em tempo de execução.

## 3. Confiabilidade, Concorrência e SRE
- **Janela de 3s do Discord:** Toda interação que consulta banco, Redis ou rede externa deve executar `deferReply` ou `deferUpdate` imediatamente antes de qualquer operação de I/O.
- **Event Loop e Canvas:** Nunca bloqueie a thread principal. Use sempre `canvas.encode("png")` de forma assíncrona combinado com fila sequencial e cache. **É proibido usar `canvas.toBuffer()`** (síncrono).
- **Transações e Banco de Dados:**
  - **Nunca mantenha uma `$transaction` do Prisma aberta** enquanto aguarda resposta da API do Discord, Redis ou geração de imagem.
  - Operações financeiras, de inventário ou progresso sob disputa devem ser idempotentes e contar com repetição (*retry*) em caso de deadlock ou conflito de escrita.
- **Resiliência e Infraestrutura:**
  - Considere falhas de serviços externos (Redis fora do ar, canal deletado/403/404 no Discord) como cenários normais; aplique fallback ou descarte controlado sem travar filas globais.
  - Preserve o encerramento limpo (`SIGTERM` / `SIGINT`) e respeite o teto de memória do ambiente de hospedagem (buffers de imagem em cache devem ter limite/expiração).

## 4. Portão de Qualidade (Definition of Done)
- Nenhuma tarefa está concluída enquanto `typecheck`, `lint` e a suíte completa de testes (`npm run check`) não passarem sem erros.
- Nunca exponha stack traces ou erros crus do Prisma/Discord ao usuário final; retorne mensagens seguras e registre o detalhe técnico nos logs.
