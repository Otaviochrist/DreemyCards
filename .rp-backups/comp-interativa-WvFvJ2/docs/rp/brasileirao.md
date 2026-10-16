# Brasileirão com os vinte clubes prontos

A opção **Brasileirão (20 clubes)** em `/campeonato-admin criar` cria um rascunho com todos os clubes da Série A do catálogo de 2026. Também está disponível em `/admin` → Gerenciar competições → Criar competição, no campo `formato` (valor `brasileirao`).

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
- Ligas personalizadas, grupos e mata-matas continuam recebendo participantes manualmente. Somente a opção explícita Brasileirão preenche os vinte.
- Competições existentes não são convertidas nem recebem novos participantes automaticamente.

## Criar no Discord

1. Abra `/campeonato-admin criar`.
2. Informe `nome` (ex.: Brasileirão), `temporada` (ex.: 2026), `formato: Brasileirão (20 clubes)` e o canal da competição.
3. Copie o ID retornado. Abra `/campeonato-admin previa id:<ID>` para conferir os participantes e o calendário.
4. Se quiser ajustar uma força antes da publicação, use `/campeonato-admin participante id:<ID> equipe:<clube> forca:<valor>`. Isso edita o clube já incluído. Os vinte participantes do modelo são fixos.
5. Configure regras, faixas e prêmios conforme sua temporada. Publique pelo fluxo existente somente depois de conferir a prévia.

O mesmo fluxo está no painel `/admin`. No formulário de criação, preencha `formato` com `brasileirao`.

## Instalar esta atualização

1. Baixe `brasileirao-rp.zip` e extraia em `Downloads/Att dreemy`.
2. Entre na pasta do projeto DreemyCards e execute:

   ```bash
   bash "$HOME/Downloads/Att dreemy/brasileirao-rp/instalar.sh"
   npm run deploy
   ```

3. Reinicie sua instância existente do bot. O registro de comandos adiciona a opção Brasileirão; o reinício cadastra os clubes ausentes.

O instalador guarda backup em `.rp-backups`, preserva banners existentes e executa o build. Ele inclui as correções anteriores de RP e reconhece as versões de banners, o primeiro pacote de correções e o pacote de disciplina. Não aplique `git apply` ao ZIP. Não houve alteração de schema; esta atualização não exige `prisma:push`.

Os testes verificam a criação dos vinte clubes, preservação de dono/saldo, repetição sem duplicar crédito, modelo exclusivo do Brasileirão, edição de força, integridade dos participantes e calendário completo. A verificação local não cria uma competição no seu servidor: isso ocorre quando você usar o novo modelo após instalar.
