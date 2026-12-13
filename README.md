# WhatsApp official API stack: Chatwoot, n8n and Typebot

**English** · [Português](README.pt-BR.md) · [Español](README.es.md)

One Docker Compose project that runs **Chatwoot** (shared inbox), **n8n** (automation) and **Typebot** (chatbots) on **WhatsApp's official Cloud API**, with the same number still working in the **WhatsApp Business app** on your phone through WhatsApp Coexistence. [ZapClaw][home] is the gateway in the middle: it connects the number to Meta's official API, so you need no Meta app of your own and nothing unofficial sits behind your bots.

**[Start free][register]** · [Chatwoot guide][cw-page] · [n8n guide][n8n-page] · [Typebot guide][tb-page] · [Pricing][pricing]

```
                         WhatsApp Business app (your phone, same number)
                                          |
                              Meta's official Cloud API
                                          |
                                      ZapClaw
          Chatwoot destination ---------- | ---------- native webhook (custom endpoint)
                    |                                          |
                 Chatwoot                         n8n (default)  or  the Typebot relay
        (sends back through ZapClaw                  |                       |
         with WHATSAPP_CLOUD_BASE_URL)       replies through         Typebot Chat API,
                                             ZapClaw's REST API      replies through ZapClaw
```

## What is in the box

| Service | What it is | Image |
|---|---|---|
| `chatwoot-web`, `chatwoot-sidekiq` | Chatwoot and its background worker | `chatwoot/chatwoot:v4.20.3` |
| `chatwoot-db`, `chatwoot-redis` | PostgreSQL with pgvector, Redis | `pgvector/pgvector:0.8.7-pg16`, `redis:7.4.12-alpine` |
| `n8n`, `n8n-runner`, `n8n-db` | n8n, its Code node runner and its own PostgreSQL | `docker.n8n.io/n8nio/n8n:3.4.3`, `n8nio/runners:3.4.3`, `postgres:16.16-alpine` |
| `typebot-builder`, `typebot-viewer` | Typebot's editor and the app where people talk to your bots | `baptistearno/typebot-builder:3.19.1`, `baptistearno/typebot-viewer:3.19.1` |
| `typebot-db`, `typebot-redis` | PostgreSQL, Redis | `postgres:16.16-alpine`, `redis:7.4.12-alpine` |
| `typebot-relay` (optional) | Connects ZapClaw's webhook to Typebot's Chat API ([the code](relay/relay.mjs)) | `ghcr.io/zapclaw/typebot-relay:1.0.1` |

Every image is pinned to a version tag, every volume is named, and nothing is published to the internet: the web services listen on `127.0.0.1` and your reverse proxy puts HTTPS in front of them.

Use it for business conversations: people who opted in, replies inside the 24 hour customer service window, and approved templates to start a conversation outside it. It is not for bulk messaging to people who did not ask.

## Which service receives what

A ZapClaw client has one **Chatwoot** destination and one **native webhook** (custom endpoint), and each takes one URL. That sets the wiring.

| ZapClaw setting | Goes to | Why |
|---|---|---|
| Chatwoot destination | Chatwoot | ZapClaw posts Meta's own payload, which Chatwoot's WhatsApp Cloud channel reads as is. Chatwoot sends back through ZapClaw because of `WHATSAPP_CLOUD_BASE_URL`. |
| Native webhook | **n8n by default** | See below. |

**Why n8n is the default for the native webhook.** The relay answers every incoming text with the bot. Switching it on while your team answers in Chatwoot would have the bot talk over your people on every message. n8n lets you decide per message (a keyword, a time of day, a new contact) and can hand a conversation to Typebot only when you want. The relay is optional and sits behind the `typebot-relay` Compose profile until you start it.

**Typebot instead of n8n.** Put the relay's address in the native webhook (step 5) and n8n stops receiving inbound events. n8n can still send messages through ZapClaw's REST API.

**Both at once.** The native webhook takes one URL, so pick one of these:

- A second ZapClaw client (agencies manage several clients under one account) with its own number: one client's webhook goes to n8n, the other's to the relay.
- n8n receives the event and passes it on. n8n calls Typebot's Chat API itself, the way [Typebot's guide for messaging apps][tb-msg] describes, or it forwards the original request to the relay with the `X-ZapClaw-Signature` header unchanged. The relay verifies the signature over the exact bytes of the body, so n8n must forward those bytes untouched (the Webhook node's *Raw Body* option keeps them). This forwarding was not tested in this repository.

## Before you start

- A server with Docker Engine and Docker Compose 2.24 or newer, and room for all of it: Chatwoot is the heavy part (Rails and Sidekiq). Run `docker stats` after the first start to size the machine.
- Four public hostnames pointing at the server (five with the relay), for example `chatwoot.example.com`, `n8n.example.com`, `typebot.example.com` and `bot.example.com`. Typebot's builder and viewer must have different hostnames. ZapClaw delivers webhooks only to public HTTPS addresses.
- A reverse proxy that you bring (Caddy, Traefik, Nginx, or the proxy of your platform). See [Reverse proxy](#reverse-proxy).
- A WhatsApp Business app number that meets [Coexistence's requirements][req]. You do not need a company tax ID to connect.
- An SMTP server or an OAuth login for Typebot, which has no other way to sign in.

## 1. Start the stack

```sh
git clone https://github.com/zapclaw/whatsapp-official-stack.git
cd whatsapp-official-stack
sh scripts/init-env.sh        # creates .env and fills every secret with openssl
```

Open `.env` and set the four hostnames and `TYPEBOT_ADMIN_EMAIL`. Every variable is explained in [`.env.example`](.env.example), with the command that generates each secret. Back up `N8N_ENCRYPTION_KEY`: without it n8n cannot read its saved credentials.

For Typebot's sign in, copy the example and fill in the mail server or the OAuth provider, deleting the lines you do not use (Typebot refuses to start with an empty value):

```sh
cp extra/typebot.env.example extra/typebot.env
```

Start it and wait for the health checks:

```sh
docker compose up -d
docker compose ps
```

The first start takes a few minutes: Chatwoot prepares its database, and the Typebot builder migrates its own. Then put your reverse proxy in front of the five ports and open the hostnames over HTTPS.

## 2. ZapClaw: the account, the number and the keys

1. **[Create a ZapClaw account][register]** (free trial of 2,000 messages sent and received, once, with no card and no deadline) and connect your number through Embedded Signup, from the dashboard. The number stays in the WhatsApp Business app.
2. Under **API Keys**, create one key for each integration (Chatwoot, n8n, the relay) so a leaked or retired one can be revoked alone. A key is shown once: copy it when you create it. One key can also serve every tool of the stack, since they belong to the same account; if your plan limits the number of active keys, use one key for all of them.
3. The **Webhook** page has the Chatwoot destination, the native webhook and a *Send test event* button. Steps 3 to 5 fill them in.

What each ZapClaw setting is:

| Setting | What it is | Where it goes |
|---|---|---|
| API key (`zc_live_...`) | Authorizes calls to `https://api.zapclaw.app`, sent as `X-API-Key` | The Chatwoot inbox, the n8n credential, `ZAPCLAW_API_KEY` of the relay |
| Chatwoot URL | The base address of your Chatwoot. ZapClaw adds `/webhooks/whatsapp/<phone_number_id>` itself | `https://CHATWOOT_HOST` |
| Chatwoot signing secret | Signs what ZapClaw posts to Chatwoot (`X-Hub-Signature-256`). Separate from the native one | The inbox's `app_secret` |
| Webhook URL (native) | Where ZapClaw posts its own JSON events | n8n's webhook URL, or the relay's address |
| Webhook signing secret (native) | Signs each event (`X-ZapClaw-Signature`, HMAC-SHA256 of the raw body) | Checked by n8n, or `ZAPCLAW_WEBHOOK_SECRET` of the relay |
| Events | Which events the native webhook receives: `message.received`, `message.status`, `message.echo` | Pick what your flow needs |

## 3. Chatwoot

The compose file already sets `WHATSAPP_CLOUD_BASE_URL=https://api.zapclaw.app` on `chatwoot-web` **and** `chatwoot-sidekiq`. Replies are sent by Sidekiq, so a worker without it would keep calling Meta. Check both:

```sh
docker compose exec chatwoot-web printenv WHATSAPP_CLOUD_BASE_URL
docker compose exec chatwoot-sidekiq printenv WHATSAPP_CLOUD_BASE_URL
```

1. Open `https://CHATWOOT_HOST/installation/onboarding` and create the administrator account.
2. In ZapClaw, **Webhook**, Chatwoot section: set the URL to `https://CHATWOOT_HOST` and save. ZapClaw shows the Chatwoot signing secret and, for each connected number, the inbox command of step 4 with your values filled in.
3. In Chatwoot, copy your *Access Token* from *Profile Settings*. Your account ID is the number after `/app/accounts/` in the address bar.
4. Create the inbox through Chatwoot's API, once per number:

   ```sh
   curl -X POST "https://CHATWOOT_HOST/api/v1/accounts/<ACCOUNT_ID>/inboxes" \
     -H "api_access_token: <CHATWOOT_ACCESS_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{
       "name": "WhatsApp",
       "channel": {
         "type": "whatsapp",
         "phone_number": "+15551617409",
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

   `phone_number` is your WhatsApp number in E.164 format. `app_secret` turns on Chatwoot's signature check: an inbox without it accepts unsigned requests. `source: manual_setup_v2` stops Chatwoot from trying to register the number at Meta. Do not use *Inboxes, Add Inbox, WhatsApp, WhatsApp Cloud*: since Chatwoot 4.18 that screen checks the key at `graph.facebook.com`, which rejects a ZapClaw key.
5. Add your agents in the inbox's *Collaborators* tab. An inbox created through the API starts with none.
6. Press **Send test event** in ZapClaw's Chatwoot section, then send a WhatsApp message to the number from another phone. It shows up in Chatwoot, and your replies go out through ZapClaw.

Chatwoot answering 401 to ZapClaw? See [the 401 guide][cw401]. The full Chatwoot reference is in [ZapClaw's docs][docs-chatwoot]; the standalone version of this part is [zapclaw/chatwoot-zapclaw][cw-repo].

## 4. n8n

1. Open `https://N8N_HOST` and create the owner account.
2. **Credentials.** With the ZapClaw node (step 3), the credentials are the node's own: *ZapClaw API* (your ZapClaw API key) for the ZapClaw action node and *ZapClaw Webhook Signing Secret* (the native webhook's signing secret) for the ZapClaw Trigger. A *Header Auth* credential named `ZapClaw`, with the name `X-API-Key` and your API key as the value, is only for the path without the node (a *Webhook* node plus *HTTP Request*).
3. **Install the ZapClaw node.** In n8n, *Settings, Community nodes, Install*, enter `n8n-nodes-zapclaw`. n8n 3 hides community nodes it has not verified, so the stack sets `N8N_UNVERIFIED_PACKAGES_ENABLED=true` and the Install button shows; it does not bake the node into an image. Without the node, the same flow works with a *Webhook* node and an *HTTP Request* node, as in [the n8n guide][n8n-page], which has a flow you can import.
4. **Trigger.** Create a workflow that starts with the ZapClaw trigger (or a *Webhook* node set to POST) and copy its **production** URL. It looks like `https://N8N_HOST/webhook/<path>`. Publish the workflow: the test URL works only while the editor listens.
5. In ZapClaw, **Webhook**, native section: paste that URL, choose the events, save, and keep the signing secret. A plain *Webhook* node does not check the signature, so verify `X-ZapClaw-Signature` yourself as [the docs][docs-sig] describe; the ZapClaw node does it for you.
6. Press **Send test event**, then message the number from another phone. The execution shows up in n8n's *Executions* tab.

The stack sets `N8N_WEBHOOK_URL`, `N8N_EDITOR_BASE_URL` and `N8N_PROXY_HOPS=1`, so n8n shows the correct public webhook URL behind your proxy.

## 5. Typebot and the relay

Typebot has no password. It signs you in by email: a login code valid for 5 minutes plus a link. Nothing works until `typebot-builder` (and `typebot-viewer`) have `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` and `NEXT_PUBLIC_SMTP_FROM` (for example `Typebot <typebot@example.com>`) and restart with them (with Docker Compose they go in `extra/typebot.env`; on Easypanel, in each service's environment, then deploy). An SMTP server without credentials just leaves `SMTP_USERNAME` and `SMTP_PASSWORD` out. Do not set `SMTP_AUTH_DISABLED=true` to mean "SMTP without auth": it turns Typebot's email sign in off entirely.

For a quick test without an SMTP provider, use Mailpit: run the image `axllent/mailpit:v1.29` next to Typebot with no public domain (on Easypanel, an App service named `mailpit`). On `typebot-builder` and `typebot-viewer` set `SMTP_HOST` to the Mailpit host (on Easypanel, `$(PROJECT_NAME)_mailpit`), `SMTP_PORT=1025` and `NEXT_PUBLIC_SMTP_FROM`, with no `SMTP_USERNAME` or `SMTP_PASSWORD`, and restart both. Ask for the code on Typebot's sign in page, then run this inside the Mailpit container (on Easypanel, the service's Console, Sh):

```sh
wget -qO- http://localhost:8025/view/latest.txt | grep -oE '^[0-9]{4,8}'
```

It prints the 6 digit code; type it on the sign in page within 5 minutes. Replace Mailpit with a real SMTP server for production, and remove it.

1. Open `https://TYPEBOT_BUILDER_HOST`, sign in (with the mail server or OAuth provider of `extra/typebot.env`) and build a bot, or import the example: *Create a typebot*, *Import a file*, choose [`extra/typebot-example-bot.json`](extra/typebot-example-bot.json). Keep the flow text first: text bubbles, text inputs and Buttons blocks.
2. **Publish** the bot and copy its public ID from the *Share* tab: it is the part after the viewer address (for example `stack-test-bot-abc1234`).
3. In `.env`, set:
   - `ZAPCLAW_API_KEY`: a ZapClaw API key made for the relay.
   - `ZAPCLAW_WEBHOOK_SECRET`: the signing secret of the **native** webhook.
   - `TYPEBOT_PUBLIC_ID`: the public ID of step 2.
   - `TYPEBOT_API` stays at its default, `http://typebot-viewer:3000/api`, which reaches this stack's viewer over Docker's network. For a Typebot elsewhere, use the address of its viewer followed by `/api`.
4. Start the relay: `docker compose --profile typebot-relay up -d`. The image `ghcr.io/zapclaw/typebot-relay:1.0.1` is published and public (linux/amd64 and linux/arm64); its source is in [`relay/`](relay/).
5. Give the relay a public HTTPS hostname through your proxy (port `8787`), and paste that address in ZapClaw's **Webhook**, native section. This replaces n8n as the native consumer; see [Which service receives what](#which-service-receives-what) for running both.
6. Press **Send test event** (the relay answers 200 and starts nothing), then message your number from another phone: the bot answers.

Create variables named `name` and `phone` in the bot and the relay fills them with the contact's WhatsApp name and number on the first message. The relay keeps sessions in memory, so restarting it starts every conversation over. Typebot's own Webhook blocks are not needed for any of this (they would need `WEBHOOK_RELAY_SECRET` and PartyKit, which this stack does not run). The relay answers text messages only: a Typebot Buttons block reaches WhatsApp as a numbered list, and the person may answer with the number or the label. More on the relay: [the Typebot guide][tb-page].

## Reverse proxy

Any proxy that forwards a public hostname to these loopback ports works:

| Hostname | Port | Notes |
|---|---|---|
| `CHATWOOT_HOST` | `3000` | |
| `N8N_HOST` | `5678` | WebSocket upgrade must pass (Caddy and Traefik do it by default) |
| `TYPEBOT_BUILDER_HOST` | `8080` | |
| `TYPEBOT_VIEWER_HOST` | `8081` | Turn off response buffering so replies stream |
| relay hostname | `8787` | Only with the relay |

A Caddyfile:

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

If the proxy runs on another machine, set `BIND_ADDRESS=0.0.0.0` in `.env` and firewall the ports so only that machine reaches them.

## Easypanel

Easypanel has its own proxy, so the Compose file is not used there. [`easypanel/`](easypanel/README.md) has what you can import today:

```sh
node easypanel/make-schema.mjs > schema.json
```

In Easypanel, open the project, then *Templates, Custom, Create from Schema*, and paste the JSON. It creates Chatwoot, Sidekiq, n8n and its runner, Typebot's builder and viewer, their databases and the relay, with fresh secrets and `WHATSAPP_CLOUD_BASE_URL` set. The same stack in the format of the Easypanel template catalog is in `easypanel/catalog`. The import was tested on Easypanel 2.38.1 on 2026-12-08 (twelve services, the app services deployed): [details](easypanel/README.md#testing-in-a-real-easypanel).

## Upgrading and backups

- Change an image tag on purpose, read that product's release notes first, then `docker compose pull && docker compose up -d`. Each product migrates its database on start, and a migration cannot be undone without a backup.
- Back up the named volumes: `chatwoot-db-data`, `n8n-db-data`, `typebot-db-data`, `chatwoot-storage` and `n8n-data` (it holds n8n's own copy of the encryption key), plus your `.env`.
- Compose prefixes volume names with the project name, `whatsapp-official-stack`.

## Checks in this repository

```sh
node test/check-stack.mjs                                  # renders the compose file, checks pins, ports, health checks, variables
docker build -t ghcr.io/zapclaw/typebot-relay:1.0.1 relay
node test/e2e-relay.mjs                                    # signed webhook in, reply reaches a fake ZapClaw, fake Typebot
```

## Something not working?

Read [`SECURITY.md`](SECURITY.md) before opening an issue: issues are public, so never paste an API key, a signing secret, your `.env` or a real phone number. Account, plan and number questions go to [ZapClaw support](https://app.zapclaw.app/support/new).

## License

MIT. See [LICENSE](LICENSE).

This repository is maintained by ZapClaw and is not affiliated with or endorsed by Chatwoot, n8n, Typebot, Easypanel or Meta. Those names identify the software this setup is for. WhatsApp is a trademark of Meta Platforms, Inc.

[home]: https://zapclaw.app/?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[register]: https://app.zapclaw.app/register?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[pricing]: https://zapclaw.app/pricing.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[req]: https://zapclaw.app/coexistence-requirements.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[cw-page]: https://zapclaw.app/chatwoot-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[cw401]: https://zapclaw.app/chatwoot-whatsapp-webhook-401.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[n8n-page]: https://zapclaw.app/n8n-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[tb-page]: https://zapclaw.app/typebot-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[docs-chatwoot]: https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack#chatwoot
[docs-sig]: https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack#webhook-signature
[cw-repo]: https://github.com/zapclaw/chatwoot-zapclaw
[tb-msg]: https://docs.typebot.com/guides/external-messaging-apps
