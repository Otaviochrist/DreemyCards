# Correções do amistoso

Base: `fe26f14e1945d14b24ac971ad98e709737a1abac`, com os banners já entregues preservados.

- `/dominar`: recepção alta ou baixa. `/cabeceio`: bola alta ou recepção híbrida de lateral; uma bola rasteira comum continua proibida.
- No amistoso com um humano por lado, o adversário sempre responde, usando o atributo da ação e sua ficha. Times maiores e partidas oficiais mantêm a cobertura por posição/setor e NPC nas vagas.
- Cabeceio: primeira resposta usa cabeceio. Ao gol, a vitória aérea abre uma segunda resposta com defesaGk, sem sortear outra cabeçada. Passe/domínio não abrem a etapa de goleiro.
- Corrida exige concluir `/drible`; só a corrida incrementa o contador. Drible exige mínima, estrelas e duelo contra desarme. O carrinho reutiliza o mesmo roll para verificar falta e resolver a oposição.
- Bola parada exige sua cobrança; saída inicial, após gol e de segundo tempo aceita apenas passe curto. Acrescentada opção Escanteio em `/bola-parada`.
- Passe para fora desloca o lateral um setor à frente antes de inverter a perspectiva: 1/7 vira 2/7, correspondente a 6/7 para quem cobra. A cobrança não desloca outro setor.
- Sair do gol apenas fecha o ângulo: goleiro, ataque adversário em 6/7 ou 7/7, bola em jogo, d12 fixo. Resultado 1–5 dá −1; 6 é neutro; 7–12 dá +1 na próxima defesa. Não modifica a ficha, não acumula nem beneficia pênaltis; a finalização ou perda de posse limpa o efeito.
- Relógio resolve a ação antes de trocar período/encerrar, preservando os gols. Corrida e sua resposta de drible terminam antes da troca. Segundo tempo volta a 4/7, com aviso e saída por passe curto.
- Aviso em 20/21. Ao alcançar o limite, ataque iniciado em 5/7–7/7 continua além de 21 até gol, defesa com posse ou recuperação adversária; escanteio, falta ou pênalti mantêm a cobrança. Não há limite adicional de ações para essa sequência, conforme a regra aprovada.

## Instalação

Extraia o pacote, abra o terminal na pasta DreemyCards e execute `bash /caminho/correcao-amistoso-rp/instalar.sh`.
O instalador aceita a base do GitHub e os pacotes anteriores de 4, 11 ou 12 banners. Verifica o patch inteiro antes de aplicar, guarda cópia do código anterior, preserva imagens existentes e executa o build. Se houver alterações incompatíveis, para sem sobrescrever o código.
Depois de um build aprovado, execute `npm run deploy` para registrar a nova opção Escanteio e reinicie a instância existente do bot. Não é necessário alterar schema ou reinicializar economia.

## Teste manual no Discord

1. Abra um novo amistoso 1×1. Passe curto deve chamar a defesa humana; passe longo também, seguido de domínio ou cabeceio na recepção alta.
2. Confirme a saída por passe curto. Correr, passe longo e cobranças de outro tipo devem ser rejeitados na saída.
3. Em um lateral, tente passe longo: deve ser rejeitado. Cobre Lateral e tente dominar ou cabecear a recepção. Em passe curto normal, cabecear deve ser rejeitado.
4. Execute Correr e depois Drible; o adversário deve responder. O contador sobe uma vez.
5. Em bola alta em 6/7, cabeceio ao gol pede cabeceio defensivo; se o ataque vence, pede defesa do goleiro. O gol só aparece após essa segunda resposta.
6. Com ficha de goleiro e adversário atacando em 6/7 ou 7/7, use Sair do gol antes de sua defesa. Confira o d12 e o modificador; tentar novamente antes da finalização deve ser rejeitado.
7. Confira o aviso de último lance, o gol contabilizado antes do fim e a continuidade de escanteio/falta/pênalti. No intervalo, conferir aviso, setor 4/7 e saída por passe curto.

As verificações locais usam testes automatizados e respostas Discord simuladas, sem acessar produção. A partida real deve ser retestada após instalação e reinício.
