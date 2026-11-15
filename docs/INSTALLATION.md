# CZAR — Instalação e primeiros passos

## Requisitos

- macOS Apple Silicon (M1 ou posterior) para o instalador DMG desta versão.
- Windows 10/11 64 bits para o instalador EXE produzido pelo pipeline Windows.
- Conexão com a internet para conectar provedores e serviços externos.
- Espaço livre adicional para bibliotecas de mídia, narrações, prévias e vídeos renderizados.

## Instalar no macOS

1. Abra CZAR-0.1.0-mac-arm64.dmg.
2. Arraste CZAR para Aplicativos.
3. Na primeira execução, se o macOS bloquear o aplicativo por não ter assinatura/notarização Apple, abra Ajustes do Sistema → Privacidade e Segurança e autorize a abertura, ou use o menu de contexto → Abrir.
4. Mantenha o aplicativo em Aplicativos para atualizações e permissões consistentes.

O pacote inicial é distribuído sem assinatura Developer ID e sem notarização. Isso pode gerar o aviso do Gatekeeper. Uma distribuição pública sem esse aviso exige certificado Apple Developer ID e notarização.

## Instalar no Windows

1. Execute CZAR-0.1.0-win-x64.exe.
2. Escolha a pasta de instalação.
3. Conclua o assistente e abra CZAR pelo menu Iniciar ou atalho da área de trabalho.

O instalador Windows deve ser gerado em runner Windows do GitHub Actions para garantir que os componentes nativos e o FFmpeg correspondam ao sistema de destino.

## Primeira configuração

1. Abra Configurações.
2. Cadastre somente as chaves dos serviços que pretende usar (OpenAI ou Anthropic, ElevenLabs, YouTube Data API, Pexels e Pixabay).
3. Use o botão de teste de conexão de cada provedor.
4. Para publicar ou consultar Analytics, configure um cliente OAuth do tipo aplicativo para computador no Google Cloud, habilite YouTube Data API v3 e YouTube Analytics API e autorize a conta na seção OAuth do CZAR.
5. Comece com uma produção curta e revise roteiro, cenas, mídia, narração, thumbnail e pacote antes de qualquer publicação.

Não envie chaves, Client Secret ou tokens por mensagens. Eles devem ser cadastrados diretamente no CZAR.

## Dados e backups

- Banco local: diretório de dados do aplicativo do usuário, em database/czar.sqlite.
- Credenciais: cofre do sistema operacional via Electron safeStorage.
- Narrações e recursos: diretório de dados do aplicativo.
- Vídeos, prévias, thumbnails e pacotes: pasta Vídeos/CZAR do usuário.
- Backups do banco: seção Configurações → Backup. Guarde cópias em outro dispositivo.

Desinstalar o aplicativo não deve apagar os dados do usuário. Antes de reinstalar o sistema operacional ou migrar de computador, crie um backup e copie também a pasta Vídeos/CZAR e os recursos locais.

## Limitações da distribuição inicial

- O instalador macOS desta máquina é Apple Silicon (arm64).
- O instalador Windows x64 é construído em runner Windows, não por cross-build no Mac.
- Os instaladores não estão assinados/notarizados nesta versão.
- OAuth, upload e Analytics reais dependem da configuração e aprovação aplicáveis no Google Cloud.
- Atualização automática dentro do aplicativo ainda não está habilitada; versões novas serão distribuídas como instaladores.
