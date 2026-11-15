# CZAR

**CZAR — AI Video Studio** é um aplicativo desktop para organizar canais do YouTube e apoiar o fluxo de pesquisa, planejamento, produção, edição e publicação de vídeos com ferramentas de IA.

> Projeto em desenvolvimento. Recursos que dependem de provedores externos exigem credenciais próprias e podem estar sujeitos a limites, custos, disponibilidade e aprovação dos respectivos serviços.

## Recursos

- Espaços de trabalho separados por canal.
- Pesquisa de referências e ideias para vídeos.
- Moldes e presets de produção.
- Orquestração de produções com provedores de IA configuráveis.
- Suporte a agentes locais compatíveis.
- Biblioteca de mídia, narração e thumbnails.
- Renderização e composição com FFmpeg.
- Conexão OAuth com YouTube, upload e Analytics.
- Exportação de pacote de publicação com vídeo, thumbnail e metadados.

A disponibilidade de cada recurso depende da configuração local e das integrações habilitadas.

## Requisitos

- macOS Apple Silicon (M1 ou posterior) para o instalador macOS desta versão.
- Windows 10/11 de 64 bits para o instalador Windows.
- Node.js 24 e npm 11 para desenvolvimento.
- Conexão com a internet para serviços externos.

## Desenvolvimento

```bash
npm ci
cp .env.example .env
npm run dev
```

Preencha somente as variáveis necessárias no arquivo `.env`. Nunca compartilhe nem versione esse arquivo.

## Verificações

```bash
npm run typecheck
npm test
npm run build
npm run smoke
```

## Gerar instaladores

macOS Apple Silicon:

```bash
npm run dist:mac
```

Os arquivos são gerados em `release/`.

O instalador Windows x64 é gerado pelo GitHub Actions em um runner Windows. Não tente gerar o pacote Windows com dependências nativas a partir do macOS.

Consulte [docs/RELEASE.md](docs/RELEASE.md) e [docs/GITHUB-PUBLISH.md](docs/GITHUB-PUBLISH.md).

## Configuração do YouTube

Consulte [docs/YOUTUBE-CONNECTION.md](docs/YOUTUBE-CONNECTION.md). O uso de OAuth, upload e Analytics depende da configuração do Google Cloud, dos escopos solicitados e das políticas e verificações aplicáveis do Google.

## Segurança

- Não envie arquivos `.env`, tokens, chaves de API, credenciais OAuth ou bancos de dados locais para o GitHub.
- Credenciais de serviços devem ser cadastradas no aplicativo ou armazenadas como GitHub Actions Secrets quando usadas no pipeline de release.
- Os tokens OAuth dos usuários são armazenados localmente pelo aplicativo usando o armazenamento seguro do sistema operacional.
- Revise o conteúdo de cada release antes de disponibilizá-la publicamente.

## Licença

Este projeto é distribuído sob a licença MIT. Consulte o arquivo [LICENSE](LICENSE) para conhecer as permissões e condições de uso.
