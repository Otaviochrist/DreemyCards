# Desempate nos passes

Passe curto e passe longo com oposição agora rerrolam ataque e defesa quando os valores empatam. Cada lado usa a própria ficha, posição e habilidade. O ataque já salvo e o clique inicial da defesa são consumidos uma vez; somente os dados do desempate são sorteados novamente, como nos outros duelos existentes.

O resultado informa o empate inicial, a quantidade de desempates e os dados finais. Exemplo: Empate em8; nova rolagem:10 vs6. A informação de rolagem anterior no embed passa a ser identificada como inicial. O resultado final pode favorecer o passe ou a recuperação da defesa e ainda precisa satisfazer a mínima do passe.

Desempates não gastam ações adicionais, não duplicam estatísticas e não criam um novo contato faltoso. Uma falta já detectada na primeira resposta é tratada antes da disputa; vantagem só é aplicada quando houver sucesso ofensivo definido. Empate sem vantagem definida nesse contato mantém a cobrança de falta.

Se32 desempates consecutivos ainda empatarem, permanece o limite de segurança já existente no motor: vantagem do atacante, declarada no texto. O passe ainda precisa satisfazer a mínima. Não há loop infinito.

Cobrança de falta por passe e lançamento GK permanecem sem oposição. Empate de finalização contra o goleiro continua resultando em escanteio. Esta correção não muda essas regras.

O pacote leve altera apenas engine.ts e actionUi.ts, faz backup, confere a base e gera build. Pare o bot, confira com --check, instale e reinicie a instância existente. Não há alteração de comandos ou schema. Versão completa atualizada contém a mesma correção e os testes.
