# CZAR — Processo de release

## Versão

A versão exibida no aplicativo e nos nomes dos artefatos vem de package.json. A tag Git deve corresponder à versão, por exemplo v0.1.0.

## Pipeline automático (Windows x64 + macOS arm64)

O workflow .github/workflows/release.yml executa em runner nativo de cada plataforma:

- Instala dependências com npm ci.
- Executa typecheck, testes, build e smoke test.
- Gera instalador NSIS Windows x64 em runner Windows.
- Gera DMG e ZIP macOS arm64 em runner macOS.
- Verifica integridade dos pacotes e cria hashes SHA-256.
- Em execução disparada por tag v*, publica os instaladores e checksums como GitHub Release.

Para usar, o projeto precisa estar em um repositório GitHub com Actions habilitado. Configure o remote origin, envie o branch principal e publique uma tag igual à versão:

    git remote add origin URL_DO_REPOSITORIO
    git push -u origin main
    git tag v0.1.0
    git push origin v0.1.0

A tag dispara o workflow. Acompanhe Actions no GitHub. A release só é publicada quando os dois instaladores forem gerados com sucesso. Execução manual gera artefatos para download, sem publicar uma release.

## Gerar localmente no Mac Apple Silicon

    npm ci
    npm run typecheck
    npm test
    npm run build
    npm run smoke
    npm run dist:mac

Artefatos em release/: DMG e ZIP arm64.

## Windows x64

O instalador Windows é gerado pelo runner Windows do workflow. Não execute o empacotamento Windows no Mac: better-sqlite3 precisa do binário nativo correto para Windows e node-gyp não faz cross-compilação de módulos nativos entre essas plataformas. O workflow garante a arquitetura correta e publica o EXE junto com SHA-256.

## Checklist antes de publicar uma versão

- [ ] Atualizar version em package.json e package-lock.json.
- [ ] Conferir typecheck, testes, smoke e build.
- [ ] Confirmar que o workflow Windows e macOS terminou com sucesso.
- [ ] Baixar e testar o instalador Windows em Windows 10/11.
- [ ] Confirmar que o DMG abre e o CZAR inicia em Mac Apple Silicon.
- [ ] Testar FFmpeg, FFprobe, banco e migrações em cada sistema.
- [ ] Testar o cofre safeStorage no sistema de destino.
- [ ] Conferir nomes, arquiteturas e hashes dos artefatos.
- [ ] Anexar notas de versão e limitações conhecidas.

## Assinatura e atualização

A configuração atual produz pacotes sem assinatura de código. Para distribuição pública, configurar Apple Developer ID + notarização e certificado de assinatura Windows nos segredos do CI. O atualizador automático requer uma etapa futura com canal de releases, assinatura e estratégia de migração.
