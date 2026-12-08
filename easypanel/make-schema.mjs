#!/usr/bin/env node
// Prints the JSON that Easypanel imports (Templates, Create from Schema) to
// create the whole stack in one project, with fresh random secrets.
//
//   node easypanel/make-schema.mjs > schema.json
//   node easypanel/make-schema.mjs --project mystack --host panel.example.com > schema.json
//
// Without options the output keeps Easypanel's own variables ($(PROJECT_NAME),
// $(EASYPANEL_HOST), $(PRIMARY_DOMAIN), $(EASYPANEL_DOMAIN)), the same ones the
// templates of the Easypanel catalog use. With --project and --host it writes
// every address out, in case your Easypanel shows the variables unresolved.
//
// Nothing here talks to the network. Run it again for a new set of secrets.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const IMAGES = {
  chatwoot: 'chatwoot/chatwoot:v4.20.3',
  chatwootDb: 'pgvector/pgvector:0.8.7-pg16',
  redis: 'redis:7.4.12-alpine',
  postgres: 'postgres:16.16-alpine',
  n8n: 'docker.n8n.io/n8nio/n8n:3.4.3',
  n8nRunner: 'n8nio/runners:3.4.3',
  typebotBuilder: 'baptistearno/typebot-builder:3.19.1',
  typebotViewer: 'baptistearno/typebot-viewer:3.19.1',
  relay: 'ghcr.io/zapclaw/typebot-relay:1.0.1',
};

const hex = (bytes) => randomBytes(bytes).toString('hex');
const encryptionSecret = () => randomBytes(24).toString('base64url'); // exactly 32 characters

export function buildSchema({ adminEmail = 'admin@example.com' } = {}) {
  const s = {
    chatwootKey: hex(64),
    chatwootDb: hex(24),
    chatwootRedis: hex(24),
    n8nKey: hex(32),
    n8nDb: hex(24),
    runnerToken: hex(32),
    typebotDb: hex(24),
    typebotRedis: hex(24),
    typebotSecret: encryptionSecret(),
  };
  const P = '$(PROJECT_NAME)';
  const H = '$(EASYPANEL_HOST)';
  const own = (name) => `https://${P}-${name}.${H}`; // the generated address of a service

  const chatwootEnv = (frontendUrl) =>
    [
      `FRONTEND_URL=${frontendUrl}`,
      `SECRET_KEY_BASE=${s.chatwootKey}`,
      `FORCE_SSL=false`,
      `ENABLE_ACCOUNT_SIGNUP=false`,
      `REDIS_URL=redis://default@${P}_chatwoot-redis:6379`,
      `REDIS_PASSWORD=${s.chatwootRedis}`,
      `REDIS_OPENSSL_VERIFY_MODE=none`,
      `POSTGRES_DATABASE=${P}`,
      `POSTGRES_HOST=${P}_chatwoot-db`,
      `POSTGRES_USERNAME=postgres`,
      `POSTGRES_PASSWORD=${s.chatwootDb}`,
      `RAILS_MAX_THREADS=5`,
      `NODE_ENV=production`,
      `RAILS_ENV=production`,
      `INSTALLATION_ENV=docker`,
      `TRUSTED_PROXIES=*`,
      // The ZapClaw part: Chatwoot talks to ZapClaw instead of graph.facebook.com.
      `WHATSAPP_CLOUD_BASE_URL=https://api.zapclaw.app`,
    ].join('\n');

  const typebotEnv = [
    `DATABASE_URL=postgresql://postgres:${s.typebotDb}@${P}_typebot-db:5432/${P}`,
    `ENCRYPTION_SECRET=${s.typebotSecret}`,
    `NEXTAUTH_URL=${own('typebot-builder')}`,
    `NEXT_PUBLIC_VIEWER_URL=${own('typebot-viewer')}`,
    `ADMIN_EMAIL=${adminEmail}`,
    `REDIS_URL=redis://default:${s.typebotRedis}@${P}_typebot-redis:6379`,
    `HOSTNAME=0.0.0.0`,
  ].join('\n');

  const app = (serviceName, image, extra) => ({
    type: 'app',
    data: { serviceName, source: { type: 'image', image }, ...extra },
  });

  return {
    services: [
      // Chatwoot
      { type: 'postgres', data: { serviceName: 'chatwoot-db', image: IMAGES.chatwootDb, password: s.chatwootDb } },
      { type: 'redis', data: { serviceName: 'chatwoot-redis', image: IMAGES.redis, password: s.chatwootRedis } },
      app('chatwoot', IMAGES.chatwoot, {
        env: chatwootEnv('https://$(PRIMARY_DOMAIN)'),
        domains: [{ host: '$(EASYPANEL_DOMAIN)', port: 3000 }],
        deploy: { command: 'bundle exec rails db:chatwoot_prepare && bundle exec rails s -p 3000 -b 0.0.0.0' },
        mounts: [{ type: 'volume', name: 'storage', mountPath: '/app/storage' }],
      }),
      app('chatwoot-sidekiq', IMAGES.chatwoot, {
        env: chatwootEnv(own('chatwoot')),
        deploy: { command: 'bundle exec sidekiq -C config/sidekiq.yml' },
        mounts: [
          {
            type: 'bind',
            hostPath: `/etc/easypanel/projects/${P}/chatwoot/volumes/storage`,
            mountPath: '/app/storage',
          },
        ],
      }),
      // n8n
      { type: 'postgres', data: { serviceName: 'n8n-db', image: IMAGES.postgres, password: s.n8nDb } },
      app('n8n', IMAGES.n8n, {
        env: [
          `DB_TYPE=postgresdb`,
          `DB_POSTGRESDB_HOST=${P}_n8n-db`,
          `DB_POSTGRESDB_PORT=5432`,
          `DB_POSTGRESDB_DATABASE=${P}`,
          `DB_POSTGRESDB_USER=postgres`,
          `DB_POSTGRESDB_PASSWORD=${s.n8nDb}`,
          `N8N_ENCRYPTION_KEY=${s.n8nKey}`,
          `N8N_RUNNERS_MODE=external`,
          `N8N_RUNNERS_AUTH_TOKEN=${s.runnerToken}`,
          `N8N_RUNNERS_BROKER_LISTEN_ADDRESS=0.0.0.0`,
          `N8N_UNVERIFIED_PACKAGES_ENABLED=true`,
          `N8N_WEBHOOK_URL=https://$(PRIMARY_DOMAIN)/`,
          `N8N_EDITOR_BASE_URL=https://$(PRIMARY_DOMAIN)`,
          `N8N_HOST=$(PRIMARY_DOMAIN)`,
          `N8N_PROTOCOL=https`,
          `N8N_PROXY_HOPS=1`,
          `N8N_DIAGNOSTICS_ENABLED=false`,
          `EXECUTIONS_DATA_PRUNE=true`,
        ].join('\n'),
        domains: [{ host: '$(EASYPANEL_DOMAIN)', port: 5678 }],
        mounts: [{ type: 'volume', name: 'data', mountPath: '/home/node/.n8n' }],
      }),
      app('n8n-runner', IMAGES.n8nRunner, {
        env: [`N8N_RUNNERS_AUTH_TOKEN=${s.runnerToken}`, `N8N_RUNNERS_TASK_BROKER_URI=http://${P}_n8n:5679`].join('\n'),
      }),
      // Typebot
      { type: 'postgres', data: { serviceName: 'typebot-db', image: IMAGES.postgres, password: s.typebotDb } },
      { type: 'redis', data: { serviceName: 'typebot-redis', image: IMAGES.redis, password: s.typebotRedis } },
      app('typebot-builder', IMAGES.typebotBuilder, {
        env: typebotEnv,
        domains: [{ host: '$(EASYPANEL_DOMAIN)', port: 3000 }],
      }),
      app('typebot-viewer', IMAGES.typebotViewer, {
        env: typebotEnv,
        domains: [{ host: '$(EASYPANEL_DOMAIN)', port: 3000 }],
      }),
      // Relay: fill the three empty values after the setup of the README, then deploy.
      app('typebot-relay', IMAGES.relay, {
        env: [
          `ZAPCLAW_API_KEY=`,
          `ZAPCLAW_SECRET=`,
          `TYPEBOT_PUBLIC_ID=`,
          `TYPEBOT_API=http://${P}_typebot-viewer:3000/api`,
        ].join('\n'),
        domains: [{ host: '$(EASYPANEL_DOMAIN)', port: 8787 }],
      }),
    ],
  };
}

function resolveVariables(json, project, host) {
  const parsed = JSON.parse(json);
  for (const svc of parsed.services) {
    // A service's own domain is the generated address of that service.
    const own = `${project}-${svc.data.serviceName}.${host}`;
    Object.assign(
      svc,
      JSON.parse(JSON.stringify(svc).replaceAll('$(PRIMARY_DOMAIN)', own).replaceAll('$(EASYPANEL_DOMAIN)', own)),
    );
  }
  const out = JSON.stringify(parsed).replaceAll('$(PROJECT_NAME)', project).replaceAll('$(EASYPANEL_HOST)', host);
  return JSON.stringify(JSON.parse(out), null, 2);
}

function main(argv) {
  const opt = (name) => {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
  };
  const project = opt('--project');
  const host = opt('--host');
  const adminEmail = opt('--admin-email');
  if (Boolean(project) !== Boolean(host)) {
    console.error('Use --project and --host together, or neither.');
    process.exit(1);
  }
  const json = JSON.stringify(buildSchema({ adminEmail }), null, 2);
  process.stdout.write((project ? resolveVariables(json, project, host) : json) + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
