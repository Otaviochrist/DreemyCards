# Pack bronze — refinamento de 30/10/2026

Direção corrigida pelo usuário: preservar a ideia original do pack, refinando seu acabamento. A proposta inicial de dashboard navy foi descartada antes de integração; src/ui/bronzePack.ts foi removido.

Arte aplicada: assets/bronze-pack-premium.png, referenciada apenas pelo pack bronze pago em src/config/economy.ts. A arte anterior assets/bronze-pack.png permanece e continua no diário. Preço, chances, quantidade, revelação e entrega não foram alterados.

Skills: redesign-existing-projects e impeccable para preservar identidade e revisar materiais, hierarquia e legibilidade; imagegen para edição raster pelo recurso integrado. Imagem original inspecionada antes da edição; resultado revisado visualmente.

Prompt aplicado: refinar a mesma fotografia de produto Dreemy Cards Bronze Pack, preservando embalagem transparente selada, etiqueta marfim texturizada, marca orbital, título DREEMY CARDS, subtítulo BRONZE PACK, carta bronze envelhecida 63 ST com silhueta e fundo carvão. Melhorar tipografia, iluminação de estúdio, transparência, reflexos e textura cobre. Substituir a linha irrelevante de especificações de chaveiro por CARTAS DE FUTEBOL. Não criar dashboard, caixa de luxo ou nova identidade.

A carta da embalagem é ilustrativa; as recompensas continuam vindo do catálogo. Ativação exige build e reinício do bot existente, sem registro de comandos ou alteração de banco.

## Correção de marca

As duas marcas orbitais antigas foram substituídas pela marca atual de assets/dreemy-logo.png (jogador com bola e palavra DREEMY), impressa em tinta escura para combinar com a etiqueta e a carta. Edição pelo imagegen integrado com as duas imagens de referência: substituir apenas as duas marcas, preservar embalagem, textos e materiais. Resultado conferido visualmente e salvo no mesmo asset já vinculado ao pack bronze.

## Extensão a todos os packs

Solicitação do usuário: aplicar o mesmo tratamento a todos. Prata, ouro e lendário foram refinados usando cada original, a logo atual e o bronze aprovado como referências no imagegen integrado. Prompts: preservar fotografia de embalagem transparente e identidade de cada material (prata, ouro, holográfico), substituir ambas as marcas orbitais pelo jogador/bola/DREEMY em tinta escura, melhorar legibilidade, iluminação e materiais; trocar especificações de chaveiro por CARTAS DE FUTEBOL. Resultado inspecionado visualmente. As cartas da embalagem são ilustrações, sem vínculo com os atributos das recompensas.

Arquivos finais: assets/silver-pack-premium.png, assets/gold-pack-premium.png, assets/legendary-pack-premium.png e assets/bronze-pack-premium.png. Todos os packs pagos apontam para seus novos assets; o diário usa o bronze atualizado. Os originais permanecem preservados. Nenhuma mudança econômica ou de entrega. A observação anterior de diário inalterado descreve apenas o checkpoint inicial e foi superada por esta extensão.

## Correção dos painéis de estatísticas

Os quatro assets foram editados pelo imagegen integrado e revisados visualmente. Prompt comum: alterar somente painel inferior da carta; remover números/siglas duplicados e bandeira; preencher largura e altura disponíveis com grade de três colunas e duas linhas, valor grande sobre sigla menor, divisórias finas, perspectiva e cor de tinta coerentes. Ordem: PAC/SHO/PAS na primeira linha, DRI/DEF/PHY na segunda. Valores ilustrativos: bronze 72/63/61/48/38/57; prata 82/79/82/79/42/74; ouro 90/88/88/89/89/45; lendário 95/84/85/84/93/45. Não alteram atributos das cartas entregues. Os arquivos permanecem nos mesmos caminhos já integrados; diário herda bronze. Não houve alteração de código nesta correção.

## Cor exclusiva do lendário

A pedido do usuário, a carta interna do lendário deixou o dourado: violeta ametista com bordas e estatísticas em platina. Etiqueta holográfica, logos e grade 3×2 preservados. Prompt de edição imagegen integrado: alterar somente a cor da carta interna, remover tons cobre/dourado dessa carta, usar violeta profundo com reflexos frios de platina; manter desenho, números, embalagem e textos. Resultado conferido visualmente e aplicado em assets/legendary-pack-premium.png. Embed lendário já usa violeta na configuração existente.

## Banner da loja

assets/pack-hub-premium.png substitui o banner antigo nas referências de packUi e packCommand. Criado pelo imagegen integrado a partir do banner anterior e dos quatro packs atuais: preservar fotografia horizontal de embalagens, atualizar logos e materiais, alinhar bronze/prata/ouro/lendário violeta, fundo carvão e reflexos discretos, sem preços ou textos adicionais. Resultado conferido visualmente; estatísticas 3×2 e logos atuais presentes. O banner antigo permanece preservado. Ativação por build e reinício da instância existente.

## Remoção de imagens legadas

A pedido do usuário, os cinco assets substituídos (bronze-pack.png, silver-pack.png, gold-pack.png, legendary-pack.png e pack-hub-banner.jpg) foram removidos. Não havia referências ativas no código. As observações anteriores de preservação descrevem checkpoints antigos; o estado atual contém apenas as artes premium dessas embalagens e banner. O pacote de atualização remove os mesmos arquivos com verificação de hash e backup.
