# Conexão do YouTube no CZAR

## Objetivo

Os instaladores do CZAR devem trazer as credenciais OAuth do próprio aplicativo. Assim, o usuário final não precisa criar projeto no Google Cloud, configurar Auth0 ou copiar Client ID/Client Secret: ele apenas clica em **Conectar YouTube** e autoriza a conta Google.

## Configuração única do desenvolvedor

1. No Google Cloud, crie/seleciona o projeto oficial do CZAR.
2. Ative YouTube Data API v3 e YouTube Analytics API.
3. Configure a tela de consentimento OAuth e os escopos usados pelo CZAR.
4. Crie uma credencial OAuth do tipo **Aplicativo para computador**.
5. Copie `.env.example` para `.env` na raiz do projeto e preencha `CZAR_GOOGLE_CLIENT_ID` e `CZAR_GOOGLE_CLIENT_SECRET`.
6. Gere os instaladores com `npm run dist:mac` ou `npm run dist:win`. O build injeta as duas configurações somente no processo principal do Electron; elas não são expostas ao renderer.

O `.env` é ignorado pelo Git. Nunca publique esse arquivo nem envie o Client Secret em conversas, issues ou repositórios.

## Experiência do usuário

Quando o aplicativo foi compilado com as credenciais do CZAR, Configurações mostra **Conexão Google pronta** e habilita **Conectar YouTube** sem pedir credenciais ao usuário. O navegador abre a página oficial do Google e o retorno é feito por callback local temporário com `state` e PKCE.

Durante desenvolvimento, se não houver credenciais integradas ao build, a tela continua permitindo configurar um OAuth Client próprio para testes.

## Limitações que dependem do Google

A integração usa OAuth oficial do Google e as APIs oficiais do YouTube. A publicação em canais reais depende da tela de consentimento, usuários de teste e requisitos de verificação/auditoria aplicáveis ao projeto Google. Embutir as credenciais elimina a configuração individual dos usuários, mas não elimina a aprovação ou as políticas do Google.
