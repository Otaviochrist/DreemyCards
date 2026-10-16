# Brasileirão com os vinte clubes prontos

O painel `/admin` → **Criar competição** abre um modal com três caixas de seleção: competição, temporada e canal de jogos/tabela. O catálogo começa com **Brasileirão**, com os vinte clubes da Série A de 2026 e turno e returno. Nome e formato são definidos pelo modelo; não há campo livre nem canal de negociações.

Os modelos permitidos ficam em `src/config/competitionTemplates.ts`. Adicione novos campeonatos nesse catálogo pelo código. As temporadas disponíveis são o ano atual em São Paulo e os dois seguintes. O mesmo catálogo restringe `/campeonato-admin criar` e a criação dentro de Gerenciar competições.

## Forças iniciais

São estimativas iniciais de força relativa para o balanceamento do RP, ajustáveis pela staff. Não são uma classificação oficial nem valores atualizados automaticamente por resultados reais.

| Constante | Dado base do NPC | Clubes |
| --- | --- | --- |
| 3 | d15 | Flamengo, Palmeiras |
| 2 | d14 | Atlético Mineiro, Bahia, Botafogo, Corinthians, Cruzeiro, Fluminense, São Paulo |
| 1 | d13 | Athletico Paranaense, Grêmio, Internacional, Red Bull Bragantino, Santos, Vasco |
| 0 | d12 | Chapecoense, Coritiba, Mirassol, Remo, Vitória |

A constante afeta os NPCs. Humanos continuam usando suas fichas. Penalidades de posição e bônus continuam funcionando como na atualização de disciplina.

## O que fica automático

- O bot cria os clubes ausentes do catálogo ao iniciar. Clubes já existentes mantêm seus donos, constantes editadas e orçamento disponível; o orçamento inicial é concedido uma única vez pelo sistema financeiro existente.
- Um novo rascunho no modelo Brasileirão vem com os vinte participantes vinculados aos clubes do RP e as forças desta tabela. Não é necessário adicionar cada clube manualmente.
- O padrão é turno e returno: ao abrir a prévia, são gerados 380 jogos em 38 rodadas, 19 em casa e 19 fora por clube.
- Outros formatos só ficam disponíveis para criação quando cadastrados no código; o modelo Brasileirão preenche os vinte participantes.
- Competições existentes não são convertidas nem recebem novos participantes automaticamente.

## Criar no Discord

1. Abra `/admin` → Criar competição.
2. Selecione Brasileirão, a temporada e o canal de jogos/tabela.
3. Envie o modal. O rascunho já terá os vinte clubes e suas forças.
4. Em Gerenciar competições, confira participantes e prévia e ajuste forças, faixas e prêmios antes de publicar.

Também é possível usar `/campeonato-admin criar modelo:brasileirao temporada:<ano> canal:<canal>`, com as mesmas opções cadastradas.

## Instalar esta atualização

1. Baixe `competicao-admin-modelos.zip` e extraia em `Downloads/Att dreemy`.
2. Entre na pasta do projeto DreemyCards e execute:

   ```bash
   bash "$HOME/Downloads/Att dreemy/competicao-admin-modelos/instalar.sh"
   npm run deploy
   ```

3. Reinicie sua instância existente do bot. O registro atualiza as escolhas de criação; o reinício carrega o novo modal e cadastra os clubes ausentes.

O instalador guarda backup em `.rp-backups`, preserva banners existentes e executa o build. Ele inclui as correções anteriores de RP e reconhece as versões de banners, o primeiro pacote de correções e o pacote de disciplina. Não aplique `git apply` ao ZIP. Não houve alteração de schema; esta atualização não exige `prisma:push`.

Os testes verificam a criação dos vinte clubes, preservação de dono/saldo, repetição sem duplicar crédito, modelo exclusivo do Brasileirão, edição de força, integridade dos participantes e calendário completo. A verificação local não cria uma competição no seu servidor: isso ocorre quando você usar o novo modelo após instalar.
