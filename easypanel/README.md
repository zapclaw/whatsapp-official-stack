# Easypanel

Two things live here.

| What | Where | For |
|---|---|---|
| The JSON you import in Easypanel today | `make-schema.mjs` prints it | You |
| The same stack in the format of the Easypanel template catalog | `catalog/whatsapp-official-stack/` | A later pull request to [easypanel-io/templates](https://github.com/easypanel-io/templates) |

Both build the same twelve services: `chatwoot`, `chatwoot-sidekiq`, `chatwoot-db`, `chatwoot-redis`, `n8n`, `n8n-runner`, `n8n-db`, `typebot-builder`, `typebot-viewer`, `typebot-db`, `typebot-redis` and `typebot-relay`, with the same pinned images as `docker-compose.yml` and `WHATSAPP_CLOUD_BASE_URL=https://api.zapclaw.app` on Chatwoot and its worker.

## Import it

Easypanel gives every server a free default domain, `<id>.easypanel.host`, with HTTPS, and every service gets `<project>-<service>.<id>.easypanel.host` automatically. You need no DNS to follow this. Putting your own domain on a service needs an Easypanel license.

The import path in Easypanel 2.38: open the project, then *Templates, Custom, Create from Schema* (Portuguese interface: *Modelos, Personalizado, Criar a partir do Esquema*).

1. Print the JSON. It needs Node.js 18 or newer; without Node, run `docker run --rm -v "$PWD":/w -w /w node:26-alpine node easypanel/make-schema.mjs`.

   ```sh
   node easypanel/make-schema.mjs --admin-email you@example.com > schema.json
   ```

   Every run makes new random secrets. The file holds them, so treat it like your `.env` and delete it after the import.
2. In Easypanel, create a project, open it, go to *Templates, Custom, Create from Schema* (*Modelos, Personalizado, Criar a partir do Esquema*) and paste the contents of `schema.json`.
3. Do not worry that the environment editor shows `$(PROJECT_NAME)` and `$(PRIMARY_DOMAIN)` exactly as written: it always does, and Easypanel resolves them when it deploys. To check, open the service, press the Console button (>_), choose Sh and run, for example, `printenv FRONTEND_URL` on `chatwoot`.
4. Typebot has no password and signs in by email, so it needs a mail server: add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` and `NEXT_PUBLIC_SMTP_FROM` to `typebot-builder` and `typebot-viewer` (names and a warning about `SMTP_AUTH_DISABLED` in `extra/typebot.env.example`) and deploy them again. For a quick test without an SMTP provider, add an App service named `mailpit` with the image `axllent/mailpit:v1.29` and no domain, set `SMTP_HOST=$(PROJECT_NAME)_mailpit` and `SMTP_PORT=1025` (no `SMTP_USERNAME` or `SMTP_PASSWORD`) on both Typebot services, deploy them, ask for the code on the sign in page and read it in the `mailpit` service (Console, Sh): `wget -qO- http://localhost:8025/view/latest.txt | grep -oE '^[0-9]{4,8}'`. The code is valid for 5 minutes. Replace Mailpit with a real SMTP server for production. The full steps are in step 5 of the [README](../README.md).
5. Follow steps 2 to 5 of the [README](../README.md), using the hostnames Easypanel gave each service. One ZapClaw API key can serve every tool of the stack; if your plan limits active keys, use one key for all. If you add a custom domain to a service (it needs an Easypanel license), change the address variables that mention the old one: `FRONTEND_URL` of Chatwoot and its Sidekiq, `N8N_WEBHOOK_URL`, `N8N_EDITOR_BASE_URL` and `N8N_HOST` of n8n, `NEXTAUTH_URL` and `NEXT_PUBLIC_VIEWER_URL` of both Typebot services.
6. The relay stays idle until you fill `ZAPCLAW_API_KEY`, `ZAPCLAW_SECRET` (the native webhook's signing secret) and `TYPEBOT_PUBLIC_ID` in its environment and deploy it. To get the ID, import `extra/typebot-example-bot.json` in Typebot (*Create a typebot*, *Import a file*), publish it and copy the ID from the *Share* tab.

The relay image `ghcr.io/zapclaw/typebot-relay:1.0.1` is published and public (linux/amd64 and linux/arm64), so Easypanel pulls it.

## The catalog template

`catalog/whatsapp-official-stack/` holds `meta.yaml`, `index.ts` and `assets/logo.png` in the layout of `templates/<name>/` in easypanel-io/templates. It was checked with that repository's own tooling in a scratch copy:

- `npm run build-templates` generated its `meta.ts` and the template index without errors.
- `tsc --noEmit` over the whole repository passed.
- The output of `generate()` with the default inputs parses with the repository's own `templateSchema` (12 services, unique names, no `latest` tag).
- `prettier --check` passes for `index.ts` and `meta.yaml`.

The catalog no longer takes a screenshot or the `benefits`, `features` and `contributors` fields: on 2026-12-10 Easypanel's maintainer removed them from the pull request (easypanel-io/templates#1765, commit `68e8b04`) as deprecated, and this copy follows his version.

## Testing in a real Easypanel

Tested on Easypanel 2.38.1 on 2026-12-08 (twelve services, the app services deployed). The same day, with ZapClaw, a Chatwoot inbox, an n8n flow with the ZapClaw node and a Typebot bot through the relay each received a real WhatsApp message and answered it. The relay image `ghcr.io/zapclaw/typebot-relay:1.0.1` is published and public. To repeat the test you need:

- An Easypanel server. Its free default domain gives HTTPS and a hostname per service, with no DNS.
- A ZapClaw account with a connected number, to run steps 2 to 5 of the README for real.

What to confirm there: the import accepts the JSON, `$(PROJECT_NAME)`, `$(EASYPANEL_HOST)`, `$(PRIMARY_DOMAIN)` and `$(EASYPANEL_DOMAIN)` resolve at deploy (the editor keeps them as written; use `printenv`), Chatwoot's database is prepared and the web service answers at `/api`, the Sidekiq service shares the storage volume through the bind mount, n8n opens its editor and `/healthz`, and the Typebot builder and viewer start and the viewer answers on its own hostname. Postgres services are assumed to create a database named after the project (the catalog's n8n and Typebot templates rely on the same), which is the first thing to check if a service cannot connect.

When it works, open the pull request: copy `catalog/whatsapp-official-stack` into `templates/` of a fork of easypanel-io/templates, run `npm run build` and `npm run prettier` there, and open it. Acceptance of a template for a vendor's stack is up to the maintainers.
