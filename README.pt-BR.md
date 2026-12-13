# Pilha da API oficial do WhatsApp: Chatwoot, n8n e Typebot

[English](README.md) · **Português** · [Español](README.es.md)

Um projeto Docker Compose que roda **Chatwoot** (caixa de entrada compartilhada), **n8n** (automação) e **Typebot** (chatbots) na **API oficial do WhatsApp (Cloud API)**, com o mesmo número continuando a funcionar no **aplicativo WhatsApp Business** do seu celular, por meio do Coexistence do WhatsApp. O [ZapClaw][home] é o gateway no meio: ele conecta o número à API oficial da Meta, então você não precisa de um app da Meta só seu e não há nada não oficial por trás dos seus bots.

**[Comece grátis][register]** · [Guia do Chatwoot][cw-page] · [Guia do n8n][n8n-page] · [Guia do Typebot][tb-page] · [Preços][pricing]

```
                    Aplicativo WhatsApp Business (seu celular, mesmo número)
                                          |
                              Cloud API oficial da Meta
                                          |
                                      ZapClaw
        destino Chatwoot ---------------- | ---------- webhook nativo (endpoint próprio)
                    |                                          |
                 Chatwoot                         n8n (padrão)  ou  o relay do Typebot
        (responde pelo ZapClaw com                   |                       |
         WHATSAPP_CLOUD_BASE_URL)            responde pela API        API de chat do Typebot,
                                             REST do ZapClaw          responde pelo ZapClaw
```

## O que vem na caixa

| Serviço | O que é | Imagem |
|---|---|---|
| `chatwoot-web`, `chatwoot-sidekiq` | Chatwoot e o processo em segundo plano | `chatwoot/chatwoot:v4.20.3` |
| `chatwoot-db`, `chatwoot-redis` | PostgreSQL com pgvector, Redis | `pgvector/pgvector:0.8.7-pg16`, `redis:7.4.12-alpine` |
| `n8n`, `n8n-runner`, `n8n-db` | n8n, o executor dos nós Code e o PostgreSQL próprio | `docker.n8n.io/n8nio/n8n:3.4.3`, `n8nio/runners:3.4.3`, `postgres:16.16-alpine` |
| `typebot-builder`, `typebot-viewer` | O editor do Typebot e o app onde as pessoas conversam com seus bots | `baptistearno/typebot-builder:3.19.1`, `baptistearno/typebot-viewer:3.19.1` |
| `typebot-db`, `typebot-redis` | PostgreSQL, Redis | `postgres:16.16-alpine`, `redis:7.4.12-alpine` |
| `typebot-relay` (opcional) | Liga o webhook do ZapClaw à API de chat do Typebot ([o código](relay/relay.mjs)) | `ghcr.io/zapclaw/typebot-relay:1.0.1` |

Toda imagem está fixada em uma tag de versão, todo volume tem nome, e nada é publicado na internet: os serviços web escutam em `127.0.0.1` e o seu proxy reverso coloca o HTTPS na frente.

Use para conversas de negócio: pessoas que deram consentimento, respostas dentro da janela de 24 horas de atendimento ao cliente e templates aprovados para iniciar uma conversa fora dela. Não serve para disparo em massa para quem não pediu.

## Quem recebe o quê

Um cliente do ZapClaw tem um destino **Chatwoot** e um **webhook nativo** (endpoint próprio), e cada um aceita uma URL. Isso define a ligação.

| Configuração do ZapClaw | Vai para | Por quê |
|---|---|---|
| Destino Chatwoot | Chatwoot | O ZapClaw envia o payload da própria Meta, que o canal WhatsApp Cloud do Chatwoot lê como está. O Chatwoot responde pelo ZapClaw por causa de `WHATSAPP_CLOUD_BASE_URL`. |
| Webhook nativo | **n8n, por padrão** | Veja abaixo. |

**Por que o n8n é o padrão do webhook nativo.** O relay responde com o bot a todo texto recebido. Ligá-lo enquanto a sua equipe atende no Chatwoot faria o bot falar por cima das pessoas a cada mensagem. O n8n deixa você decidir por mensagem (uma palavra-chave, um horário, um contato novo) e passa a conversa ao Typebot só quando você quiser. O relay é opcional e fica atrás do perfil `typebot-relay` do Compose até você iniciá-lo.

**Typebot no lugar do n8n.** Coloque o endereço do relay no webhook nativo (passo 5) e o n8n deixa de receber eventos de entrada. O n8n ainda pode enviar mensagens pela API REST do ZapClaw.

**Os dois ao mesmo tempo.** O webhook nativo aceita uma URL, então escolha um destes caminhos:

- Um segundo cliente do ZapClaw (agências gerenciam vários clientes numa conta) com outro número: o webhook de um cliente vai para o n8n e o do outro para o relay.
- O n8n recebe o evento e o repassa. O n8n chama a API de chat do Typebot por conta própria, como descreve o [guia do Typebot para apps de mensagens][tb-msg], ou reenvia a requisição original ao relay com o cabeçalho `X-ZapClaw-Signature` intacto. O relay verifica a assinatura sobre os bytes exatos do corpo, então o n8n precisa reenviar esses bytes sem alteração (a opção *Raw Body* do nó Webhook os preserva). Esse reenvio não foi testado neste repositório.

## Antes de começar

- Um servidor com Docker Engine e Docker Compose 2.24 ou mais novo, e espaço para tudo: o Chatwoot é a parte pesada (Rails e Sidekiq). Rode `docker stats` depois da primeira subida para dimensionar a máquina.
- Quatro hostnames públicos apontando para o servidor (cinco com o relay), por exemplo `chatwoot.example.com`, `n8n.example.com`, `typebot.example.com` e `bot.example.com`. O builder e o viewer do Typebot precisam de hostnames diferentes. O ZapClaw só entrega webhooks em endereços HTTPS públicos.
- Um proxy reverso trazido por você (Caddy, Traefik, Nginx ou o proxy da sua plataforma). Veja [Proxy reverso](#proxy-reverso).
- Um número do aplicativo WhatsApp Business que atenda aos [requisitos do Coexistence][req]. Você não precisa de CNPJ para conectar.
- Um servidor SMTP ou um login OAuth para o Typebot, que não tem outra forma de entrar.

## 1. Suba a pilha

```sh
git clone https://github.com/zapclaw/whatsapp-official-stack.git
cd whatsapp-official-stack
sh scripts/init-env.sh        # cria o .env e preenche todos os segredos com openssl
```

Abra o `.env` e defina os quatro hostnames e `TYPEBOT_ADMIN_EMAIL`. Cada variável está explicada em [`.env.example`](.env.example), com o comando que gera cada segredo. Faça backup de `N8N_ENCRYPTION_KEY`: sem ela o n8n não consegue ler as credenciais salvas.

Para o login do Typebot, copie o exemplo e preencha o servidor de e-mail ou o provedor OAuth, apagando as linhas que não usar (o Typebot não inicia com valor vazio):

```sh
cp extra/typebot.env.example extra/typebot.env
```

Suba e espere os health checks:

```sh
docker compose up -d
docker compose ps
```

A primeira subida leva alguns minutos: o Chatwoot prepara o banco e o builder do Typebot faz a migração do dele. Depois coloque o proxy reverso na frente das cinco portas e abra os hostnames por HTTPS.

## 2. ZapClaw: a conta, o número e as chaves

1. **[Crie uma conta no ZapClaw][register]** (teste grátis de 2.000 mensagens enviadas e recebidas, uma única vez, sem cartão e sem prazo) e conecte o número pelo Embedded Signup, no painel. O número continua no aplicativo WhatsApp Business.
2. Em **API Keys**, crie uma chave para cada integração (Chatwoot, n8n, relay), para poder revogar uma sem afetar as outras. A chave aparece uma vez só: copie ao criar. Uma única chave também pode servir a todas as ferramentas da pilha, porque elas pertencem à mesma conta; se o seu plano limita as chaves ativas, use uma chave para todas.
3. A página **Webhook** tem o destino Chatwoot, o webhook nativo e o botão *Enviar evento de teste*. Os passos 3 a 5 preenchem os dois.

O que é cada configuração do ZapClaw:

| Configuração | O que é | Onde vai |
|---|---|---|
| Chave de API (`zc_live_...`) | Autoriza chamadas a `https://api.zapclaw.app`, enviada como `X-API-Key` | O inbox do Chatwoot, a credencial do n8n, `ZAPCLAW_API_KEY` do relay |
| URL do Chatwoot | O endereço base do seu Chatwoot. O ZapClaw acrescenta `/webhooks/whatsapp/<phone_number_id>` sozinho | `https://CHATWOOT_HOST` |
| Segredo de assinatura do Chatwoot | Assina o que o ZapClaw envia ao Chatwoot (`X-Hub-Signature-256`). Separado do segredo nativo | O `app_secret` do inbox |
| URL do webhook (nativo) | Para onde o ZapClaw envia seus eventos em JSON | A URL do webhook do n8n ou o endereço do relay |
| Segredo de assinatura do webhook (nativo) | Assina cada evento (`X-ZapClaw-Signature`, HMAC-SHA256 do corpo bruto) | Conferido pelo n8n, ou `ZAPCLAW_WEBHOOK_SECRET` do relay |
| Eventos | Quais eventos o webhook nativo recebe: `message.received`, `message.status`, `message.echo` | Escolha o que o seu fluxo precisa |

## 3. Chatwoot

O compose já define `WHATSAPP_CLOUD_BASE_URL=https://api.zapclaw.app` em `chatwoot-web` **e** em `chatwoot-sidekiq`. As respostas saem pelo Sidekiq, então um worker sem a variável continuaria chamando a Meta. Confira os dois:

```sh
docker compose exec chatwoot-web printenv WHATSAPP_CLOUD_BASE_URL
docker compose exec chatwoot-sidekiq printenv WHATSAPP_CLOUD_BASE_URL
```

1. Abra `https://CHATWOOT_HOST/installation/onboarding` e crie a conta de administrador.
2. No ZapClaw, **Webhook**, seção Chatwoot: informe a URL `https://CHATWOOT_HOST` e salve. O ZapClaw mostra o segredo de assinatura do Chatwoot e, para cada número conectado, o comando do passo 4 já com os seus valores.
3. No Chatwoot, copie o seu *Access Token* em *Profile Settings*. O ID da conta é o número depois de `/app/accounts/` na barra de endereço.
4. Crie o inbox pela API do Chatwoot, uma vez por número:

   ```sh
   curl -X POST "https://CHATWOOT_HOST/api/v1/accounts/<ACCOUNT_ID>/inboxes" \
     -H "api_access_token: <CHATWOOT_ACCESS_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{
       "name": "WhatsApp",
       "channel": {
         "type": "whatsapp",
         "phone_number": "+5511999999999",
         "provider": "whatsapp_cloud",
         "provider_config": {
           "api_key": "zc_live_xxx",
           "phone_number_id": "<PHONE_NUMBER_ID>",
           "business_account_id": "<WABA_ID>",
           "source": "manual_setup_v2",
           "app_secret": "<CHATWOOT_SIGNING_SECRET>"
         }
       }
     }'
   ```

   `phone_number` é o seu número de WhatsApp no formato E.164. O `app_secret` liga a verificação de assinatura do Chatwoot: um inbox sem ele aceita requisições sem assinatura. `source: manual_setup_v2` impede o Chatwoot de tentar registrar o número na Meta. Não use *Inboxes, Add Inbox, WhatsApp, WhatsApp Cloud*: desde o Chatwoot 4.18 essa tela confere a chave em `graph.facebook.com`, que rejeita uma chave do ZapClaw.
5. Adicione seus agentes na aba *Collaborators* do inbox. Um inbox criado pela API começa sem nenhum.
6. Clique em **Enviar evento de teste** na seção Chatwoot do ZapClaw e envie uma mensagem de WhatsApp para o número, de outro celular. Ela aparece no Chatwoot, e as suas respostas saem pelo ZapClaw.

O Chatwoot respondendo 401 ao ZapClaw? Veja [o guia do 401][cw401]. A referência completa do Chatwoot está na [documentação do ZapClaw][docs-chatwoot] (em inglês); a versão independente desta parte é o [zapclaw/chatwoot-zapclaw][cw-repo].

## 4. n8n

1. Abra `https://N8N_HOST` e crie a conta de proprietário.
2. **Credenciais.** Com o nó do ZapClaw (passo 3), as credenciais são as do próprio nó: *ZapClaw API* (a sua chave de API do ZapClaw) para o nó de ação do ZapClaw e *ZapClaw Webhook Signing Secret* (o segredo de assinatura do webhook nativo) para o ZapClaw Trigger. Uma credencial *Header Auth* chamada `ZapClaw`, com o nome `X-API-Key` e a sua chave de API como valor, só serve para o caminho sem o nó (um nó *Webhook* mais *HTTP Request*).
3. **Instale o nó do ZapClaw.** No n8n, *Settings, Community nodes, Install*, informe `n8n-nodes-zapclaw`. O n8n 3 esconde os nós da comunidade que ele ainda não verificou, então a pilha define `N8N_UNVERIFIED_PACKAGES_ENABLED=true` e o botão Install aparece; ela não embute o nó em nenhuma imagem. Sem o nó, o mesmo fluxo funciona com um nó *Webhook* e um nó *HTTP Request*, como no [guia do n8n][n8n-page], que traz um fluxo para importar.
4. **Gatilho.** Crie um fluxo que comece com o gatilho do ZapClaw (ou um nó *Webhook* em POST) e copie a URL de **produção**, no formato `https://N8N_HOST/webhook/<caminho>`. Publique o fluxo: a URL de teste só funciona enquanto o editor está escutando.
5. No ZapClaw, **Webhook**, seção nativa: cole essa URL, escolha os eventos, salve e guarde o segredo de assinatura. Um nó *Webhook* comum não confere a assinatura, então verifique `X-ZapClaw-Signature` você mesmo, como [a documentação][docs-sig] descreve; o nó do ZapClaw faz isso por você.
6. Clique em **Enviar evento de teste** e mande uma mensagem para o número, de outro celular. A execução aparece na aba *Executions* do n8n.

A pilha define `N8N_WEBHOOK_URL`, `N8N_EDITOR_BASE_URL` e `N8N_PROXY_HOPS=1`, então o n8n mostra a URL pública correta do webhook atrás do seu proxy.

## 5. Typebot e o relay

O Typebot não tem senha. Ele entra por e-mail: um código de login válido por 5 minutos mais um link. Nada funciona até que o `typebot-builder` (e o `typebot-viewer`) tenham `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` e `NEXT_PUBLIC_SMTP_FROM` (por exemplo `Typebot <typebot@example.com>`) e sejam reiniciados com elas (no Docker Compose elas ficam em `extra/typebot.env`; no Easypanel, no ambiente de cada serviço, e depois implante). Um servidor SMTP sem credenciais simplesmente deixa de fora `SMTP_USERNAME` e `SMTP_PASSWORD`. Não defina `SMTP_AUTH_DISABLED=true` achando que significa "SMTP sem autenticação": isso desliga por completo o login por e-mail do Typebot.

Para um teste rápido sem provedor SMTP, use o Mailpit: rode a imagem `axllent/mailpit:v1.29` junto do Typebot, sem domínio público (no Easypanel, um serviço App chamado `mailpit`). No `typebot-builder` e no `typebot-viewer` defina `SMTP_HOST` com o host do Mailpit (no Easypanel, `$(PROJECT_NAME)_mailpit`), `SMTP_PORT=1025` e `NEXT_PUBLIC_SMTP_FROM`, sem `SMTP_USERNAME` nem `SMTP_PASSWORD`, e reinicie os dois. Peça o código na página de login do Typebot e rode isto dentro do contêiner do Mailpit (no Easypanel, o Console do serviço, Sh):

```sh
wget -qO- http://localhost:8025/view/latest.txt | grep -oE '^[0-9]{4,8}'
```

Ele imprime o código de 6 dígitos; digite na página de login em até 5 minutos. Em produção, troque o Mailpit por um servidor SMTP de verdade e remova-o.

1. Abra `https://TYPEBOT_BUILDER_HOST`, entre (com o servidor de e-mail ou o provedor OAuth de `extra/typebot.env`) e monte um bot, ou importe o exemplo: *Create a typebot*, *Import a file*, escolha [`extra/typebot-example-bot.json`](extra/typebot-example-bot.json). Comece o fluxo por texto: balões de texto, entradas de texto e blocos Buttons.
2. **Publique** o bot e copie o ID público na aba *Share*: é a parte depois do endereço do viewer (por exemplo `stack-test-bot-abc1234`).
3. No `.env`, defina:
   - `ZAPCLAW_API_KEY`: uma chave de API do ZapClaw criada para o relay.
   - `ZAPCLAW_WEBHOOK_SECRET`: o segredo de assinatura do webhook **nativo**.
   - `TYPEBOT_PUBLIC_ID`: o ID público do passo 2.
   - `TYPEBOT_API` fica no padrão, `http://typebot-viewer:3000/api`, que alcança o viewer desta pilha pela rede do Docker. Para um Typebot em outro lugar, use o endereço do viewer dele seguido de `/api`.
4. Inicie o relay: `docker compose --profile typebot-relay up -d`. A imagem `ghcr.io/zapclaw/typebot-relay:1.0.1` está publicada e é pública (linux/amd64 e linux/arm64); o código dela está em [`relay/`](relay/).
5. Dê ao relay um hostname HTTPS público pelo seu proxy (porta `8787`) e cole esse endereço em **Webhook**, seção nativa, no ZapClaw. Isso substitui o n8n como consumidor nativo; veja [Quem recebe o quê](#quem-recebe-o-quê) para rodar os dois.
6. Clique em **Enviar evento de teste** (o relay responde 200 e não inicia nada) e mande uma mensagem para o número, de outro celular: o bot responde.

Crie variáveis chamadas `name` e `phone` no bot e o relay as preenche com o nome e o número de WhatsApp do contato na primeira mensagem. O relay guarda as sessões na memória, então reiniciá-lo recomeça todas as conversas. Os blocos Webhook do Typebot não são necessários para nada disso (precisariam de `WEBHOOK_RELAY_SECRET` e PartyKit, que esta pilha não roda). O relay responde só mensagens de texto: um bloco Buttons do Typebot chega ao WhatsApp como uma lista numerada, e a pessoa pode responder com o número ou com o rótulo. Mais sobre o relay: [o guia do Typebot][tb-page].

## Proxy reverso

Qualquer proxy que encaminhe um hostname público para estas portas de loopback serve:

| Hostname | Porta | Observações |
|---|---|---|
| `CHATWOOT_HOST` | `3000` | |
| `N8N_HOST` | `5678` | O upgrade para WebSocket precisa passar (Caddy e Traefik fazem por padrão) |
| `TYPEBOT_BUILDER_HOST` | `8080` | |
| `TYPEBOT_VIEWER_HOST` | `8081` | Desligue o buffer de resposta para as respostas chegarem em fluxo |
| hostname do relay | `8787` | Só com o relay |

Um Caddyfile:

```
chatwoot.example.com {
	reverse_proxy 127.0.0.1:3000
}
n8n.example.com {
	reverse_proxy 127.0.0.1:5678
}
typebot.example.com {
	reverse_proxy 127.0.0.1:8080
}
bot.example.com {
	reverse_proxy 127.0.0.1:8081 {
		flush_interval -1
	}
}
relay.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

Se o proxy roda em outra máquina, defina `BIND_ADDRESS=0.0.0.0` no `.env` e feche as portas no firewall para que só essa máquina chegue a elas.

## Easypanel

O Easypanel tem proxy próprio, então o arquivo Compose não é usado lá. [`easypanel/`](easypanel/README.md) traz o que dá para importar hoje:

```sh
node easypanel/make-schema.mjs > schema.json
```

No Easypanel, abra o projeto, depois *Modelos, Personalizado, Criar a partir do Esquema* (em inglês: *Templates, Custom, Create from Schema*) e cole o JSON. Ele cria Chatwoot, Sidekiq, n8n e o executor dele, builder e viewer do Typebot, os bancos e o relay, com segredos novos e `WHATSAPP_CLOUD_BASE_URL` definido. A mesma pilha no formato do catálogo de templates do Easypanel está em `easypanel/catalog`. A importação foi testada no Easypanel 2.38.1 em 2026-12-08 (doze serviços, os serviços de aplicação implantados): [detalhes](easypanel/README.md#testing-in-a-real-easypanel).

## Atualizações e backups

- Troque a tag de uma imagem de propósito, leia antes as notas de versão do produto e rode `docker compose pull && docker compose up -d`. Cada produto migra o banco ao iniciar, e uma migração não se desfaz sem backup.
- Faça backup dos volumes nomeados: `chatwoot-db-data`, `n8n-db-data`, `typebot-db-data`, `chatwoot-storage` e `n8n-data` (guarda a cópia da chave de criptografia do n8n), além do seu `.env`.
- O Compose coloca o nome do projeto na frente dos volumes, `whatsapp-official-stack`.

## Verificações deste repositório

```sh
node test/check-stack.mjs                                  # renderiza o compose e confere versões fixas, portas, health checks e variáveis
docker build -t ghcr.io/zapclaw/typebot-relay:1.0.1 relay
node test/e2e-relay.mjs                                    # webhook assinado entra, a resposta chega a um ZapClaw falso, com um Typebot falso
```

## Algo não funciona?

Leia o [`SECURITY.md`](SECURITY.md) antes de abrir uma issue: issues são públicas, então nunca cole uma chave de API, um segredo de assinatura, o seu `.env` ou um telefone real. Dúvidas sobre conta, plano e número vão para o [suporte do ZapClaw](https://app.zapclaw.app/support/new).

## Licença

MIT. Veja [LICENSE](LICENSE).

Este repositório é mantido pelo ZapClaw e não é afiliado nem endossado por Chatwoot, n8n, Typebot, Easypanel ou Meta. Esses nomes identificam os softwares a que esta configuração se destina. WhatsApp é marca da Meta Platforms, Inc.

[home]: https://zapclaw.app/pt/?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[register]: https://app.zapclaw.app/register?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[pricing]: https://zapclaw.app/pt/pricing.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[req]: https://zapclaw.app/pt/coexistence-requirements.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[cw-page]: https://zapclaw.app/pt/chatwoot-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[cw401]: https://zapclaw.app/pt/chatwoot-whatsapp-webhook-401.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[n8n-page]: https://zapclaw.app/pt/n8n-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[tb-page]: https://zapclaw.app/pt/typebot-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[docs-chatwoot]: https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack#chatwoot
[docs-sig]: https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack#webhook-signature
[cw-repo]: https://github.com/zapclaw/chatwoot-zapclaw
[tb-msg]: https://docs.typebot.com/guides/external-messaging-apps
