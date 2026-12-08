# Security policy

## Reporting a vulnerability

If you find a security issue, write to [contato@zapclaw.app](mailto:contato@zapclaw.app) with what you found and how to reproduce it. The same instructions are on https://zapclaw.app/security.html#report.

Please do not access, change or delete data that is not yours, and give us time to fix the issue before you make it public. Do not open a public GitHub issue for a vulnerability.

We look into every report.

## Scope

In scope:

- The Compose file, the environment example and the scripts of this repository.
- The Easypanel import (`easypanel/make-schema.mjs`) and the catalog template in `easypanel/catalog`.
- The relay in `relay/` and the container image `ghcr.io/zapclaw/typebot-relay` built from it.

Chatwoot, n8n and Typebot are separate projects: report their vulnerabilities to them. The ZapClaw REST API, dashboard and website are covered by the same address and the policy on https://zapclaw.app/security.html.

## Secrets

Never paste a real ZapClaw API key (`zc_live_`), a webhook signing secret, the contents of your `.env` file or a real contact's phone number into a report, an issue or a log you share. If you think a key or secret was exposed:

- Revoke the API key in the dashboard at https://app.zapclaw.app/api-keys and create a new one.
- Generate a new signing secret on the Webhook page of the dashboard and update the relay.
- Rotate the other secrets of `.env` too. `N8N_ENCRYPTION_KEY` is the exception to rotate blindly: n8n can no longer read its saved credentials without it, so re-enter them in n8n after changing it.

The relay checks the `X-ZapClaw-Signature` header of every request and answers 401 to anything not signed with your secret. Keep the published ports on `127.0.0.1` behind your reverse proxy, as `.env.example` sets them.
