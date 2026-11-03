# Artilharia e assistências por edição

Abra `/competicao`, selecione **Artilharia** ou **Assistências** e escolha a edição/temporada. O painel é público, tem páginas de dez jogadores e o botão **Atualizar ranking**. Não exige comandos slash adicionais nem novo registro no Discord.

## O que conta

- Gols e assistências são associados ao Discord ID do personagem humano que participou do lance, nunca ao narrador de um NPC.
- NPCs não têm entradas nos rankings. Um gol humano com passe de NPC conta para o humano; uma assistência humana para gol de NPC conta para o humano. Cada contribuição é avaliada separadamente.
- Contam gols do tempo normal, prorrogação e cobranças de pênalti durante a partida. A disputa de pênaltis fica fora.
- A assistência segue a regra do overview: último companheiro a completar o passe para o autor do gol, mantendo a ligação até perda/interrupção da posse. Não há autoassistência.
- Cada edição tem seus próprios números. Troca de clube não zera a contagem do usuário naquela edição; os clubes pelos quais contribuiu aparecem na linha dele.
- Gols já resolvidos em jogos ao vivo entram como provisórios. Ataques aguardando defesa ainda não são gols. Use Atualizar ranking para consultar o estado mais recente; o painel não edita sozinho todas as mensagens antigas.

## Carreira do jogador

`/ficha` → **Carreira** soma as mesmas contribuições de todas as edições do servidor, com total e divisão por temporada. Além de gols e assistências, usa `playerActions` congelado no resultado (passes, chutes, dribles, desarmes, defesas do goleiro) e as escalações do jogo para jogos, V/E/D e jogos sem sofrer gol. As mesmas exclusões valem: W.O., disputa de pênaltis e NPCs não contam. Código: `src/competitions/career.ts` e `src/rp/careerUi.ts`.

## Encerramento, revisão e histórico

O encerramento grava as contribuições individuais no JSON da revisão do resultado, na mesma transação. A consulta usa uma única contribuição por partida e a revisão vigente, sem incrementos repetidos de um contador global. Ao concluir um jogo, a contribuição provisória é substituída pela definitiva.

W.O., partidas canceladas, reiniciadas sem conclusão, jogos de outra edição e avanços sem confronto não contam. Reiniciar o jogo retira a contribuição anterior; o jogo refeito passa a valer quando seu novo histórico produzir gols.

Correção que mantém o placar preserva a autoria já congelada. Correção que altera o placar sem informar autores retira os dados individuais daquela partida; o painel avisa que não há autoria confirmada. Não atribui gols extras a jogadores nem reaproveita autores de um resultado substituído.

Resultados antigos comprovadamente disputados pelo motor podem ser lidos do overview persistido, quando o placar e a autoria correspondem à revisão vigente. Placares administrativos/simulados sem eventos não geram artilheiros inventados. Históricos parciais contam apenas os eventos existentes e são sinalizados. Empates no ranking compartilham posição (1º, 1º, 3º).

## Instalação e teste

O pacote inclui o overview e os narradores anteriores, aceitando as bases reconhecidas com ou sem essas atualizações. Extraia o ZIP em Downloads/Att dreemy. Dentro de DreemyCards:

```bash
node "$HOME/Downloads/Att dreemy/competicao-rankings/instalar.cjs" --check
```

Se compatível, repita sem `--check` e reinicie a instância existente. O instalador guarda backup e faz o build, sem alterar o schema nem registrar comandos.

Teste uma partida de competição com um gol humano e uma assistência humana; consulte as duas opções da mesma edição. Faça um gol de NPC para conferir que o narrador não entra na artilharia por esse gol. Atualize o painel duas vezes e confirme que o total não duplica. Confira outra edição para verificar separação. Cobranças de disputa de pênaltis não devem mudar os rankings.
