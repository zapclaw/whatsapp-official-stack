# Changelog

All notable changes to this repository are listed here. The format follows Keep a Changelog and the project follows semantic versioning.

## 1.0.1 (2026-12-08)

- Relay image 1.0.1: the same relay code on the current `node:26-alpine` base image, which carries its security fixes. Every file now pins `ghcr.io/zapclaw/typebot-relay:1.0.1`, the first version the release workflow builds, for linux/amd64 and linux/arm64.
- CI removes the Compose `.env` it generates before the static checks, which refuse one.
- Dependabot leaves major image versions out (a database major needs a dump and restore) and moves paired images together: n8n with its runner, the Typebot builder with its viewer.

## 1.0.0 (2026-12-08)

First release.

- `docker-compose.yml` with Chatwoot (web, Sidekiq, PostgreSQL with pgvector, Redis), n8n (with a runner and its own PostgreSQL), Typebot (builder, viewer, PostgreSQL, Redis) and an optional Typebot relay. Every image is pinned to a version tag, with named volumes, health checks and restart policies.
- Chatwoot sends and reads WhatsApp through ZapClaw with `WHATSAPP_CLOUD_BASE_URL`, set on both the web service and Sidekiq.
- The Typebot relay of the ZapClaw guide, unchanged, as the image `ghcr.io/zapclaw/typebot-relay`, with a non root user and a health check.
- `.env.example` with every variable explained and `scripts/init-env.sh` to generate the secrets.
- Easypanel: `easypanel/make-schema.mjs` prints the JSON to import with Create from Schema, and `easypanel/catalog` holds the same stack in the format of the `easypanel-io/templates` catalog, with a screenshot of real content.
- `extra/typebot-example-bot.json`, an example bot to import in Typebot for a first test of the relay.
- README in English, Brazilian Portuguese and Spanish.
- CI: Compose rendering, static checks, a check that every file pins the same relay image, relay image build and an end to end relay test.
- Release workflow: a `v*` tag creates the GitHub release and, when the relay version the files pin is not on GHCR yet, publishes it for linux/amd64 and linux/arm64.
- Tested on Easypanel 2.38.1 with ZapClaw: Chatwoot, n8n with the ZapClaw node and Typebot through the relay each answered a real WhatsApp message.
