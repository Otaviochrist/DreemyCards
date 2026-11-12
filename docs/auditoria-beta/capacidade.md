# Relatório de capacidade e limites (beta)

Resultados dos testes de carga sobre o commit `e10f4b3`, medidos em 12/11/2026 em harness isolado, com PostgreSQL local e Discord simulado. Os números balizam a capacidade da arquitetura antes do lançamento; não são uma promessa para a hospedagem de produção.

## 1. Curva de carga base (2 minutos)

- **Comportamento:** estável até 32 usuários simultâneos nos dois perfis testados, em três repetições por patamar.
- **Ponto de falha:** reprovado em 64 usuários. Com o pôster, por erros, confirmação lenta e saturação do event loop; sem o pôster, só pelo atraso do event loop.
- Os patamares entre 32 e 64 não foram testados.

"Usuário simultâneo" é alguém fazendo uma ação a cada 5 a 15 s. 22 usuários equivalem a cerca de 130 ações por minuto, com 4 partidas ao vivo.

## 2. Ensaios sustentados (15 minutos)

A diferença entre os dois cenários é causada pela renderização do pôster da rodada (achado A-05).

### Cenário A: com o pôster da rodada (código atual)

- **Resultado (22 e 32 usuários):** **reprovados**.
- **Métrica crítica:** confirmação p99 de 2,4 s; o critério é ficar abaixo de 2,0 s.
- **Limite do Discord:** com 22 usuários, nenhuma de 1.973 interações passou dos 3 s, mas a margem é pequena. Com 32 usuários, 6 de 2.885 passaram e teriam expirado em produção.
- **Consumo (22 usuários):** RSS de 443 MB para cerca de 497 MB, estável a partir dos 6 minutos. Memória externa do Canvas entre 10 e 27 MB, sem crescimento. Nenhuma fila acumulou.

### Cenário B: sem o pôster da rodada

- **Resultado (22 e 32 usuários):** **aprovados**.
- **Métrica crítica:** confirmação p99 de 0,22 s.
- **Consumo:** CPU máxima de 10% com 22 usuários e de 16% com 32. RSS estável em 314 MB (22 usuários) e 300 MB (32 usuários).

Este cenário retira o pôster da carga; não é o código corrigido. Com cache, a primeira renderização de cada rodada ainda bloqueia o processo por cerca de 2 s. O cenário mostra o teto que a correção pode alcançar, não o que ela entrega.

## 3. Recomendação de limites e condições

| Condição de infraestrutura e código | Limite recomendado |
| :--- | :--- |
| **Pôster corrigido (A-05) e RAM de 512 MB ou mais** | **22 usuários simultâneos.** 32 é o teto testado, sem margem: 64 já reprova. Estimativa a confirmar com novo ensaio de 15 minutos |
| **Código atual e RAM de 512 MB ou mais** | **Nenhum patamar aprovado em 15 minutos.** Com 22 usuários não houve interação expirada, mas a margem é pequena |
| **Hospedagem com menos de 512 MB (o manifesto declara 128 MB)** | **Não abrir o beta.** A primeira renderização do pôster encerra o processo por falta de memória |

Os 22 usuários são 70% do maior patamar estável (32), arredondados para baixo, como pede o plano da auditoria.

> **Aviso de método:** nesta medição, CPU, PostgreSQL local e memória (com 512 MB ou mais) não foram o gargalo. A barreira é o bloqueio do event loop pelo pôster. Depois de corrigir o A-05, o ensaio de 15 minutos precisa ser repetido com o pôster no perfil para oficializar a capacidade. Latência do banco de produção, limites do Discord e CPU real da instância não foram medidos e podem reduzir o limite.

## Anexo: medições completas

### Ambiente

| Item | Valor |
| --- | --- |
| Máquina | Intel i5-1235U, 12 CPUs lógicas, 31 GB; frequência máxima limitada a 1,3 GHz nos núcleos usados |
| Processo do bot | Node 24.21.0, preso a 1 CPU (`taskset`), heap máximo de 768 MB, memória declarada de 1.024 MB |
| Banco | PostgreSQL 17 em contêiner local, dados em memória, latência próxima de zero, pool de 5 conexões |
| Discord | Simulado em processo, respostas imediatas |
| Carga | Malha aberta, agenda fixa por semente (20261112); 40% consultas, 20% imagens, 20% lances de partida, 10% ficha, 10% mercado |
| Medição | 30 s de aquecimento e 120 s medidos por repetição na curva; 900 s nos ensaios longos; janelas de 30 s |

Critérios de reprovação, em duas janelas seguidas: RSS acima de 80% da memória declarada, CPU acima de 90%, erro inesperado acima de 1%, confirmação p99 de 2 s ou mais, atraso do event loop p99 de 250 ms ou mais. Também reprovam: fila crescendo nas três últimas janelas, menos de 95% da carga concluída, não drenar em 120 s, qualquer falha de reconciliação.

### Curva de carga

Três repetições por patamar; a tabela mostra o pior valor entre as três.

#### Perfil com o pôster da rodada

| Usuários | Ações/s | Confirmação p95 | Confirmação p99 | Acima de 3 s | Erros | CPU máx. | Atraso p99 do event loop | Maior bloqueio | RSS pico | Resultado |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 0,10 | 13 ms | 13 ms | 0 | 0 | 9% | 13 ms | 2,05 s | 313 MB | Estável |
| 2 | 0,20 | 7 ms | 8 ms | 0 | 0 | 16% | 14 ms | 2,60 s | 344 MB | Estável |
| 4 | 0,40 | 79 ms | 1,33 s | 0 | 0 | 9% | 13 ms | 2,23 s | 366 MB | Estável |
| 8 | 0,81 | 1,57 s | 2,31 s | 0 | 0 | 33% | 20 ms | 2,31 s | 419 MB | Estável |
| 16 | 1,55 | 1,13 s | 1,88 s | 0 | 0 | 30% | 22 ms | 2,03 s | 457 MB | Estável |
| 32 | 3,23 | 1,45 s | 1,98 s | 0 | 0 | 41% | 33 ms | 2,04 s | 504 MB | Estável |
| 64 | 6,37 | 3,71 s | 4,30 s | 88 | 41 | 91% | 1,92 s | 3,91 s | 533 MB | **Reprovado** nas 3 repetições |

#### Perfil sem o pôster

| Usuários | Ações/s | Confirmação p95 | Confirmação p99 | Acima de 3 s | Erros | CPU máx. | Atraso p99 do event loop | Maior bloqueio | RSS pico | Resultado |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 0,10 | 16 ms | 16 ms | 0 | 0 | 4% | 12 ms | 0,46 s | 274 MB | Estável |
| 2 | 0,20 | 11 ms | 12 ms | 0 | 0 | 6% | 13 ms | 0,46 s | 271 MB | Estável |
| 4 | 0,40 | 9 ms | 0,26 s | 0 | 0 | 5% | 13 ms | 0,54 s | 274 MB | Estável |
| 8 | 0,81 | 0,18 s | 0,53 s | 0 | 0 | 13% | 13 ms | 0,53 s | 300 MB | Estável |
| 16 | 1,55 | 0,26 s | 0,46 s | 0 | 0 | 13% | 13 ms | 0,52 s | 291 MB | Estável |
| 32 | 3,23 | 0,34 s | 0,64 s | 0 | 0 | 27% | 14 ms | 0,84 s | 318 MB | Estável |
| 64 | 6,37 | 0,67 s | 1,37 s | 0 | 0 | 47% | 0,40 s | 1,62 s | 390 MB | **Reprovado** em 1 de 3 repetições |

- Maior patamar estável e repetível: **32**, nos dois perfis. 70% arredondado para baixo: **22**.
- Em 64 com o pôster, os 41 erros foram todos "Unable to start a transaction in the given time": o pool de 5 conexões esgotou enquanto o processo estava bloqueado.
- Em 64 sem o pôster, não houve erro nem confirmação lenta; a reprovação foi só pelo atraso do event loop (0,40 s).
- Os patamares entre 32 e 64 não foram testados.

### Ensaios de 15 minutos

| Ensaio | Confirmação p50 / p95 / p99 | Acima de 3 s | Erros | CPU máx. | Atraso p99 | Maior bloqueio | RSS início → fim | Memória externa | Fila de avisos (máx.) | Resultado |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 22 usuários, com pôster | 17 ms / 1,67 s / 2,39 s | 0 de 1.973 | 0 | 42% | 31 ms | 3,12 s | 443 → 491 MB (pico 498) | 10–27 MB | 3 itens, 14 s | **Reprovado**: p99 ≥ 2 s em janelas seguidas |
| 32 usuários, com pôster | 16 ms / 1,77 s / 2,37 s | 6 de 2.885 | 1 | 63% | 214 ms | 2,77 s | 402 → 458 MB (pico 496) | 11–27 MB | 2 itens, 12 s | **Reprovado**: p99 ≥ 2 s em janelas seguidas |
| 22 usuários, sem pôster | 13 ms / 45 ms / 0,22 s | 0 de 1.973 | 0 | 10% | 13 ms | 0,34 s | 274 → 314 MB | até 15 MB | 3 itens, 15 s | Estável |
| 32 usuários, sem pôster | 14 ms / 76 ms / 0,21 s | 0 de 2.885 | 0 | 16% | 14 ms | 0,35 s | 290 → 300 MB | até 15 MB | 2 itens, 13 s | Estável |

- **CPU:** longe do limite em todos. Com o pôster a CPU dobra a triplica, mas o problema é o bloqueio contínuo, não o consumo médio.
- **Memória:** o RSS sobe nos primeiros 5 a 6 minutos e estabiliza; não cresceu na segunda metade de nenhum ensaio. A memória externa do Canvas oscila entre 10 e 27 MB e volta ao piso: não há vazamento visível em 15 minutos. O pôster acrescenta cerca de 180 MB ao RSS.
- **Event loop:** sem o pôster, o maior bloqueio é o da imagem de overview (0,35 s). Com o pôster, há um bloqueio de 2 a 3 s em quase toda janela de 30 s.
- **Filas:** nenhuma acumulou. Interações em andamento voltaram a zero entre janelas, a fila de avisos nunca passou de 3 itens nem de 15 s (um ciclo do worker) e todos os ensaios drenaram em menos de 0,1 s.
- **Integridade:** reconciliação limpa ao final dos quatro ensaios.
- O único erro (32 usuários, com pôster) foi um conflito de escrita em `dreemyrp_street_matches.updateMany`, do tipo descrito em A-07/A-08.

Ressalva de método: os dois ensaios com pôster rodaram ao mesmo tempo nas CPUs 2 e 3, que são o mesmo núcleo físico, e isso pode ter piorado os dois (bloqueio de 2,0–3,1 s contra 1,8–2,1 s no ensaio isolado). Os ensaios sem pôster rodaram em núcleos físicos separados. A conclusão não muda: uma renderização isolada já ocupa quase todo o limite de 2 s.

### Renderização isolada (1 CPU)

| Imagem | Tempo mediano | Maior bloqueio do event loop | Tamanho |
| --- | --- | --- | --- |
| Pôster da rodada | 1,99 s | 2,08 s | 1,4 MB |
| Overview, resumo, cache frio | 0,22 s | 0,23 s | 245 KB |
| Overview, resumo, cache quente | 0 ms | 2 ms depois da primeira | 243 KB |
| Overview, estatísticas | 0,15 s | 0,22 s | 130 KB |
| Overview, eventos | 0,18 s | 0,19 s | 157 KB |
| Escalação do `/time` | 0,06 s | 0,03 s | 37 KB |

O pôster não tem cache e é refeito a cada navegação do calendário. A segunda revisão mediu 3,6–3,9 s com a máquina ocupada e custo quase todo fixo (2,4 s com um jogo só). A tabela de classificação não foi medida.

### Memória

| Situação | RSS |
| --- | --- |
| Processo iniciado, 27 comandos carregados, antes do login | 225 MB (76 MB anônimos; o resto é binário e bibliotecas) |
| Até 32 usuários, sem pôster | 270–320 MB |
| Até 32 usuários, com pôster | 310–505 MB |
| 64 usuários, com pôster | 533 MB |

**Ressalva de infraestrutura.** Em um cgroup de 128 MB, valor declarado em `squarecloud.app`, a inicialização coube, mas o processo foi morto pelo sistema (exit 137) na **primeira** renderização do pôster; com 400 MB passou. Com menos de 512 MB alocados, o pôster (A-05) derruba o bot assim que alguém abrir o calendário. O mínimo sustentado pela medição é 512 MB, sem folga; 1 GB é o recomendado. A memória depois do login real, com o cache do discord.js, não foi medida.

### Redis

| Situação | Latência de `checkRateLimit` |
| --- | --- |
| Redis no ar | 46 ms na primeira chamada, 1 ms nas seguintes |
| `REDIS_URL` definido e Redis inacessível | 0,6 s, 6,3 s e depois 20,5 s por chamada |
| Sem `REDIS_URL` | Limite em memória, sem espera |

Com Redis configurado e fora do ar, `/time` e `/match` passam do limite de 3 s (A-04). A curva de carga rodou com o Redis no ar.

### O que falta validar em produção

1. Memória e CPU reais da instância. A medição usou uma CPU inteira; CPU compartilhada ou mais lenta reduz o limite na mesma proporção do tempo do pôster.
2. Latência do PostgreSQL de produção. Com banco remoto, cada transação segura uma das 5 conexões por mais tempo, e o esgotamento visto em 64 usuários chega antes.
3. Latência e limites de taxa do Discord. Os cenários com Discord lento e com 429 não foram executados.
4. Perfil de uso real. A proporção de 20% de imagens, com uma parte de pôster, é suposição; um evento em que muitos abrem o calendário ao mesmo tempo é pior do que o perfil medido.
5. Patamares entre 32 e 64, e duração acima de 15 minutos.

Depois de corrigir o A-05, repetir o ensaio de 15 minutos com o pôster no perfil para confirmar os 22 usuários.

### Reproduzir

```bash
# curva: rótulo, patamares, repetições, CPU
scripts/audit-beta/run-curve.sh misto "1 2 4 8 16 32 64" 3 2
LOAD_POSTER=0 scripts/audit-beta/run-curve.sh misto-sem-poster "1 2 4 8 16 32 64" 3 4

# ensaio de 15 minutos
LOAD_LABEL=soak LOAD_USERS=22 LOAD_SOAK_S=900 taskset -c 2 \
  node --max-old-space-size=768 node_modules/tsx/dist/cli.mjs scripts/audit-beta/load.ts
```

Resultados brutos por repetição, com as janelas de 30 s, em `evidencias/carga/`.
