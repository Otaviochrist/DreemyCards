# Overview premium — validação de 30/10/2026

## Diagnóstico

A superfície real é uma imagem Canvas enviada pelo bot, não uma página web. O overview anterior reunia desenho, assets e cache e repetia o dashboard nas abas. A evolução preserva o motor, persistência e publicação.

## Decisões e implementação

Paleta navy/amarelo, logo atual, placar dominante, estatísticas comparativas, eventos cronológicos e pressão por sequência. Resumo 1600×1320; estatísticas 960×1480; eventos 960×1040–1860, oito por página. Separação em apresentação pura, desenho, tema, assets, gráfico e renderer; fachada e contratos existentes preservados. Sem novos pacotes de runtime, schema ou métricas inventadas. Barlow Condensed local com licença OFL.

## Evidências

Baseline: 454 testes em 50 suítes. Entrega: 501 testes em 53 suítes, incluindo apresentação, gráfico, cache, PNG, estados ausentes, paginação, contraste e dimensões. Build, typecheck, lint e formatação conferidos. As imagens foram inspecionadas visualmente e passaram por revisões independentes visual e técnica. Foram corrigidos espaço excessivo em eventos curtos, espaçamento de nomes/assistências longos, barras finas e ausência de matchType na chave do cache.

Prévia local cobre normal, vazio, histórico ausente, nomes longos/placar 123–111, 19 eventos, 1000 amostras, prorrogação/pênaltis e oito atores/assistências longos. Há 21 imagens principais e uma última página adicional. `render-report.json` registra dimensões, tempo e tamanho por cenário.

Medição local com Node24/tsx: resumo 181–262 ms; detalhes 86–214 ms; maior PNG 372762 bytes; cache aquecido 0,27 ms. RSS ao final do lote: 238,8 MB, incluindo o processo de desenvolvimento. Não representa pico isolado do renderer nem capacidade da hospedagem. Cache preservado em 16 imagens/16 MB e renderização serial.

## Limites e pendências

Não houve teste em Discord real, leitor de tela, navegador/DOM ou carga na hospedagem. PNG não é responsivo; abas verticais e texto complementar reduzem essa limitação. Nomes extremos recebem reticências quando necessário. As regras existentes de lesão pós-jogo permanecem; mudar para saída durante a partida é tarefa separada. Sem xG, minutos reais, coordenadas ou substituições inferidas. Nenhum banco, bot em produção, comando registrado, commit ou push foi alterado por esta entrega.

Ativação: build e reinício da instância existente. Conferir no Discord as três abas, paginação, anexos e leitura em celular.
