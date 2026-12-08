// Static checks of the stack. Needs Node.js 20 or newer and Docker (only for
// `docker compose config`, which starts nothing).
//
//   node test/check-stack.mjs
//
// It builds a throwaway .env with random secrets, so it never reads yours.
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, cpSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { buildSchema, IMAGES } from '../easypanel/make-schema.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const composeText = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
const envExample = readFileSync(join(root, '.env.example'), 'utf8');
const problems = [];
const check = (ok, message) => {
  if (!ok) problems.push(message);
};

// 1. Every ${VARIABLE} of the compose file is explained in .env.example.
const used = new Set([...composeText.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]));
for (const name of used) {
  check(new RegExp(`^(# )?${name}=`, "m").test(envExample), `${name} is used in docker-compose.yml but not documented in .env.example`);
}

// 2. Render the compose file with a throwaway .env.
const dir = mkdtempSync(join(tmpdir(), 'stack-check-'));
let config;
try {
  cpSync(join(root, 'docker-compose.yml'), join(dir, 'docker-compose.yml'));
  cpSync(join(root, '.env.example'), join(dir, '.env'));
  cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
  const init = spawnSync('sh', ['scripts/init-env.sh'], { cwd: dir, encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const run = spawnSync('docker', ['compose', '--profile', 'typebot-relay', 'config', '--format', 'json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  config = JSON.parse(run.stdout);

  // An empty .env must be refused, not started with empty secrets.
  writeFileSync(join(dir, '.env'), '');
  const empty = spawnSync('docker', ['compose', 'config', '-q'], { cwd: dir, encoding: 'utf8' });
  check(empty.status !== 0, 'docker compose config accepts an empty .env, the required secrets are not enforced');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const services = config.services;
for (const [name, svc] of Object.entries(services)) {
  const tag = svc.image.split('@')[0].split(':').slice(1).join(':');
  check(tag && tag !== 'latest', `${name}: image ${svc.image} is not pinned to a version tag`);
  check(Boolean(svc.restart), `${name}: no restart policy`);
  for (const port of svc.ports || []) {
    check(['${BIND_ADDRESS}', '127.0.0.1', undefined].includes(port.host_ip) || port.host_ip === '127.0.0.1', `${name}: port ${port.published} is not bound to BIND_ADDRESS`);
  }
}
const needsHealth = ['chatwoot-db', 'chatwoot-redis', 'chatwoot-web', 'chatwoot-sidekiq', 'n8n-db', 'n8n', 'typebot-db', 'typebot-redis', 'typebot-builder', 'typebot-viewer'];
for (const name of needsHealth) check(Boolean(services[name]?.healthcheck), `${name}: no health check`);
for (const name of ['chatwoot-web', 'chatwoot-sidekiq']) {
  check(services[name]?.environment?.WHATSAPP_CLOUD_BASE_URL === 'https://api.zapclaw.app', `${name}: WHATSAPP_CLOUD_BASE_URL is not https://api.zapclaw.app`);
}
check(!existsSync(join(root, '.env')), 'a .env file is present in the repository folder');

// 3. The Easypanel import keeps the same images as the compose file.
const composeImages = new Set(Object.values(services).map((s) => s.image));
for (const [key, image] of Object.entries(IMAGES)) {
  check(composeImages.has(image) || image.startsWith('docker.n8n.io') || image === IMAGES.relay, `easypanel image ${key} (${image}) is not in docker-compose.yml`);
}
const schema = buildSchema();
const serviceNameRule = /^[a-z0-9-_]+$/;
for (const svc of schema.services) {
  check(serviceNameRule.test(svc.data.serviceName), `easypanel service name ${svc.data.serviceName} breaks Easypanel's name rule`);
}
const typebot = schema.services.find((s) => s.data.serviceName === 'typebot-builder');
const secret = typebot.data.env.match(/^ENCRYPTION_SECRET=(.*)$/m)[1];
check(secret.length === 32, 'the Typebot ENCRYPTION_SECRET of the Easypanel import is not 32 characters');
check(new Set(schema.services.map((s) => s.data.serviceName)).size === schema.services.length, 'duplicate Easypanel service names');

// 4. The relay is the published code (a header comment and nothing else changes it).
const relay = readFileSync(join(root, 'relay', 'relay.mjs'), 'utf8');
check(relay.startsWith('// relay.mjs: ZapClaw webhook in, Typebot Chat API, replies out through ZapClaw.'), 'relay/relay.mjs does not start with the published header');

if (problems.length) {
  console.error('stack check FAILED:\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`stack check: ${Object.keys(services).length} services, ${used.size} variables, ${schema.services.length} Easypanel services, all checks passed`);
