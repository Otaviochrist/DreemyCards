# Faltas, cartões e continuação com NPCs

Atualização de 14/10/2026 para o amistoso e o motor compartilhado do RP. Inclui as [correções anteriores do amistoso](correcoes-amistoso.md).

## Regras confirmadas

- Bônus alteram o tamanho do dado: d12 +2 vira d14, com resultados de 1 a 14. O embed e o resultado usam o mesmo cálculo. A penalidade de posição continua sendo aplicada antes do bônus.
- A saída do goleiro fecha o ângulo com d12 fixo em 6/7 ou 7/7. Resultados 1–5 reduzem uma face da próxima defesa; 6 é neutro; 7–12 aumentam uma face. O modificador é consumido na finalização e não afeta cobranças de pênalti.
- `/defender` oferece **Desarme** e **Carrinho**. Respostas aéreas usam Cabeceio; goleiros usam o atributo da defesa correspondente.
- O mesmo resultado da defesa define a falta e a disputa. Quando há falta, um sorteio independente decide o cartão pelas porcentagens abaixo.
- A falta preserva a posse do ataque e o setor do contato: 1–5 = falta; 6–7 = pênalti, na perspectiva do ataque.
- Segundo amarelo e vermelho direto expulsam. Expulsos não podem agir, receber passe, defender, rolar no lugar ou participar dos pênaltis. `/partida status` mostra os cartões e os jogadores aptos.
- Carrinho consome **uma ação extra**, com ou sem recuperação ou falta. Ele usa Desarme e não ganha bônus próprio no duelo. A corrida já contada não é contada outra vez pelo drible.
- Uma falta no último turno mantém a cobrança pendente; o resultado da cobrança e as respostas obrigatórias são resolvidos antes de terminar o período.
- Sem humanos aptos no time com a posse, os NPCs restantes executam uma ação por ciclo de 15 segundos. Havendo defensor humano, a oposição continua aguardando o clique dele.
- Cada lado conserva suas sete vagas originais. Um expulso não recebe substituto; cartões de NPCs também persistem no estado da partida e após reinício.
- Lesão por contato do carrinho continua reservada para a atualização futura combinada. As lesões de treino/pós-jogo já existentes continuam funcionando.

## Probabilidades por resultado da defesa

Todas as linhas desta tabela são faltas. “Sem cartão” significa falta sem punição disciplinar. Acima das faixas, a disputa segue normalmente.

| Defesa | Roll | Vermelho direto | Amarelo | Sem cartão |
| --- | ---: | ---: | ---: | ---: |
| Desarme | 1 | 30% | 70% | 0% |
| Desarme | 2 | 5% | 50% | 45% |
| Desarme | 3 | 0% | 25% | 75% |
| Carrinho | 1 | 70% | 30% | 0% |
| Carrinho | 2 | 30% | 60% | 10% |
| Carrinho | 3 | 10% | 65% | 25% |
| Carrinho | 4 | 0% | 50% | 50% |
| Carrinho | 5 | 0% | 25% | 75% |
| Carrinho | 6 | 0% | 0% | 100% |
| Cabeceio defensivo | 1 | 0% | 100% | 0% |
| Cabeceio defensivo | 2–3 | 0% | 0% | 100% |

O roll vem do dado efetivo. Exemplo: com habilidade que expande o Cabeceio para d14, o resultado 1 continua sendo 1 e pode causar falta/amarelo.

## Instalar

1. Baixe `disciplina-rp.zip` e extraia. O ZIP contém a pasta `disciplina-rp` com `instalar.sh`, patches, banners e esta documentação.
2. No terminal, entre na pasta do seu repositório DreemyCards. Use Node.js 24 ou mais recente e mantenha as dependências já instaladas.
3. Execute o instalador usando o caminho da pasta extraída. Exemplo para a localização usada anteriormente:

   ```bash
   cd '/storage/home/otavio.christ/DreemyCards'
   bash "$HOME/Downloads/Att dreemy/disciplina-rp/instalar.sh"
   ```

4. Após `Build concluído`, registre a opção atualizada de `/defender`:

   ```bash
   npm run deploy
   ```

5. Reinicie a instância existente do bot pelo mesmo método que você já usa. `npm run dev` usa os fontes; `npm start` usa o build. Evite iniciar uma segunda instância junto da atual.

O instalador reconhece a versão do GitHub usada como base, as três variantes anteriores de banners e o primeiro pacote de correções do amistoso. Ele verifica a compatibilidade antes de alterar os arquivos, guarda uma cópia em `.rp-backups`, preserva banners já existentes e roda o build. Pode ser executado novamente. Se houver conflito com uma edição posterior, ele para antes de sobrescrever o código.

Não use `git apply` no ZIP. O instalador escolhe o patch correto. Não houve mudança de schema; não é necessário `prisma:push` para esta atualização.

## Conferir no Discord

- Abra um amistoso com um humano de cada lado e confirme que passe, drible e cabeceio chamam a oposição humana.
- No drible, faça `/correr` antes. Compare o contador usando Desarme e Carrinho: Carrinho deve consumir uma ação a mais.
- Confira a punição quando sair um resultado da tabela: falta ou pênalti no setor do contato, posse preservada e cartão indicado.
- Após expulsão, use `/partida status`: o jogador aparece expulso e seus comandos são rejeitados. Quando seu time recuperar a posse, os NPCs restantes devem continuar no próximo ciclo.
- Confira no embed de uma habilidade +2 o dado expandido, por exemplo Cabeceio d14. Fechar ângulo continua mostrando d12 fixo.
- Teste um gol no último turno e uma cobrança que nasce no último turno: o resultado deve aparecer antes do fim.

As probabilidades, segundo amarelo, contador, espelhamento dos lados, reinício do estado e continuação dos NPCs são cobertos pelos testes automatizados. A validação local usa banco e Discord simulados; a confirmação na instância ativa depende de instalar, registrar os comandos e reiniciar o bot.
