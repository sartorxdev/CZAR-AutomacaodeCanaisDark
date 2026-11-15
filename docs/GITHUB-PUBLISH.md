# Publicação do CZAR no GitHub

## 1. Preparar o repositório

1. Crie um repositório no GitHub.
2. Mantenha o repositório público para que o código possa ser usado e receber contribuições como projeto open source.
3. A licença do projeto é MIT; o texto completo está em `LICENSE`.
4. Não envie o arquivo `.env`, instaladores, banco de dados local, tokens ou credenciais.
5. Mantenha `.env.example` sem valores secretos.

O projeto possui um repositório Git local na branch `main`, conectado ao remote `origin` (`https://github.com/sartorxdev/CZAR-AutomacaodeCanaisDark`). O primeiro commit ainda precisa ser criado e enviado.

## 2. Configurar os segredos OAuth

No GitHub, abra Settings → Secrets and variables → Actions → New repository secret.

Cadastre os seguintes segredos, com os valores do cliente OAuth do aplicativo para computador criado no Google Cloud:

- `CZAR_GOOGLE_CLIENT_ID`
- `CZAR_GOOGLE_CLIENT_SECRET`

O workflow usa esses segredos durante o build para incluir as configurações OAuth no processo principal do Electron. Não coloque os valores no código, no README, em arquivos versionados ou em logs.

Se os segredos não estiverem configurados, o aplicativo será compilado sem credenciais OAuth integradas e o usuário precisará configurar credenciais próprias para testes.

A credencial de aplicativo instalado é um cliente público: não trate o client secret embutido no binário como uma barreira de segurança. A publicação e o uso em produção continuam sujeitos às políticas e verificações do Google.

## 3. Enviar o código

Depois de criar o repositório, copie a URL HTTPS ou SSH apresentada pelo GitHub e execute na pasta do projeto:

```bash
git push -u origin main
```

Se o Git solicitar identidade de commit, configure `user.name` e `user.email` localmente antes de criar o commit inicial.

## 4. Gerar os instaladores

Em Actions → CZAR Release → Run workflow, execute o pipeline manualmente.

O pipeline:
- Executa typecheck, testes, build e smoke test.
- Gera instalador NSIS para Windows x64 em runner Windows.
- Gera DMG e ZIP para macOS Apple Silicon em runner macOS.
- Verifica os pacotes e calcula hashes SHA-256.
- Disponibiliza os arquivos como artifacts da execução.

Para criar uma GitHub Release pública, publique uma tag que corresponda à versão de `package.json`. Para a versão atual:

```bash
git tag v0.1.0
git push origin v0.1.0
```

A release só será publicada quando os jobs Windows e macOS terminarem com sucesso.

## 5. Antes de distribuir

- Teste o DMG em um Mac Apple Silicon.
- Teste o EXE em Windows 10/11 x64.
- Teste conexão OAuth, seleção de canal, upload e Analytics com uma conta de teste.
- Confirme FFmpeg, FFprobe, banco de dados e migrações em cada plataforma.
- Revise os hashes e os arquivos anexados à release.

Os pacotes atuais não possuem assinatura/notarização Apple nem assinatura Authenticode do Windows. O sistema pode exibir alertas de segurança na primeira execução. Para distribuição comercial mais ampla, configure assinatura e notarização adequadas.
