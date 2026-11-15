# CZAR — Registro de progresso

Atualizado a cada camada. Fonte da verdade para retomar o desenvolvimento.

## Como validar
| Comando | O que faz |
|---|---|
| `npm run typecheck` | TypeScript (`tsc --noEmit`) |
| `npm test` | Vitest |
| `npm run build` | Build Electron (main, preload, renderer) |
| `npm run smoke` | Build + abre o app e verifica janela/IPC/isolamento/DB |
| `npm run dev` | App em modo desenvolvimento |

## Roadmap
| Camada | Escopo | Status |
|---|---|---|
| L1 | Monorepo, shared, Electron seguro, IPC, UI shell | ✅ concluída |
| L2 | SQLite + Drizzle, migrações, cofre safeStorage, Configurações, testes de provedores, backup | ✅ implementada e validada em smoke/testes |
| L3 | Provedor Claude (JSON estruturado), Moldes | ✅ concluída e validada |
| L4 | Caçador (YouTube Data API), Ideias | ✅ concluída e validada |
| L5 | Pesquisa de recursos (Pexels/Pixabay/Wikimedia), Biblioteca | ✅ implementada e validada |
| L5.5 | Central de IA: provedores por API, APIs personalizadas e IAs locais | ✅ implementada e validada |
| L6 | Narração ElevenLabs | ✅ implementada e validada com testes simulados; chave real ainda não testada |
| L7 | Orquestrador persistente, Produções | 🟡 roteiro, cenas, narração, seleção de mídia e timeline implementados; integração real ainda requer validação com chaves e mídia do usuário |
| L8 | Motor de vídeo FFmpeg | ✅ timeline, editor de sequência, transições, prévia leve, render FFmpeg, QA e player integrado validados com mídia sintética |
| L9 | Thumbnails e SEO | 🟡 SEO, renderização local 1280×720, editor, pacote e central de gerenciamento integrados; geração de imagem inédita por provedor de IA ainda pendente |
| L10 | Publicação OAuth, Analytics | 🟡 implementada e validada com mocks; OAuth/upload/Analytics reais aguardam credenciais Google e consentimento |
| L11 | Distribuição (instaladores), documentação final | 🟡 macOS arm64 empacotado e testado; Windows x64 via CI configurado, aguardando execução |

## L1 — Fundação
**Arquivos:** `package.json`, `tsconfig.json`, `aliases.ts`, `electron.vite.config.ts`, `vitest.config.ts`, `scripts/smoke.mjs`; `packages/shared/src/*`; `apps/desktop/electron/{main,preload,ipc}`; renderer com shell, navegação e 11 páginas.

**Verificação:** typecheck sem erros; 26/26 testes iniciais; smoke original 8/8 checks; screenshot em `docs/screenshots/smoke.png`.

**Decisões:** aliases `@czar/*` resolvem para código-fonte; IPC usa lista branca, Zod strict, validação de saída e erros sanitizados; logs passam por redact.

## L2 — Banco, credenciais e configurações
**Arquivos adicionados/alterados:**
- `packages/database/src/index.ts`: exportações públicas do banco e schema.
- `apps/desktop/electron/main/services/database.ts`: inicialização SQLite em userData, migrações, WAL, verificação de integridade, recuperação preservando arquivo corrompido e backups.
- `apps/desktop/electron/main/services/credential-vault.ts`: cofre com Electron safeStorage; recusa gravar quando a criptografia do sistema não está disponível; renderer recebe somente metadados e últimos quatro caracteres.
- `packages/providers/src/index.ts`: adaptadores de teste de conexão para Anthropic, ElevenLabs, Pexels, Pixabay e YouTube Data API; timeout e mensagens controladas.
- `packages/shared/src/{channels,ipc}.ts`: contratos Zod para listar provedores, salvar/remover/testar credenciais e backups.
- `apps/desktop/electron/main/index.ts`: inicializa banco/cofre antes de registrar handlers IPC.
- `apps/desktop/renderer/pages/Configuracoes.tsx`: tela funcional de credenciais, testes de conexão e backup.
- `tests/unit/{credentials,providers}.test.ts`: testes de migração, cofre, proteção de segredo e respostas de provedores.

**Verificação L2 (antes da L3):** `npm run typecheck` sem erros; `npm test` com 34/34 testes; smoke com janela, IPC e banco confirmados.

**Limites conhecidos:** testes de rede dos provedores usam respostas mockadas; a conexão real depende de o usuário inserir chaves válidas. A chave do YouTube Data API permite consultas públicas; publicação exigirá OAuth 2.0 na L10. Teste de criptografia no cofre usa cipher controlado nos testes unitários; smoke confirma inicialização do app e banco, mas ainda não faz round-trip real do safeStorage do sistema.

**Avisos:** Vitest/Vite ainda mostra aviso cosmético de configuração ESM/CJS. Não afeta typecheck, testes ou build.

## L3 — Claude e Moldes
**Arquivos adicionados/alterados:**
- `packages/ai-engine/src/index.ts`: cliente Anthropic, chamada com timeout/retries do SDK, extração e validação de JSON pelo schema `EditingProfileSchema`, captura de tokens e modelo usado.
- `packages/mold-engine/src/index.ts`: CRUD de moldes, importação idempotente dos 9 presets, validação de URLs do YouTube, CRUD de referências e histórico versionado de perfil.
- `packages/shared/src/{channels,ipc}.ts`: novos canais e contratos IPC validados para todas as operações de moldes.
- `apps/desktop/electron/main/index.ts`: handlers IPC conectados ao serviço de moldes e leitura da chave Anthropic no cofre.
- `apps/desktop/renderer/pages/Moldes.tsx`: interface funcional para criar/importar moldes, editar JSON do perfil, gerenciar referências, solicitar análise Claude e consultar histórico.
- `tests/unit/molds.test.ts`: testes de presets, CRUD, referências, URLs e pré-condições de análise.
- `scripts/smoke.mjs`: valida importação de preset e listagem de moldes por IPC no Electron real.

**Verificação L3:** typecheck sem erros; 39/39 testes aprovados; build Electron aprovado; smoke com 10/10 verificações aprovadas.

**Limitações importantes:** a análise Claude atualmente recebe título, canal, URL e anotações escritas pelo usuário. Ela não assiste nem extrai automaticamente imagens, áudio ou transcrição dos vídeos de referência. O modelo padrão está como `claude-sonnet-4-5`, substituível pela variável de ambiente `CZAR_CLAUDE_MODEL`. A chamada real à API ainda depende de uma chave Anthropic válida e não foi executada nesta validação.

## Próxima etapa
L4: Caçador com YouTube Data API e módulo de Ideias, mantendo as camadas anteriores funcionando.

## L4 — Caçador e Ideias
**Arquivos adicionados/alterados:**
- `packages/research-engine/src/index.ts`: integração com YouTube Data API v3; pesquisa por palavra-chave, período, país, idioma e formato; coleta de estatísticas/duração; cálculo de índice de desempenho relativo à amostra retornada por canal; persistência de vídeos salvos e CRUD de ideias/status.
- `packages/shared/src/{channels,ipc}.ts`: contratos Zod e canais IPC para pesquisa, referências salvas e fila de ideias.
- `apps/desktop/electron/main/index.ts`: handlers IPC conectados ao serviço e chave do YouTube lida pelo cofre safeStorage.
- `apps/desktop/renderer/pages/Cacador.tsx`: filtros de pesquisa, resultados com thumbnail/estatísticas, salvar referência, criar ideia e abrir vídeo.
- `apps/desktop/renderer/pages/Ideias.tsx`: cadastro manual, listagem persistente, atualização de status e exclusão.
- `tests/unit/research.test.ts`: testes de pesquisa/statísticas simuladas, índice relativo, quota da API, persistência de referências e ciclo de vida de ideias.
- `scripts/smoke.mjs` e `apps/desktop/electron/main/index.ts`: smoke agora valida IPC do Caçador e da fila de Ideias.

**Verificação L4:** `npm run typecheck` sem erros; `npm test` com 42/42 testes aprovados; `npm run smoke` com build Electron aprovado e 12/12 verificações aprovadas.

**Limitações conhecidas:** o índice de desempenho usa a média dos vídeos retornados para cada canal dentro da pesquisa atual — não é uma média histórica completa do canal. A API real não foi chamada durante os testes automatizados; requer chave válida do YouTube Data API cadastrada em Configurações e cota disponível. A API pode retornar até 50 resultados por pesquisa nesta implementação. A criação de ideias é funcional, mas a ligação direta de uma ideia à tela de Produções será feita na camada do orquestrador.

## L5 — Biblioteca de recursos
**Arquivos adicionados/alterados:**
- `apps/desktop/electron/main/services/assets.ts`: pesquisa Pexels (fotos e vídeos), Pixabay (imagens e vídeos) e Wikimedia Commons (imagens); download com allowlist HTTPS, limite de 180 MB, validação de MIME, SHA-256, prevenção de duplicatas, importação local e exclusão protegida contra recursos já vinculados a cenas.
- `packages/shared/src/{channels,ipc}.ts`: canais IPC e contratos Zod estritos para pesquisa, download, importação local, listagem e exclusão.
- `apps/desktop/electron/main/index.ts`: handlers no processo principal; cofre safeStorage para chaves Pexels/Pixabay; seletor nativo de arquivos para importação.
- `apps/desktop/renderer/pages/Biblioteca.tsx`: pesquisa por provedor, tipo e orientação; resultados com prévia, autor, licença e origem; download; importação local; biblioteca e remoção.
- `tests/unit/assets.test.ts`: testes de mapeamento Pexels, metadados CC BY-SA do Commons, download, deduplicação e bloqueio de host externo.
- `scripts/smoke.mjs`: verificação IPC da biblioteca local.

**Verificação L5:** typecheck sem erros; 46/46 testes aprovados; build Electron e smoke com 13 verificações aprovadas.

**Limitações e observações:** buscas reais em Pexels/Pixabay exigem chaves configuradas em Configurações. Wikimedia não exige chave para pesquisa pública. A licença é registrada conforme os metadados disponíveis; em Commons, confirme a página original e cumpra os termos específicos da licença. Arquivos importados manualmente ficam marcados como origem/licença não verificada e exigem conferência antes da publicação. O app não faz downloads em massa: cada recurso é selecionado individualmente.

## Próxima etapa
L6: integração ElevenLabs para geração e armazenamento local de narração, com seleção de voz, configuração de modelo e métricas de uso.


## Identidade visual CZAR — logo no dashboard e ícone
- Adicionado o símbolo vetorial em `apps/desktop/renderer/public/czar-logo.svg` e cópia de marca em `resources/assets/czar-logo.svg`.
- Rasterização PNG 512×512 em `resources/assets/czar-logo.png` para ícone da janela e Dock do macOS.
- Sidebar atualizada com símbolo + wordmark CZAR.
- Dashboard redesenhado com hero de marca, símbolo em destaque, acessos rápidos e cartões de estado do sistema.
- Favicon e cor do tema atualizados.
- Ícone da janela Electron e Dock do macOS apontam para o PNG.
- **Nota de fidelidade:** como o arquivo original enviado não estava acessível no computador remoto pelo canal de arquivos, o SVG foi redesenhado como aproximação vetorial do símbolo mostrado na conversa; não é uma conversão pixel a pixel da imagem original. O arquivo original pode substituir esse SVG posteriormente para fidelidade exata.
- Validação: typecheck sem erros, 46/46 testes aprovados e build Electron concluído.

## L6 — Motor de narração ElevenLabs
**Arquivos adicionados/alterados:**
- `apps/desktop/electron/main/services/narration.ts`: listagem de vozes, consulta de uso da conta, geração MP3, validação de parâmetros, limite de tamanho, hash/deduplicação, armazenamento em `userData/assets/narration`, registro em `assets` e `api_usage`, leitura de áudio e exclusão com proteção contra arquivos vinculados a cenas.
- `packages/shared/src/{channels,ipc}.ts`: seis canais IPC com schemas Zod estritos para vozes, uso, geração, histórico, leitura e exclusão.
- `apps/desktop/electron/main/index.ts`: handlers do serviço conectados ao cofre safeStorage.
- `apps/desktop/renderer/pages/Narracao.tsx`: nova tela com texto, seleção de voz, três modelos, estabilidade/similaridade/estilo, Speaker Boost, indicador de uso, player e histórico.
- `apps/desktop/renderer/pages/Biblioteca.tsx`: narrações reconhecidas como áudio e reproduzíveis na própria Biblioteca.
- `apps/desktop/renderer/layouts/nav.ts` e `App.tsx`: nova rota e item de navegação Narração.
- `tests/unit/narration.test.ts`: quatro testes de listagem, uso, geração, persistência, leitura, deduplicação, exclusão, validação e erros HTTP.
- `scripts/smoke.mjs` e `apps/desktop/electron/main/index.ts`: smoke valida 12 itens de menu e o IPC do histórico de narração.

**Verificação L6:** typecheck sem erros; 50/50 testes unitários; build Electron concluído; smoke com 17/17 verificações aprovadas, incluindo abertura da tela Narração no renderer.

**Limites conhecidos:** testes de API usam respostas simuladas; não foi feita geração real nem validação de chave ElevenLabs nesta sessão. A duração do MP3 ainda não é extraída automaticamente e aparece como não calculada. Cada geração aceita até 5.000 caracteres por chamada; divisão automática de roteiros longos será tratada no orquestrador. O consumo é registrado por quantidade de caracteres, sem estimar custo monetário.

## Próxima etapa
L7: Orquestrador persistente e Produções. Integrar ideia, canal, molde, roteiro, narração e recursos da Biblioteca em um job rastreável, com etapas persistidas, pausa/retomada, logs e aprovação antes de avançar para renderização. A integração deve usar o provedor de IA selecionado na Central de IA.
- Correção adicional durante a validação visual: caminhos de logo no renderer passaram de absolutos para relativos, evitando imagem quebrada em `file://` no build Electron; CSP permite HTTPS apenas para prévias de áudio de voz, mantendo scripts e conexões restritos.

## L7 — Núcleo do orquestrador persistente
**Arquivos adicionados/alterados:**
- `apps/desktop/electron/main/services/production.ts`: serviço de produções com criação transacional, canais, associação com molde/ideia, 11 etapas persistidas, histórico, geração de roteiro com OpenAI GPT-4.1 ou Claude Sonnet 4.5, validação Zod, registro de tokens/custos ainda não estimados, retomada após reinício, pausa após a etapa em curso, cancelamento com AbortController, reexecução após falha e aprovação humana.
- `packages/shared/src/{channels,ipc}.ts`: contratos IPC estritos para canais, moldes, ideias, fila de produções, detalhe, criação, execução, pausa, retomada, cancelamento, retry e aprovação.
- `apps/desktop/electron/main/index.ts`: handlers IPC, leitura de credenciais via safeStorage e recuperação de execuções interrompidas na inicialização.
- `apps/desktop/renderer/pages/Producoes.tsx`: formulário de nova produção, cadastro de canal, seleção de molde/ideia/provedor, fila com progresso, painel de etapas, revisão integral do roteiro, ações e histórico com atualização automática.
- `tests/unit/production.test.ts`: testes de criação/persistência, geração estruturada simulada, contabilização de tokens, aprovação, falha HTTP e cancelamento real do request via AbortSignal.
- `scripts/smoke.mjs` e `apps/desktop/electron/main/index.ts`: smoke valida os IPCs de canais/moldes/produções e abertura real da tela Produções no Electron.

**Verificação L7:** typecheck sem erros; 54/54 testes unitários; build Electron aprovado; smoke 21/21 verificações aprovadas. Screenshot da tela Produções atualizado em `docs/screenshots/smoke.png`.

**Escopo entregue nesta subetapa:** o CZAR já cria uma produção persistente e gera seu roteiro com a API oficial selecionada. O roteiro passa por validação estruturada e fica em estado `READY_FOR_REVIEW`; só após aprovação do usuário a produção avança para `APPROVED`. O histórico registra modelo, tokens, tentativas e mensagens. Pausa termina a etapa ativa e segura o job antes da próxima; cancelamento aborta a chamada HTTP em andamento. Execuções que estavam em `SCRIPTING` são recuperadas como pausadas na próxima inicialização.

**Limites explícitos:** a etapa `research` ainda registra a configuração inicial do provedor; não executa pesquisa externa automática. A geração de roteiro é a única etapa de produção executável nesta subetapa. Divisão em cenas, plano visual, TTS integrado ao job, busca/download de assets, timeline, renderização, thumbnail e SEO continuam pendentes. A API foi simulada nos testes; nenhuma chamada real foi feita e o usuário precisa configurar e testar sua chave OpenAI ou Anthropic na Central de IA.

**Próxima subetapa L7.1:** gerar ScenePlan e VisualPlan validados a partir do roteiro e do molde; depois conectar a narração ElevenLabs com divisão em blocos de até 5.000 caracteres e associar os arquivos à produção. Só então avançar para a seleção de recursos da Biblioteca e o motor Remotion/FFmpeg (L8).

## L7.1 — Planejamento audiovisual automático
**Arquivos alterados:**
- `apps/desktop/electron/main/services/production.ts`: após a aprovação humana do roteiro, o orquestrador agora gera automaticamente um `ScenePlan` e um `VisualPlan` usando o mesmo provedor selecionado (OpenAI ou Anthropic). Cada etapa tem prompt especializado, timeout, AbortController, validação Zod, checagem de índices sequenciais e correspondência exata entre cenas e direção visual. Os resultados ficam persistidos nos outputs das etapas, sem exigir novas colunas ou migração do banco. O serviço contabiliza tokens por chamada, retoma a etapa correta após pausa/falha e expõe os planos no snapshot da produção.
- `packages/shared/src/states.ts`: novo estado `READY_FOR_AUDIO`, que representa cenas e plano visual prontos para narração.
- `apps/desktop/renderer/pages/Producoes.tsx`: painel de cenas e direção visual com narração segmentada, duração estimada, texto em tela, intenção visual, tipo de mídia, buscas em português/inglês, movimento e transição.
- `tests/unit/production.test.ts`: o teste principal simula as três respostas de IA (roteiro, cenas e plano visual), valida a aprovação humana, persistência dos planos e contabilização de três chamadas.
- `tests/unit/shared.test.ts`: atualizado para os 15 estados de produção.

**Fluxo agora:** criar produção → gerar roteiro → revisar/aprovar → gerar cenas → gerar direção visual → aguardar narração. A aprovação do roteiro é o gatilho explícito para as duas etapas audiovisuais seguintes. O resultado é persistente e aparece na própria tela Produções.

**Verificação L7.1:** `npm run typecheck` aprovado; 54/54 testes unitários; build Electron aprovado; smoke 21/21 verificações aprovadas. Screenshot da tela Produções atualizado em `docs/screenshots/smoke.png`.

**Limites desta entrega:** as cenas e buscas visuais são planos textuais; ainda não baixam mídia nem montam o vídeo. A geração real depende da chave OpenAI/Anthropic configurada e não foi chamada nesta sessão. A duração de cada cena é estimada pela IA e precisará ser reconciliada com a duração real do áudio na etapa seguinte.

**Próxima subetapa L7.2:** integração de ponta a ponta com ElevenLabs: escolher voz por canal, gerar cada trecho de narração dentro do limite de 5.000 caracteres, salvar MP3s por cena, vincular os arquivos a `scene_assets`, medir duração real e consolidar um único áudio de referência. Depois L8 poderá baixar mídia usando as consultas do plano visual e montar timeline/renderização.

## L7.2 — Narração integrada às produções
**Arquivos alterados:**
- `apps/desktop/electron/main/services/production.ts`: a produção agora exige uma voz ElevenLabs escolhida pelo usuário, salva o voiceId no registro persistente da etapa de configuração e, depois do plano visual, inicia a geração de áudio cena a cena. Cada MP3 é associado à cena correta em `scene_assets` com papel `narration`; o progresso é atualizado, cenas já concluídas são ignoradas na retomada/retry, falhas preservam os áudios prontos e o job termina em `READY_FOR_ASSETS`. A pausa pode ocorrer durante a narração; cancelamento aborta a requisição HTTP; recuperação de inicialização cobre jobs interrompidos durante geração de roteiro ou áudio.
- `apps/desktop/electron/main/services/narration.ts`: a geração ElevenLabs aceita sinal de cancelamento interno, mantém timeout de 60s, vincula o uso de caracteres ao ID da produção e continua salvando arquivos MP3 na Biblioteca com hash/licença/metadados.
- `apps/desktop/electron/main/index.ts`: o orquestrador recebe a implementação real do serviço ElevenLabs pelo processo principal; nenhuma chave é exposta ao renderer.
- `packages/shared/src/schemas.ts` e `packages/shared/src/ipc.ts`: criação de produção exige voiceId validado por allowlist de caracteres e tamanho.
- `apps/desktop/renderer/pages/Producoes.tsx`: seletor de voz da conta ElevenLabs, bloqueio da criação sem voz configurada, estado de narração em andamento e indicador de áudio salvo em cada cena.
- `tests/unit/production.test.ts`: geração audiovisual simulada agora confirma associação dos arquivos de áudio a cada cena e estado final `READY_FOR_ASSETS`.

**Fluxo agora:** criar produção (canal + molde + voz + provedor) → gerar roteiro → aprovação humana → plano de cenas → direção visual → narração ElevenLabs por cena → áudios vinculados à Biblioteca → estado aguardando seleção de mídia.

**Verificação L7.2:** `npm run typecheck` aprovado; 54/54 testes unitários; build Electron aprovado; smoke 21/21 verificações aprovadas após a implementação final; `git diff --check` sem problemas.

**Limites:** não foi feita chamada real a OpenAI/Anthropic/ElevenLabs nesta sessão. Os testes usam respostas e arquivos simulados. A duração real do MP3 ainda não é medida, e os áudios estão separados por cena (não concatenados). O app exige uma voz selecionada e chave ElevenLabs válida para uso real.

**Próxima etapa L8.1:** usar consultas do plano visual para buscar mídia em provedores configurados, aplicar filtros de orientação/duração, baixar e deduplicar assets com metadados de licença, avaliar candidatos por cena e apresentar uma seleção revisável antes da montagem. Depois criar timeline sincronizada com os MP3s e executar renderização Remotion/FFmpeg.

## L8.1 — Busca e aquisição automática de mídia por cena
**Arquivos alterados:**
- `apps/desktop/electron/main/services/production.ts`: o orquestrador recebe os serviços existentes de busca/download da Biblioteca. Após terminar a narração, inicia automaticamente a etapa persistente `assets`: lê as consultas do plano visual, tenta até três consultas em inglês/português, busca primeiro o tipo de mídia pedido e faz fallback para o outro tipo. Ordena candidatos por tipo, orientação do molde, resolução e duração aproximada; tenta baixar até cinco candidatos por cena, registra falhas individuais e vincula o primeiro download válido a `scene_assets` como `visual`. Salva consulta e metadados, progresso, estado `GENERATING_ASSETS`, pausa/retomada, retry a partir da etapa interrompida e recuperação após fechamento. Recursos já vinculados não são baixados novamente.
- `apps/desktop/electron/main/index.ts`: injeta os métodos reais de busca e download da Biblioteca no orquestrador.
- `apps/desktop/renderer/pages/Producoes.tsx`: mostra status de busca de mídia e, por cena, prévia, tipo, provedor, autor, dimensões, licença, indicação de crédito obrigatório e link para a origem/licença.
- `tests/unit/production.test.ts`: cenário integrado simulado agora confirma duas narrações + duas mídias visuais, vínculo por cena, preservação da licença e conclusão da etapa de assets.

**Fluxo agora:** roteiro → aprovação humana → cenas → direção visual → narração por cena → busca e download automático de mídia → recursos vinculados às cenas e disponíveis na Biblioteca para revisão.

**Critérios de seleção:** formato do molde (vertical/horizontal), correspondência ao tipo pedido, dimensões e duração aproximada. Se o tipo pedido não tiver resultados, o sistema tenta o tipo alternativo. Para falhas de download, tenta até cinco resultados. A etapa não altera nem remove os direitos autorais: mantém os metadados e sinaliza créditos obrigatórios.

**Verificação L8.1:** `npm run typecheck` aprovado; 54/54 testes unitários; build Electron aprovado; smoke 21/21 verificações aprovadas; `git diff --check` sem problemas.

**Limites:** nenhuma consulta ou download real de Pexels/Pixabay/Wikimedia foi executado nesta sessão; testes usam provedores simulados. Pexels e Pixabay exigem suas respectivas chaves configuradas. A escolha atual é heurística (não usa modelo de visão para avaliar estética/precisão semântica) e seleciona um recurso por cena; a revisão e substituição manual serão aprofundadas na etapa seguinte. A duração real da narração ainda não é reconciliada com a timeline.

**Registro histórico:** este trecho documenta o planejamento inicial da L8.2 e foi mantido como histórico. O roadmap vigente está no resumo de etapas no início deste arquivo.

## L8.2 — Revisão e substituição manual de mídia por cena
**Arquivos alterados:**
- `apps/desktop/electron/main/services/production.ts`: novo método `assignVisualAsset` valida a existência da produção, cena e asset; aceita apenas imagens/vídeos presentes na Biblioteca; substitui atomicamente o vínculo visual anterior da cena, registra `manual=true` e grava log de auditoria.
- `packages/shared/src/channels.ts` e `packages/shared/src/ipc.ts`: novo canal IPC `production:asset-assign`, com validação Zod estrita para IDs, índice de cena e consulta.
- `apps/desktop/electron/main/index.ts`: registra o handler seguro que encaminha a atribuição para o serviço de produção.
- `apps/desktop/renderer/pages/Producoes.tsx`: cada cena tem ação para trocar/pesquisar mídia; busca alternativas em Pexels, Pixabay e Wikimedia com orientação compatível com o molde; exibe prévias, provedor, autor e licença; permite baixar/adicionar à Biblioteca e aplicar à cena sem sair da tela; permite copiar crédito e abrir a origem/licença do recurso selecionado.
- `tests/unit/production.test.ts`: valida que uma seleção manual substitui o vínculo automático da cena e preserva o sinalizador `manual`.

**Verificação L8.2:** `npm run typecheck` aprovado; 54/54 testes unitários; `npm run build` aprovado; smoke 21 verificações aprovadas; `git diff --check` sem problemas.

**Limites:** a revisão usa os resultados reais dos provedores quando as credenciais estão configuradas; nesta sessão não foi feita pesquisa real nem download real. Vídeos aparecem com indicação do tipo e provedor, mas a prévia ainda não reproduz o vídeo dentro do cartão. A atribuição manual não executa ainda o pipeline de montagem/renderização.

**Registro histórico:** esta previsão foi superada pelas entregas posteriores da L8. O roadmap vigente está no resumo de etapas no início deste arquivo.

## L8.3 — Núcleo de timeline baseado em mídia real
**Arquivos alterados:**
- `apps/desktop/electron/main/services/production.ts`: novo método `buildTimeline` reúne narrações e visuais vinculados por cena, mede duração dos MP3s e vídeos com o binário FFprobe instalado pelo pacote `ffprobe-static`, calcula início/duração acumulados, cria segmentos visuais com motion do plano visual e intensidade do molde, escolhe transições permitidas pelo perfil, inclui configuração de legendas, color grade, música/ducking e persiste o resultado em `productions.timeline`. A timeline só é criada se cada cena tiver narração e visual válidos; arquivo ausente ou ilegível retorna erro explícito sem salvar timeline parcial.
- `packages/shared/src/schemas.ts`: timeline visual agora guarda duração original da fonte e sinalizador de loop para vídeos menores que o segmento de narração.
- `packages/shared/src/channels.ts`, `packages/shared/src/ipc.ts`, `apps/desktop/electron/main/index.ts`: novo IPC validado `production:timeline-build`.
- `apps/desktop/renderer/pages/Producoes.tsx`: botão para construir/recalcular timeline, status EDITING e resumo visual da duração total, resolução, FPS, início/duração por cena, palavras de legenda e indicação de loop.
- `tests/unit/production.test.ts`: teste integrado cria MP3 e imagem de fixture com FFmpeg, mede os arquivos com FFprobe, verifica duração acumulada, posicionamento das cenas, resolução/FPS, legendas e invalidação da timeline quando uma mídia é substituída.

**Regras atuais:** a duração da cena vem do arquivo real de narração; imagem cobre toda a cena; vídeo curto recebe sinalizador de loop para o futuro renderer; transição é limitada à lista permitida pelo molde e a no máximo metade da cena. As palavras das legendas recebem tempos estimados proporcionalmente ao tamanho de cada palavra — não são alinhamento fonético real.

**Verificação L8.3:** `npm run typecheck` aprovado; 54/54 testes unitários; build Electron aprovado; smoke 21 verificações aprovadas; `git diff --check` sem problemas.

**Limites:** a timeline está persistida e resumida na interface, mas ainda não existe preview audiovisual, editor drag-and-drop, sincronização fonética, música/SFX reais, composição Remotion nem renderização final. O teste usa arquivos de mídia sintéticos locais; não foi executado um vídeo real de produção.

**Próxima etapa L8.4:** adicionar alinhamento de legendas com áudio real e prévia de timeline; depois implementar composição Remotion para imagens/vídeos, loop/crop/motion, transições e mixagem da narração. Antes de renderizar, adicionar validação de assets e licenças.

## L8.4 — Composição Remotion e integração inicial de renderização (parcial)
**Arquivos adicionados/alterados:**
- `apps/desktop/remotion/Composition.tsx`: composição audiovisual com imagens e vídeos, movimento/zoom, correção visual, transições básicas, legendas por palavra, narração e slots de SFX/trilha.
- `apps/desktop/remotion/index.tsx`: registro da composição `CZAR-VIDEO`, metadados dinâmicos de resolução, FPS e duração.
- `apps/desktop/electron/main/services/video-render.ts`: serviço de renderização com staging temporário dos arquivos da Biblioteca, validação de caminhos para impedir acesso fora de `userData/assets`, bundle Remotion isolado por job, render H.264/AAC, persistência de `videoPath`, logs e estados de falha/sucesso.
- `apps/desktop/electron/main/index.ts`: serviços IPC para renderizar e abrir o arquivo final no reprodutor padrão.
- `packages/shared/src/channels.ts` e `packages/shared/src/ipc.ts`: contratos IPC validados para renderização e abertura de vídeo.
- `apps/desktop/renderer/pages/Producoes.tsx`: estados de renderização, revisão de vídeo e ação para abrir o arquivo. O comando de renderização permanece temporariamente desabilitado na interface até o teste end-to-end passar.
- `package.json` e lockfile: atualização coordenada de Remotion, Bundler e Renderer para 4.0.543.
- `scripts/remotion-render-smoke.ts`: harness de teste isolado com mídia sintética e banco temporário para reproduzir o render.

**Verificação L8.4:** `npm run typecheck` aprovado; 54/54 testes unitários; `npm run build` aprovado; smoke Electron 21/21 verificações aprovadas; bundle Remotion compila; `git diff --check` sem problemas.

**Bloqueio encontrado:** o teste end-to-end de MP4 ainda falha antes de selecionar a composição, com timeout Remotion `Waiting for root component to load`, inclusive com composição mínima e atualização para 4.0.543. Portanto, não foi confirmado um MP4 final nesta sessão. Para evitar expor uma ação que falha, o botão de renderização está desabilitado até corrigir o registro/carregamento da composição. O serviço e o IPC estão preparados, mas a renderização não deve ser considerada pronta.

**Próxima etapa L8.5:** resolver a inicialização do root Remotion e confirmar um MP4 sintético de ponta a ponta. Se o problema persistir, substituir o executor por pipeline FFmpeg segmentado, mantendo a timeline, os contratos IPC e a interface já construídos. Só liberar renderização ao usuário após validar áudio, imagem, vídeo, legendas, saída MP4 e persistência do caminho.

**Limites:** a temporização das palavras de legenda continua estimada; não há alinhamento fonético real. Transições e mixagem ainda precisam de validação audiovisual em arquivo final. Nenhum vídeo de produção real foi renderizado nesta etapa.

## L8.5 — Executor FFmpeg funcional
**Decisão técnica:** Remotion foi retirado do caminho crítico de exportação. O teste isolado mostrou timeout persistente ao inicializar o root do Remotion, inclusive com composição mínima. Para não bloquear a produção, o executor principal agora usa o FFmpeg já empacotado no CZAR.

**Implementado:**
- `apps/desktop/electron/main/services/video-render.ts` refeito com FFmpeg, sem navegador/headless browser.
- Validação de mídia por caminho real dentro da Biblioteca do CZAR; cópia temporária dos arquivos para o job.
- Renderização por cena em H.264, resolução/FPS da timeline, imagens e vídeos, correção básica de cor e legendas ASS queimadas no vídeo.
- Áudio de narração por cena, efeitos sonoros com mixagem e trilha musical opcional.
- Concatenação dos segmentos, MP4/AAC final, persistência do caminho e estados/logs no banco.
- Botão **Renderizar vídeo MP4** reativado em Produções.
- Harness renomeado para `scripts/ffmpeg-render-smoke.ts`, com mídia sintética e banco temporário.

**Verificação:** teste end-to-end sintético produziu MP4 de 30.605 bytes, 640×360, 30 FPS e 1,4 s; TypeScript aprovado; 54/54 testes unitários; build Electron aprovado; smoke Electron 21/21 verificações; `git diff --check` aprovado.

**Limitações conhecidas:** a composição usa atualmente o primeiro visual de cada cena; movimentos panorâmicos ainda não foram implementados no executor FFmpeg; a temporização das palavras é estimada, não alinhamento fonético; ducking automático da trilha ainda não está implementado. O teste foi sintético, ainda falta validar uma produção real completa com mídia e narração da Biblioteca.

**Próxima etapa L8.6:** renderizar uma produção real curta dentro do CZAR, verificar imagem, sincronização, legendas, mixagem, duração e reprodução do MP4. Corrigir os problemas encontrados antes de ampliar o executor para múltiplos visuais e movimentos avançados.

## Correção — miniaturas do Caçador
**Causa:** a Content Security Policy do renderer não permitia imagens de `https://i.ytimg.com`. A pesquisa recebia URLs válidas, mas o Chromium/Electron bloqueava a requisição de imagem.
**Correção:** CSP agora permite somente o host de thumbnails do YouTube; o serviço prioriza resoluções maxres/standard/high/medium/default e usa `hqdefault.jpg` como fallback pelo ID do vídeo. A interface tenta novamente com o fallback se a miniatura primária falhar.
**Verificação:** teste cobre URL retornada pela API e fallback quando ausente; `npm run typecheck`, 54/54 testes, build Electron, smoke 21 verificações e `git diff --check` aprovados.

## L8.6 — Validação ampliada do renderizador FFmpeg
**Correções encontradas durante o teste:**
- O grafo de áudio dos SFX não incluía os filtros que geravam os rótulos `sfxN`; agora esses filtros entram no `filter_complex` antes do `amix`.
- A etapa final da trilha musical usava uma entrada em loop infinito que não encerrava de forma confiável. O executor agora limita explicitamente o áudio final à duração da timeline e mistura a trilha sem criar uma entrada infinita.
- O harness `scripts/ffmpeg-render-smoke.ts` agora usa duas cenas com imagem e vídeo, narração separada, legenda ASS, SFX e trilha musical. Valida o MP4 final com FFprobe (duração, codecs, resolução e FPS).

**Resultado sintético:** MP4 de 198.809 bytes; 2,822 s; 640×360; 30 FPS; H.264 + AAC; duas cenas; imagem, vídeo, legendas, SFX e música presentes no cenário de teste.

**Limite importante:** o banco de dados real do CZAR não possui produções, assets nem vínculos de cena cadastrados. Portanto, não foi possível fazer uma renderização de produção real nesta sessão. O teste acima usa arquivos sintéticos temporários e não deve ser confundido com validação de mídia real do usuário.

**Pendências do renderer:** ainda usa somente o primeiro visual de cada cena; não implementa pan, ducking automático ou loop contínuo da trilha curta. A etapa seguinte deve criar/selecionar uma produção com mídia real da Biblioteca e validar reprodução audiovisual antes de declarar o pipeline pronto.

### Ajuste adicional de áudio — temporização dos efeitos sonoros
- Os efeitos sonoros agora respeitam `atSec` da timeline usando atraso em milissegundos no filtro FFmpeg, em vez de começar sempre no início da cena.
- Revalidação após a mudança: typecheck aprovado, 54/54 testes, render smoke com SFX/trilha/legendas/imagem/vídeo aprovado e `git diff --check` aprovado.
- O banco de dados local foi inspecionado em modo somente leitura: 0 assets, 0 produções e 0 vínculos de cena; não há pasta de mídia da Biblioteca no diretório de dados atual. A validação audiovisual com material real continua bloqueada até haver mídia importada e uma produção criada.

## L8.7 — Recuperação do renderer e movimentos de câmera
**Recuperação:** o arquivo `video-render.ts` havia sido salvo com sequências de quebra de linha literais. A estrutura foi reconstruída sem substituir a lógica do pipeline; as sequências de newline usadas pelo arquivo de concatenação e pelas legendas ASS foram normalizadas. O serviço voltou a compilar e a gerar MP4.

**Implementado:**
- Movimento de zoom in e zoom out agora usa a intensidade definida na timeline e a duração real da cena.
- Movimentos panorâmicos `pan_left`, `pan_right`, `pan_up` e `pan_down` passaram a usar overscan e deslocamento progressivo, em vez de cair no recorte estático.
- O harness FFmpeg inclui um caso sintético de vídeo com `pan_left`, além do caso de imagem com zoom in.

**Verificação:** `npm run typecheck` aprovado; `npm test` com 54/54; FFmpeg smoke aprovado com MP4 H.264/AAC, 640×360, 30 FPS e 2,822 s; `npm run smoke` com build Electron e 21/21 verificações; `git diff --check` sem saída/erros.

**Limites:** movimentos panorâmicos foram exercitados no cenário sintético com `pan_left`; os demais sentidos compartilham o mesmo filtro, mas ainda precisam de casos dedicados. Não há assets nem produções reais cadastrados no banco local, então a renderização com material real ainda não foi validada. Múltiplos visuais por cena, transições reais entre cenas, ducking automático e sincronização fonética continuam pendentes.


## L8.8 — Controle técnico automático do MP4
**Implementado:**
- O renderizador agora executa FFprobe no arquivo final antes de marcar a produção como pronta para revisão.
- Valida existência de streams de vídeo e áudio, codecs H.264/AAC, resolução, FPS e duração em relação à timeline.
- Gera e persiste `qaReport` com aprovação, nota e problemas encontrados; a etapa `quality` também recebe status e resultado persistidos.
- A tela Produções mostra o resultado do controle técnico e os avisos/erros de validação.
- Em caso de reprovação, a produção fica FAILED e o caminho de vídeo é limpo para não apresentar um MP4 removido como válido.

**Verificação:** `npm run typecheck` aprovado; `npm test` com 54/54 testes; `npm run build` aprovado; harness FFmpeg end-to-end aprovado com MP4 H.264/AAC de 640×360, 30 FPS, 2,822 s, duas cenas, legendas, SFX e trilha; relatório QA persistido com nota 100/100 e etapa `quality` concluída.

**Limites:** esta validação comprova integridade técnica básica do contêiner e dos streams, não avalia qualidade visual, inteligibilidade da narração, sincronização fonética ou licenças. O banco de dados real do usuário ainda está sem produções e assets; a primeira produção com mídia real continua necessária.

**Próxima etapa L8.9:** completar suporte a múltiplos visuais por cena e transições reais entre cenas; em seguida, montar um fluxo de revisão audiovisual com uma produção real curta antes de começar thumbnails e SEO.


## L8.9 — Sequenciamento de múltiplos visuais por cena (parcial)
**Implementado:**
- O executor FFmpeg deixou de usar apenas `scene.visuals[0]`: agora prepara uma entrada por visual, aplica o movimento individual, normaliza FPS/resolução e concatena os trechos visuais na ordem definida pela timeline.
- A duração total dos visuais é conferida contra a duração da narração antes de iniciar o render. Divergências acima da tolerância interrompem a produção com erro explícito, em vez de gerar vídeo com cobertura incompleta.
- Legendas continuam aplicadas sobre a composição visual completa da cena; narração, SFX e trilha mantêm o fluxo de áudio existente.
- O harness end-to-end agora usa três visuais na primeira cena e três na segunda, misturando imagens e vídeos, e exercita zoom in/out e pan left/right/up/down.
- Transições de entrada `fade` e `dip_to_black` recebem fade-in no início do trecho/cena. Tipos ainda não suportados (`slide_left`, `slide_right`, `zoom`, `wipe`) geram aviso no log e usam corte, sem fingir que o efeito foi aplicado.

**Verificação:** typecheck aprovado; 54/54 testes unitários; build Electron aprovado; render smoke com 6 visuais em duas cenas, H.264/AAC, 640×360, 30 FPS, duração 2,755 s e QA 100/100; smoke Electron 21/21; `git diff --check` aprovado.

**Limites:** o fluxo de seleção na interface e o construtor automático da timeline ainda vinculam um visual por cena. O executor já aceita múltiplos visuais se a timeline os contiver, mas a experiência de adicionar, ordenar e ajustar vários visuais por cena ainda precisa ser construída. As transições slide/zoom/wipe também não foram implementadas no FFmpeg.

**Próxima etapa L8.10:** ampliar o modelo e a interface de revisão para adicionar, remover, ordenar e ajustar a duração de vários visuais por cena; atualizar o construtor de timeline para respeitar esses vínculos; depois implementar as transições restantes e uma prévia audiovisual revisável.


## L8.10 — Interface de múltiplos visuais por cena (primeira entrega)
**Implementado:**
- A seleção manual de mídia agora oferece duas ações distintas: `Substituir` (comportamento anterior) e `+ Adicionar` (anexa o recurso ao fim da sequência visual da cena).
- A interface lista todos os visuais vinculados à cena, com miniatura, tipo, provedor, autoria, licença e links/créditos quando disponíveis.
- O IPC valida o modo de atribuição (`replace` ou `append`). A camada de serviço impede duplicação do mesmo asset e limita a 12 entradas visuais por cena.
- O construtor da timeline agora lê todos os visuais de cada cena na ordem de inclusão, mede a duração real de cada vídeo e distribui o tempo de exibição igualmente ao longo da duração real da narração. O total de cada sequência cobre exatamente a cena.
- Toda alteração de mídia invalida a timeline anterior, exigindo recálculo antes de renderizar.

**Verificação:** `npm run typecheck` aprovado; `npm test` com 54/54 testes; `npm run build` aprovado; FFmpeg render smoke aprovado com seis visuais em duas cenas e QA 100/100; Electron smoke com 21/21 verificações; `git diff --check` aprovado.

**Limites:** a primeira entrega não inclui arrastar para reordenar, remover um visual individual nem editar manualmente a duração de cada trecho. A duração é distribuída igualmente. As transições `slide_left`, `slide_right`, `zoom` e `wipe` continuam pendentes; a próxima etapa deve cobrir controles de edição da sequência e transições reais.


## L8.11 — Edição da sequência visual
**Implementado:**
- Cada visual selecionado na cena agora possui controles para subir, descer e remover da sequência.
- A camada de serviço valida a cena e o vínculo do asset, impede remover o último visual e troca a ordem de forma transacional.
- Os novos canais IPC `production:asset-remove` e `production:asset-move` possuem validação Zod e estão na lista de permissões.
- Reordenação e remoção invalidam a timeline anterior e retornam a produção ao estado de revisão de mídia. A interface atualiza a lista após a operação.

**Verificação:** typecheck aprovado; 54/54 testes; build Electron aprovado; smoke do aplicativo com 21/21 verificações; FFmpeg render smoke com QA 100/100; `git diff --check` aprovado.

**Limites:** a duração ainda é distribuída igualmente entre os visuais de cada cena. Não há ajuste manual de duração por trecho nem preview de montagem dentro da interface. Próxima etapa: duração individual com validação para cobrir a narração sem lacunas/sobreposição, seguida da implementação e teste de transições reais.



## L8.12 — Duração individual dos visuais
**Implementado:**
- A timeline agora permite aumentar/diminuir a duração de cada visual em passos de 0,5 segundo.
- A duração escolhida é limitada para que cada visual mantenha pelo menos 0,5 segundo e a soma continue cobrindo exatamente a duração da narração da cena.
- Ao alterar um trecho, o tempo restante é redistribuído proporcionalmente entre os outros visuais; os tempos de início são recalculados sem lacunas ou sobreposição.
- O novo IPC `production:visual-duration` possui validação Zod e está incluído na whitelist.
- A alteração é persistida diretamente no JSON da timeline, invalida o MP4/QA anterior e exige nova renderização. Não exige migration do banco.
- A tela Produções exibe controles individuais por visual na seção Timeline calculada.

**Verificação:** `npm test` aprovado com 54/54 testes; `npm run typecheck` aprovado; `npm run build` aprovado; smoke Electron 21/21; FFmpeg render smoke aprovado com MP4 H.264/AAC, 640×360, 30 FPS e QA 100/100; `git diff --check` aprovado. O teste de produção agora verifica redistribuição de duração, soma exata e continuidade entre os visuais.

**Limites:** a duração editada permanece salva na timeline atual; recalcular a timeline a partir dos assets volta a gerar a distribuição automática. Transições `slide_left`, `slide_right`, `zoom` e `wipe` ainda não são efeitos reais no executor. A etapa seguinte será implementar transições reais com FFmpeg e ampliar o smoke para verificar os efeitos e a duração final.



## L8.13 — Transições reais entre cenas
**Implementado:**
- O executor deixou de aplicar fade-in artificial nos primeiros visuais e agora processa a transição na passagem entre segmentos de cena usando o filtro FFmpeg `xfade`.
- Mapeamento efetivo: `fade` → fade, `dip_to_black` → fadeblack, `slide_left` → slideleft, `slide_right` → slideright, `zoom` → zoomin e `wipe` → wipeleft. `cut` concatena sem efeito.
- Duração da transição é limitada a 45% da duração da cena anterior e da seguinte, evitando offsets inválidos em cenas curtas.
- Vídeo é normalizado em timebase, FPS e formato antes da composição; a cadeia de transições preserva a duração total da timeline com preenchimento do último frame. O áudio das cenas é concatenado separadamente, preenchido/limitado à duração total, mantendo a narração sem crossfade involuntário.
- A trilha musical é aplicada depois da composição. Logs registram o tipo e a duração efetivamente aplicados.
- O render smoke foi atualizado para validar uma transição `slide_left` real, além da saída MP4, codecs, resolução, FPS, duração e QA.

**Verificação:** `npm test` aprovado (54/54); `npm run typecheck`; `npm run build`; smoke Electron (21/21); `npx tsx scripts/ffmpeg-render-smoke.ts` aprovado com transição slide_left, H.264/AAC, 640×360, 30 FPS, duração 2,8s e QA 100/100; `git diff --check` aprovado.

**Limites:** o smoke automatizado exercita diretamente slide_left; os demais tipos usam os filtros xfade disponíveis no FFmpeg e foram verificados contra a lista de filtros instalada, mas ainda merecem casos de render dedicados. A transição `wipe` usa wipeleft como direção padrão porque o modelo atual não guarda direção de wipe. A interface de pré-visualização audiovisual ainda não existe.



## L8.14 — Prévia audiovisual e revisão da montagem
**Implementado:**
- Nova área "Prévia e revisão da montagem" aparece após a timeline ser construída.
- Cada cena mostra uma grade de até quatro miniaturas das mídias selecionadas, tipo de mídia, quantidade de visuais, duração e estado da narração.
- Botão "Ouvir narração" carrega o áudio MP3 da cena pelo IPC já protegido do serviço de narração e oferece player HTML5 integrado.
- O áudio é carregado sob demanda, apenas para a cena escolhida; não transfere todos os arquivos de uma vez.
- A prévia é atualizada pelos dados persistidos da produção; a revisão da sequência, duração e créditos permanece na seção de cenas.
- O vídeo completo renderizado continua podendo ser aberto no reprodutor padrão do sistema.

**Verificação:** `npm run typecheck` aprovado; `npm test` aprovado (54/54); `npm run build` aprovado; smoke Electron (21/21); render smoke FFmpeg aprovado (H.264/AAC, 640×360, 30 FPS, 2,8s, QA 100/100); `git diff --check` aprovado.

**Limite explícito:** esta etapa oferece storyboard visual e audição por cena antes do render. Não é uma reprodução sincronizada da montagem com movimento, transições e legendas; a prévia integral em baixa resolução ainda é uma etapa futura. O vídeo final renderizado pode ser aberto no reprodutor externo.



## L8.15 — Renderização de prévia em baixa resolução
**Implementado:**
- Novo comando "Gerar prévia leve" na aba Produções, separado da exportação final.
- A prévia percorre o mesmo pipeline FFmpeg da montagem definitiva: mídias, movimentos, legendas, efeitos sonoros, música, transições e áudio.
- Resolução limitada a 640×360 (ou equivalente proporcional em retrato) e FPS limitado a 24 para reduzir tempo e tamanho.
- A prévia é salva separadamente em `preview_path`, com migration SQLite `0001_real_anthem.sql`; não altera `videoPath`, estado da produção, progresso nem QA do MP4 final.
- Novo IPC validado: `production:preview-render` e `production:open-preview`. A reprodução abre no player padrão do sistema, sem expor caminhos arbitrários ao renderer.
- A exportação final remove a referência à prévia antiga; recalcular timeline ou alterar mídia também invalida a prévia.
- O smoke FFmpeg agora gera a prévia antes do MP4 final e verifica H.264/AAC, 640×360, 24 FPS, persistência separada, estado EDITING preservado e limpeza da prévia ao exportar o arquivo final.

**Verificação:** `npm run typecheck` aprovado; `npm test` aprovado (54/54); `npm run build` aprovado; smoke Electron (21/21); render smoke aprovado para prévia e MP4 final (preview 640×360/24 FPS; final 640×360/30 FPS, 2,8s, H.264/AAC, QA 100/100); `git diff --check` aprovado.

**Limite explícito:** a prévia é renderizada e reproduzida no player padrão do macOS/Windows; ainda não há player de vídeo embutido na interface nem scrubbing dentro do CZAR.


## L8.16 — Player de vídeo integrado ao CZAR
**Implementado:**
- Player HTML5 dentro da tela Produções, com reprodução, pausa, barra de progresso, busca (seeking), volume e tela cheia pelos controles nativos.
- Alternância entre prévia leve e exportação final quando os dois arquivos estão disponíveis.
- Protocolo interno `czar-media://production/{id}/{preview|final}`; o renderer recebe somente um identificador interno, nunca um caminho de arquivo como URL.
- O processo principal consulta o caminho persistido da produção, valida que o MP4 real permanece dentro da pasta de saída do CZAR e rejeita arquivos inexistentes, caminhos externos e rotas inválidas.
- Streaming por `createReadStream` com suporte a requisições HTTP `Range` (206/Content-Range), necessário para avançar e retroceder sem carregar o vídeo inteiro na memória.
- Esquema registrado como seguro antes do Electron ficar pronto; CSP já restringe a origem de mídia ao esquema interno.
- Smoke Electron ampliado com verificações do player, protocolo, validação de caminho, Range e CSP.

**Verificação:** `npm run typecheck` aprovado; `npm test` aprovado (54/54, 9 suites); `npm run build` aprovado; `npm run smoke` aprovado com as verificações adicionais do player; `npx tsx scripts/ffmpeg-render-smoke.ts` aprovado com prévia 640×360/24 FPS e vídeo final 640×360/30 FPS, H.264/AAC, 2,8 s e QA 100/100; `git diff --check` aprovado.

**Limite:** o smoke valida a integração Electron e os contratos do protocolo por verificações automatizadas, mas ainda não executa uma sessão manual de reprodução de uma produção real com mídia do usuário. Isso depende de uma produção renderizada na instalação local.


## L9.1 — Pacote SEO e direção criativa de thumbnails
**Implementado:**
- Nova ação "Gerar SEO + thumbnails" na produção, usando o mesmo provedor OpenAI/Anthropic selecionado quando a produção foi criada.
- A IA recebe tema, nicho do canal, idioma e roteiro completo para gerar título (limite de 100 caracteres), descrição, até 30 tags, até 20 palavras-chave, até 5 hashtags, categoria YouTube e sugestões editoriais.
- Gera três conceitos distintos de thumbnail, cada um com headline curta, prompt visual, composição, posição do texto e paleta de cores.
- `SeoSchema` e `ThumbnailConceptSchema` validam os resultados antes de persistir. Respostas inválidas não são gravadas.
- SEO salvo em `productions.seo`; conceitos versionados na tabela `thumbnails`, sem apagar versões anteriores.
- Tokens/modelo são registrados em `api_usage`; a etapa SEO fica marcada como concluída e o histórico recebe log.
- Interface exibe título, contagem de caracteres, descrição, tags, palavras-chave, hashtags, sugestões e os conceitos de capa. Há ações para copiar título, descrição, tags e prompts.
- Novo IPC `production:seo-generate` incluído na whitelist e no contrato Zod.

**Verificação:** `npm run typecheck` aprovado; `npm test` aprovado (55/55, 9 suites), incluindo teste de geração, validação, persistência dos três conceitos e registro de uso; build Electron aprovado; smoke Electron aprovado com 31/31 verificações, incluindo as quatro verificações novas de SEO/thumbnail; `git diff --check` aprovado.

**Limite explícito:** esta entrega gera a direção criativa e os prompts, mas ainda não rasteriza PNG/JPG de thumbnail. A próxima parte da L9 é renderizar capas reais em 1280×720, permitir escolher uma versão e salvar a selecionada para futura publicação.



## L9.2 — Renderização real de thumbnails
**Implementado:**
- Novo serviço local de thumbnails usando FFmpeg/FFprobe, sem API de imagem ou custo por geração.
- Cada conceito pode ser renderizado em JPG 1280×720 usando uma mídia visual já associada à produção; imagens são priorizadas e vídeos fornecem um frame de referência.
- Composição 16:9 com corte central, tratamento de contraste/saturação, faixa escura de leitura, headline em até três linhas, tipografia bold e posição baseada no conceito.
- Fonte detectada por plataforma (macOS, Windows e Linux), evitando depender do caminho de fonte do computador de desenvolvimento.
- Arquivos ficam em `Vídeos/CZAR/thumbnails/{productionId}`; caminho persistido em `thumbnails.path`.
- O FFprobe valida a resolução real antes de aceitar o arquivo. Mídias de origem são resolvidas e confinadas à pasta de assets do CZAR.
- Protocolo interno `czar-media://thumbnail/{id}` serve somente imagens persistidas dentro da pasta autorizada; o renderer não recebe caminhos absolutos.
- Interface exibe a capa, permite gerar novamente e selecionar uma versão. A seleção é exclusiva por produção e fica persistida no SQLite.
- Etapa de thumbnail e histórico da produção são atualizados conforme os conceitos da versão atual forem renderizados.
- Novos canais IPC com whitelist e validação Zod: `production:thumbnail-render` e `production:thumbnail-select`.

**Verificação:** `npm run typecheck` aprovado; `npm test` aprovado (56/56 testes, 10 suites); `npm run build` aprovado; `npm run smoke` aprovado com 35/35 verificações; teste de integração local confirmou JPG real, resolução 1280×720 via FFprobe, persistência e seleção; `git diff --check` aprovado. O smoke foi executado em Electron com janela e IPC reais.

**Limite explícito:** esta implementação compõe as capas com mídia existente da produção; não cria uma nova cena/fundo por IA. A direção criativa gerada na L9.1 é usada para headline e posição. O editor e o pacote de publicação foram concluídos nas entregas L9.3 e L9.4 abaixo.


## L9.3 — Editor de thumbnails
**Implementado:**
- Editor embutido em cada conceito de thumbnail na tela Produções.
- Edição da chamada com limite de 40 caracteres, posição (esquerda, direita, centro ou inferior) e cor de destaque por seletor hexadecimal.
- Validação no IPC e no serviço principal; não confia apenas nos controles do renderer.
- Ao salvar, o arquivo anterior é invalidado e a seleção removida para evitar publicar uma imagem desatualizada. A interface pede nova renderização para aplicar as mudanças.
- Re-renderização usa a mídia já vinculada à produção e aplica os novos parâmetros.
- Histórico registra a edição e a etapa de thumbnail volta para estado em andamento até todas as capas da versão atual estarem geradas.
- Nenhuma migração de banco necessária: headline, posição e paleta são persistidas no JSON de conceito existente.

**Arquivos:** `services/thumbnails.ts`, `Producoes.tsx`, `channels.ts`, `ipc.ts`, `main/index.ts` e teste de integração `tests/unit/thumbnails.test.ts`.

## L9.4 — Integração final com a produção
**Implementado:**
- Exportação de pacote de publicação a partir da própria produção.
- O pacote exige vídeo MP4 final, SEO salvo e thumbnail renderizada e selecionada; impede exportar uma capa antiga ou não selecionada.
- Cria a pasta `Vídeos/CZAR/publication-packages/{productionId}` com seis arquivos:
  - `video-final.mp4`: vídeo final renderizado.
  - `thumbnail.jpg`: capa selecionada em 1280×720.
  - `metadata.json`: título, descrição, tags, palavras-chave, hashtags, categoria, idioma e versão da capa.
  - `description.txt`: descrição pronta para revisão/cópia.
  - `tags.txt`: tags separadas por vírgula.
  - `upload-checklist.txt`: sequência de conferência para envio.
- O CZAR abre a pasta gerada automaticamente e registra a exportação no histórico da produção.
- Valida os caminhos reais do MP4 e JPG dentro da pasta de saída autorizada antes de copiar; não aceita caminhos externos arbitrários.
- Novo IPC `production:package-export` com contrato Zod estrito.
- A interface só oferece exportação quando há vídeo final e thumbnail selecionada.

**Limite explícito:** L9.4 prepara um pacote completo para envio manual. A publicação direta no YouTube, OAuth, agendamento e Analytics pertencem à L10; não são simulados nesta etapa.

**Verificação final da L9:** `npm run typecheck` aprovado; `npm test` aprovado (56/56 testes, 10 suites); `npm run build` aprovado; `npm run smoke` aprovado com 39/39 verificações; teste de integração gerou duas capas, editou chamada/posição/cor, verificou seleção exclusiva e exportou os seis arquivos do pacote; `git diff --check` aprovado.


## L10.1 — Conexão de canais com Google OAuth
**Implementado:**
- Conector OAuth 2.0 para aplicativo desktop com retorno loopback temporário em `127.0.0.1`.
- Proteções de fluxo: state aleatório validado em tempo constante, PKCE S256, timeout de autorização e callback sem redirecionamento aberto.
- Escopos solicitados: perfil/e-mail, upload e leitura do YouTube, além de leitura do YouTube Analytics.
- Client ID salvo nas configurações locais; Client Secret, access token e refresh token guardados no cofre Electron `safeStorage`. Nenhum token é enviado ao renderer.
- Renovação automática do access token usando refresh token; ao desconectar, revoga a autorização no Google quando a rede permite e remove os segredos locais.
- Importação de todos os canais retornados pela API da conta Google para a tabela local `channels`; uma credencial Google pode autorizar mais de um canal.
- Interface de Configurações para inserir credenciais, iniciar autorização, listar canais e desconectar a conta.
- Reutiliza `settings`, `provider_secrets` e `channels`; não exige migração do banco.

**Verificação:** testes de OAuth cobrem PKCE, state, retorno local, múltiplos canais, armazenamento cifrado, desconexão e renovação de tokens.

## L10.2 — Publicação direta e upload retomável
**Implementado:**
- Criação de rascunho diretamente de uma produção que tenha MP4 final, SEO e thumbnail selecionada.
- Validação do caminho real dos arquivos dentro da pasta autorizada do CZAR.
- Upload oficial pela YouTube Data API com sessão resumível, blocos de 8 MiB, progresso persistido e consulta da sessão para retomar após falha de rede. URL da sessão fica cifrada no cofre e nunca é enviada ao renderer; envios interrompidos são recuperados como falha retomável ao reiniciar.
- Envio dos metadados (título, descrição, tags, categoria e privacidade) e da thumbnail selecionada.
- Proteção contra duplicar vídeo quando o envio do MP4 já foi concluído e apenas a thumbnail falhou.
- Interface de fila, status, erros, ID do vídeo e confirmação explícita antes de publicar.
- Limites de metadados aplicados antes do envio: título, descrição e tamanho total de tags.

## L10.3 — Agendamento
**Implementado:**
- Agendamento enviado ao YouTube pela propriedade `status.publishAt`; o CZAR não depende de ficar aberto para disparar a publicação no horário.
- Vídeo é enviado com privacidade privada e horário RFC3339.
- Validação de antecedência mínima de 15 minutos e bloqueio de agendamento para privacidade pública/não listada.
- Interface de data e horário local, com confirmação explícita.
- Estado e data agendada persistidos na fila local.

## L10.4 — YouTube Analytics
**Implementado:**
- Consulta da YouTube Analytics API por canal e período.
- Filtros de 7, 28, 90 e 365 dias.
- Indicadores: visualizações, horas assistidas, duração média, inscritos ganhos/perdidos/líquidos, curtidas, comentários e compartilhamentos.
- Estatísticas atuais do canal: inscritos (quando visíveis), visualizações totais e quantidade de vídeos.
- Série diária de visualizações, gráfico e lista dos 10 vídeos com melhor desempenho, com títulos consultados na Data API.
- Interface sem dados fictícios; estados vazios e erros de permissão são apresentados explicitamente.

**Limite de validação externa:** os testes usam respostas simuladas para não publicar vídeos nem alterar canais reais. A autorização real, upload real e retorno de Analytics dependem do Client ID/Secret do Google Cloud, APIs ativadas e consentimento da conta. Projetos Google em modo de teste podem ter restrições de usuários/escopos; uploads públicos também podem depender de auditoria/verificação do projeto pela Google. A L10 está implementada tecnicamente, mas a validação ponta a ponta com uma conta real permanece pendente das credenciais do proprietário.

**Validação final L10:** `npm run typecheck` aprovado; `npm test` aprovado com 67/67 testes em 13 suites; `npm run build` aprovado; `npm run smoke` aprovado com verificações de OAuth, múltiplos canais, fila de publicação, upload retomável, Analytics e abertura das três telas; `git diff --check` aprovado. O smoke abre o Electron real com banco temporário, sem autenticar ou publicar em conta real.


## L11 — Distribuição e documentação final (artefatos macOS validados; release multiplataforma aguardando repositório remoto)
**Implementado:**
- Configuração electron-builder com identificador `com.czar.desktop`, nome de produto CZAR, ASAR, exclusão de arquivos de desenvolvimento e saída em `release/`.
- Empacotamento explícito de migrações SQLite em `Resources/database/drizzle`, além dos recursos de marca.
- `better-sqlite3`, FFmpeg e FFprobe configurados para `asarUnpack`, mantendo os executáveis nativos fora do arquivo ASAR.
- Geração de ícone `.icns` macOS e `.ico` Windows a partir da marca CZAR.
- Scripts `dist:mac`, `dist:win` e `icons:build`.
- DMG e ZIP para macOS Apple Silicon (arm64), além de instalador NSIS Windows x64 configurado.
- Workflow GitHub Actions para produzir artefatos nativos em macOS 14 e Windows, evitando empacotar o FFmpeg da plataforma errada em cross-build. Em tags v*, o workflow publica os dois pacotes e checksums em uma GitHub Release; execução manual disponibiliza os artefatos sem publicar release.
- `.gitignore`, documentação de instalação, primeiros passos, localização dos dados/backups, processo de release e checklist.

**Artefatos gerados nesta máquina:**
- `release/CZAR-0.1.0-mac-arm64.dmg`
- `release/CZAR-0.1.0-mac-arm64.zip`

**Validação executada:**
- `npm run typecheck`, `npm test` (67 testes/13 suítes), `npm run build` e `npm run smoke`.
- Aplicativo empacotado aberto com Electron real em diretório de dados temporário: janela, preload, IPC, bloqueio de canal não permitido, banco, migrações e cinco telas críticas verificados pelo smoke.
- FFmpeg e FFprobe confirmados em `app.asar.unpacked`; migrações confirmadas em `Resources/database/drizzle`.
- DMG montado em modo somente leitura; o CZAR foi iniciado diretamente de dentro da imagem e passou o smoke test completo (janela, preload, IPC, banco, migrações e telas). DMG e ZIP passaram nas verificações de integridade; hashes SHA-256 foram gerados em release/SHA256SUMS.txt.

**Limites ainda pendentes:**
- O instalador Windows x64 depende da execução do workflow em runner Windows; não foi gerado nesta máquina macOS. Tentativa de cross-build local confirmou bloqueio do node-gyp ao compilar better-sqlite3 para outra plataforma.
- O projeto local não tem remote Git configurado (git remote -v vazio) e não há GitHub CLI autenticado instalado. Portanto, não foi possível enviar o projeto, disparar Actions ou obter o EXE nesta sessão. O workflow está preparado, mas precisa ser executado após conectar o repositório GitHub.
- Instalação e execução manual em um computador Windows ainda precisam ser testadas após o pipeline gerar o EXE.
- Pacotes atuais não possuem assinatura Developer ID/notarização Apple nem assinatura Windows; o Gatekeeper/SmartScreen pode exibir avisos.
- Atualização automática não está habilitada; releases são distribuídos por novos instaladores.
- OAuth, publicação e Analytics reais continuam dependendo de credenciais e autorização Google, conforme L10.


## L9.5 — Central de gerenciamento de thumbnails
**Implementado:**
- A antiga tela placeholder `Thumbnails.tsx` foi substituída por uma central funcional que carrega as produções reais do banco local.
- Lista e filtro por tema/canal, seleção de produção e consulta do estado de cada produção.
- Geração de SEO e dos conceitos de thumbnail quando o roteiro está concluído.
- Exibição dos conceitos da versão mais recente, edição da chamada (até 40 caracteres), posição e cor de destaque.
- Ações para salvar edição, renderizar/regenerar JPG 1280×720, copiar prompt e selecionar a capa usada na publicação.
- Estado de carregamento, erros, confirmação de ações e atualização após operações.
- Histórico de versões anteriores preservado no banco; o gerenciamento visual nesta primeira entrega concentra-se na versão mais recente.
- O smoke test agora abre a rota `#/thumbnails` e verifica os controles de renderização e seleção.

## Correção L4.1 — Filtros do Caçador
**Implementado:**
- O filtro de idioma deixou de depender apenas de `relevanceLanguage` (que é uma preferência de relevância da API, não uma garantia). Agora compara o idioma declarado pelo vídeo (`defaultAudioLanguage` / `defaultLanguage`) e, quando esses campos não existem, tenta detectar o idioma do título/descrição. Vídeos sem evidência suficiente do idioma escolhido não entram nos resultados.
- A classificação de Shorts foi atualizada de 60 para 180 segundos, acompanhando o limite de duração atual do formato.
- O filtro de formato é aplicado no backend após consultar a duração real do vídeo, não apenas no controle visual.
- Limite técnico: a YouTube Data API não expõe a proporção vertical/horizontal do vídeo. Portanto, a classificação por duração pode incluir vídeos horizontais com até 3 minutos; não é possível confirmar o formato visual de Shorts somente com esses campos da API.
- Teste automatizado adicional cobre idioma divergente e vídeo de 2m30s.

**Validação desta correção:** `npm run typecheck` aprovado; `npm test` aprovado com 69/69 testes em 13 suítes; `npm run smoke` aprovado com as verificações adicionais de abertura da central de thumbnails e dos filtros do Caçador; `git diff --check` aprovado.


## Correção L4.2 — Recuperação de resultados no Caçador
- Busca do YouTube alterada de ordenação por visualizações para relevância, para não limitar a descoberta apenas aos vídeos mais vistos.
- Consulta até 50 candidatos por palavra-chave e aplica o limite de exibição depois dos filtros.
- O filtro de idioma continua excluindo idiomas claramente declarados/detectados como diferentes, mas deixa de descartar vídeos quando o YouTube não declara idioma e o texto não permite uma detecção confiável.
- Período padrão ampliado para 365 dias e mínimo de visualizações padrão reduzido para zero; o usuário pode restringir manualmente.
- Teste cobre vídeos sem metadados de idioma e confirma os parâmetros de busca.


## L10.5 — OAuth Google integrado ao aplicativo
**Implementado:**
- O serviço OAuth aceita credenciais oficiais do aplicativo via `CZAR_GOOGLE_CLIENT_ID` e `CZAR_GOOGLE_CLIENT_SECRET`, injetadas no bundle do processo principal durante o build.
- Credenciais integradas são usadas automaticamente; credenciais locais já salvas continuam tendo prioridade. O Client Secret não é exposto ao renderer.
- A tela de Configurações identifica o modo integrado, oculta os campos manuais e apresenta o fluxo simplificado: clicar em **Conectar YouTube** e autorizar no Google.
- A configuração manual permanece disponível para desenvolvimento/testes sem credenciais integradas.
- Adicionados `.env.example` e `docs/YOUTUBE-CONNECTION.md` com o procedimento único para o desenvolvedor preparar o OAuth do aplicativo.

**Verificação:** `npm run typecheck` aprovado; `npm test` aprovado (71/71 testes em 13 suítes); `npm run build` aprovado; `npm run smoke` aprovado; injeção de credenciais simuladas no build confirmada e build final recompilado sem credenciais de teste.

**Pendência externa:** o CZAR ainda não possui Client ID/Secret próprios configurados. É necessário criar a credencial OAuth do projeto oficial CZAR no Google Cloud e preencher o `.env` local antes de gerar um instalador com conexão de um clique. A validação com conta Google real e a aprovação/auditoria exigida pelo Google continuam pendentes.


## Correção — decisões de produção e seleção automática de IA (2026-11-15)
**Implementado:**
- Removido o cartão separado de histórico de execução; atividade e decisões permanecem concentradas na área de decisões da IA e nas etapas do pipeline.
- Área de decisões agora começa recolhida e pode ser expandida pela seta, por produção, tanto no modo manual quanto no automático.
- Removidas exibições redundantes do vídeo e do progresso no painel de detalhes; o player integrado e o progresso na fila permanecem como referências únicas.
- Antes de iniciar uma produção automática, o CZAR testa geração real em cada provedor de IA configurado, com timeout de 15 segundos por teste, prioriza Claude, OpenAI, Gemini e DeepSeek nessa ordem e registra os resultados.
- A produção automática fixa o primeiro provedor funcional em seus dados persistidos. Roteiro e plano visual não fazem fallback para outros provedores; o plano visual também não repete tentativas de provedores alternativos.
- O seletor manual de IA fica desativado no modo automático, pois a escolha é feita pelo teste de disponibilidade/geração.
- Adicionado teste unitário para verificar a seleção e persistência do provedor funcional.

**Validação:** `npm run typecheck` aprovado; `npm test` aprovado (83/83 testes, 13 suítes); `npm run build` aprovado; `npm run smoke` aprovado; `git diff --check` executado.


## Integração OpenRouter e persistência do Caçador (2026-11-15)
**Implementado:**
- Removido Gemini do catálogo de provedores, validação IPC, configurações, seletor de produção e motor de produção. Na inicialização, a credencial Gemini legada é apagada do cofre seguro.
- Adicionado OpenRouter ao catálogo da Central de IA, teste autenticado de chave via `/api/v1/auth/key` e cofre seguro de credenciais.
- Produções usam o endpoint OpenAI-compatible do OpenRouter (`/api/v1/chat/completions`), com autenticação Bearer, identificação HTTP e leitura de usage/model. O adaptador aceita modelo configurável e não exige `response_format` para funcionar com mais modelos.
- OpenRouter também disponível no motor de criação/análise de moldes.
- Central de IA permite configurar o identificador de modelo OpenRouter. Padrão: `openrouter/free`; o catálogo pode ser consultado pela interface. Modelos gratuitos estão sujeitos à disponibilidade, limites e cotas do OpenRouter.
- Produções manuais e automáticas persistem o modelo escolhido; o Caçador pode iniciar produções automáticas usando OpenRouter. A seleção automática testa os provedores configurados e inclui OpenRouter.
- Caçador salva filtros, resultados e ações concluídas no armazenamento local por canal; trocar de aba ou canal não apaga as pesquisas. Botão **Limpar pesquisa** remove os resultados e filtros salvos do canal atual.
- Atualizados testes unitários do catálogo e adicionado teste de seleção/execução automática OpenRouter. Smoke test atualizado para confirmar OpenRouter e ausência do provedor Gemini.

**Validação:** `npm run typecheck` aprovado; `npm test` aprovado (84/84 testes, 13 suítes); `npm run build` aprovado; `npm run smoke` aprovado; `git diff --check` aprovado.

## Correção — início da produção automática com OpenRouter (2026-11-15)
**Diagnóstico pelos logs locais:** a tentativa do Caçador criou a produção, mas a seleção automática rejeitou o OpenRouter porque o teste inicial tinha limite de apenas 80 tokens. O modelo gratuito roteado pelo OpenRouter pode consumir parte desse orçamento em raciocínio antes de emitir o JSON mínimo; o CZAR interpretava isso como indisponibilidade. Claude/Anthropic e DeepSeek também estavam sem saldo, e a conta OpenAI sem cota, conforme os erros registrados.

**Correções:**
- Aumentado o orçamento do teste real de disponibilidade para 768 tokens e o timeout para 20 segundos, sem relaxar a validação do JSON.
- Mensagens de erro agora identificam corretamente quando o limite foi atingido no teste de disponibilidade, em vez de dizer incorretamente que foi durante o planejamento visual.
- No modo automático com OpenRouter, a direção visual passa a ser solicitada uma cena por chamada, reduzindo o tamanho das respostas e o risco de truncamento por limite do modelo. Continua usando somente o provedor escolhido no teste, sem alternar para IAs indisponíveis.
- Corrigida a leitura do modelo OpenRouter configurado também na etapa de planejamento audiovisual; antes, essa etapa podia voltar silenciosamente para `openrouter/free` mesmo quando a produção tinha salvo outro modelo.

**Validação:** `npm run typecheck` aprovado; `npm test` aprovado (84/84 testes, 13 suítes); `npm run build` aprovado; `npm run smoke` aprovado; `git diff --check` aprovado.

## Fallback automático entre IAs no plano visual (2026-11-15)
**Diagnóstico:** a produção #23 falhou no lote visual 2 porque o modelo do OpenRouter encerrou a resposta por limite de tokens. A implementação anterior restringia o modo automático ao provedor escolhido no teste inicial; assim, mesmo com outras chaves cadastradas, não havia troca de IA durante os lotes visuais.

**Correção:**
- O modo automático tenta primeiro a IA ativa e, se ela falhar, percorre automaticamente as demais IAs configuradas (OpenRouter, Anthropic, DeepSeek e OpenAI), respeitando as chaves disponíveis.
- Falhas de um provedor são registradas e ele é retirado dos próximos lotes da mesma produção, evitando repetir chamadas em uma IA que já esgotou cota, créditos ou limite de saída.
- Quando uma IA alternativa conclui um lote, ela passa a ser a primeira opção nos lotes seguintes. Cada cena/lote mantém validação estrita do JSON; respostas truncadas nunca são aceitas.
- A produção manual mantém a ordem anterior de fallback.
- A tela de decisões/logs informa quando a IA anterior falhou e qual alternativa concluiu o lote.

**Validação:** `npm run typecheck` aprovado; 87 testes aprovados em 13 suítes; `npm run build` aprovado; `npm run smoke` aprovado (65 verificações); `git diff --check` aprovado.

## Correção de interpretação — rotação entre modelos gratuitos do OpenRouter (2026-11-15)
**Escopo confirmado pelo usuário:** manter o provedor OpenRouter e alternar entre modelos gratuitos dentro dele; não migrar para Anthropic, DeepSeek ou OpenAI quando um modelo gratuito falhar.

**Implementação:**
- A integração consulta o catálogo oficial `/api/v1/models?output_modalities=text` e considera somente IDs terminados em `:free`. Modelos pagos, mesmo que tenham preço zero promocional, não entram na lista.
- As chamadas de planejamento visual enviam a lista `models` do OpenRouter em ordem de preferência, permitindo fallback interno do serviço em rate limit, indisponibilidade e erros compatíveis.
- Se um modelo responder com limite de tokens, resposta vazia ou JSON inválido/truncado, o CZAR tenta sequencialmente o próximo modelo gratuito, sem aceitar saída parcial.
- O cursor de rotação avança para o modelo que concluiu a chamada, para distribuir as próximas cenas entre modelos disponíveis.
- A lista de modelos fica em cache por cinco minutos. A integração nunca troca para outro provedor quando OpenRouter foi selecionado no modo automático.
- A validação JSON continua obrigatória e nenhum modelo pago é usado como fallback.

**Referência técnica:** documentação oficial OpenRouter sobre [fallback de modelos](https://openrouter.ai/docs/guides/routing/model-fallbacks) e [catálogo de modelos](https://openrouter.ai/docs/api/api-reference/models/get-models). Os modelos gratuitos continuam sujeitos aos limites de requisições da conta e disponibilidade dos provedores.

## Central de IA — cadastro e uso de modelos locais (2026-11-15)

**Implementado:**
- Nova seção **IAs locais do computador** na Central de IA, separada das conexões por API.
- A descoberta consulta servidores locais ativos do Ollama (11434), LM Studio (1234), Jan (1337) e llama.cpp (8080), listando os modelos que cada servidor expõe.
- Cada resultado pode ser adicionado ao CZAR com um nome personalizado; o nome original/model ID é preservado para a chamada técnica.
- Cadastro persistido na tabela settings, com ativação/desativação independente, renomeação, remoção e teste real de chat.
- Segurança: o cadastro aceita somente HTTP em loopback (127.0.0.1, localhost ou ::1); não aceita endpoints externos, credenciais embutidas, query strings ou fragmentos.
- Produções agora podem selecionar **IAs locais** como provedor. O CZAR usa os modelos ativados em sequência: se um servidor/modelo falhar, tenta o próximo ativo. A seleção local nunca faz fallback silencioso para uma API paga.
- O modo automático testa a IA local quando ela foi selecionada; o roteiro, a direção visual e as demais chamadas estruturadas compatíveis usam o mesmo grupo de modelos locais ativos.
- Adicionados testes de descoberta, persistência, validação de loopback, teste de conexão e fallback entre dois modelos locais.

**Limite funcional conhecido:** a descoberta encontra servidores locais que estejam ativos e expondo os modelos. Para aparecer na busca, abra o Ollama/LM Studio/Jan e inicie o servidor local; o CZAR não baixa nem instala modelos automaticamente. A ativação de vários modelos no CZAR não força carregamento simultâneo na memória: as tentativas são sequenciais.

**Verificação real no Mac:** Ollama foi encontrado ativo, com o modelo qwen2.5:3b (3.1B, Q4_K_M). A listagem local e uma chamada real a /v1/chat/completions responderam corretamente com “OK”.

**Validação:** npm run typecheck aprovado; npm test aprovado (95/95 testes, 14 suítes); npm run build aprovado; npm run smoke aprovado, incluindo os novos testes de IPC e interface das IAs locais; git diff --check aprovado.


## Preparação para publicação no GitHub — 15/11/2026

**Preparação realizada:**
- Criado README principal em português com visão geral, recursos, requisitos, desenvolvimento, validação, geração de instaladores e avisos de segurança.
- Criado `docs/GITHUB-PUBLISH.md` com o procedimento para configurar o repositório, cadastrar os segredos OAuth, executar o pipeline e publicar uma GitHub Release.
- Atualizado o workflow `.github/workflows/release.yml` para ler `CZAR_GOOGLE_CLIENT_ID` e `CZAR_GOOGLE_CLIENT_SECRET` dos GitHub Actions Secrets nos jobs macOS e Windows. Permissão de escrita ficou restrita ao job que publica a Release.
- Ajustado `.gitignore` para excluir configurações e pacotes de skills locais de agentes, além dos arquivos locais já ignorados. `.env`, `node_modules`, `out` e `release` permanecem fora do versionamento.
- O repositório local ainda não tem commits nem remote configurado. Nenhum código foi enviado ao GitHub nesta etapa.

**Validação atual:**
- `npm run typecheck`: aprovado.
- `npm test`: 108 testes aprovados em 15 suítes.
- `npm run smoke`: aprovado, com validação da janela Electron, interface, IPC, isolamento, banco e módulos principais.
- Instalador macOS Apple Silicon reconstruído a partir do código atual.
- DMG validado com `hdiutil verify`; ZIP validado com `unzip -t`; checksums SHA-256 regenerados.
- Aplicativo empacotado executado diretamente em modo smoke: inicialização, banco/migrações, 13 rotas, OAuth integrado, IPC e isolamento aprovados.
- Artefatos locais: `release/CZAR-0.1.0-mac-arm64.dmg` e `release/CZAR-0.1.0-mac-arm64.zip`.

**Pendências para distribuição pública:**
- Criar o repositório remoto e configurar `origin`; a URL ainda não foi fornecida.
- Configurar os GitHub Actions Secrets `CZAR_GOOGLE_CLIENT_ID` e `CZAR_GOOGLE_CLIENT_SECRET`.
- Executar o workflow no GitHub para gerar o instalador Windows x64 e validar os artefatos de CI.
- Testar o instalador Windows em uma máquina Windows.
- Configurar assinatura/notarização Apple e assinatura Authenticode se desejar distribuição sem os avisos de sistema operacional.
- A aprovação OAuth do Google é uma etapa independente e não é garantida pela publicação do código ou do instalador.
