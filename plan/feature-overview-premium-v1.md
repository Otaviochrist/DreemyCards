# Continuidade — overview esportivo premium

Atualizado: 2026-10-30. Escopo aprovado: evoluir o overview atual conforme direção navy/amarelo; não criar site.

## Concluído

- Inspeção da arquitetura e das skills solicitadas; direção visual gerada e registrada.
- Renderer Canvas modular, logo preservada, nova fonte OFL local, placar e pênaltis separados.
- Estatísticas comparativas, eventos verticais com altura adaptativa, gráfico de pressão com sequência real e marcadores.
- Abas Discord preservadas, alternativas textuais e descrições de anexos.
- Casos ausentes, zero tentativas, histórico parcial, nomes longos e paginação tratados.
- Revisão visual e técnica independente, correções aplicadas; 501 testes/53 suítes.
- Documentação operacional e evidências em docs/overview-rp.md e docs/overview-premium-validacao.md.

## Próximo passo operacional

A implementação local está concluída. Para ativar: usar Node24, executar npm run build e reiniciar a instância existente. Não é necessário novo registro de comandos ou alteração de schema. Validar uma partida real no Discord, três abas e paginação em celular. Não executar deploy, push ou operações de banco sem solicitação correspondente.

## Arquivos e reprodução

src/ui/overview*.ts concentra tema, apresentação, desenho, assets e composição; src/ui/matchMomentum.ts mantém a fachada/cache. src/rp/overviewUi.ts integra as abas. scripts/preview-overview.ts gera fixtures ilustrativas sem banco: node -r tsx/cjs scripts/preview-overview.ts. Resultado em docs/previews/overview-premium; direcao-visual.png é o conceito, normal-summary.png é a implementação real.

## Cuidados

Preservar os contratos de entrega/publicação e os limites de cache (16MB/16 imagens). Não converter contagem de ações em posse por tempo nem inventar minutos. Lesões continuam pós-jogo no motor; a mudança solicitada anteriormente é pendência independente. Alterações anteriores em AGENTS.md e nos planos financeiros/competições foram preservadas.
