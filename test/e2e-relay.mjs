// End to end check of the relay image with a fake ZapClaw and a fake Typebot Chat API.
//
//   docker build -t ghcr.io/zapclaw/typebot-relay:1.0.0 relay
//   node test/e2e-relay.mjs
//
// Needs Node.js 20 or newer and Docker. Nothing leaves the machine: the relay
// container talks only to two servers started here, and only fake keys are used.
import { createServer } from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const image = process.env.RELAY_IMAGE || 'ghcr.io/zapclaw/typebot-relay:1.0.0';
const name = `relay-e2e-${randomBytes(3).toString('hex')}`;
const secret = `test-secret-${randomBytes(8).toString('hex')}`;
const apiKey = 'zc_live_fake_key_for_tests';
const botId = 'my-bot';
const relayPort = 18787;

const sends = []; // what the fake ZapClaw received
const typebotCalls = []; // what the fake Typebot received

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

const fakeZapclaw = createServer(async (req, res) => {
  const body = JSON.parse(await readBody(req));
  sends.push({ method: req.method, url: req.url, key: req.headers['x-api-key'], body });
  res.writeHead(201, { 'Content-Type': 'application/json' }).end('{"success":true}');
});

const fakeTypebot = createServer(async (req, res) => {
  const body = JSON.parse(await readBody(req));
  typebotCalls.push({ url: req.url, body });
  const json = (obj) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
  if (req.url === `/api/v1/typebots/${botId}/startChat`) {
    return json({
      sessionId: 'session-1',
      messages: [{ type: 'text', content: { markdown: `Hello **${body.prefilledVariables.name}**, [menu](https://example.com/menu)` } }],
      input: { type: 'choice input', items: [{ content: 'Yes' }, { content: 'No' }] },
    });
  }
  if (req.url === '/api/v1/sessions/session-1/continueChat') {
    return json({ messages: [{ type: 'text', content: { markdown: `You said ${body.message.text}` } }] });
  }
  res.writeHead(404).end();
});

const listen = (server) => new Promise((resolve) => server.listen(0, '0.0.0.0', () => resolve(server.address().port)));
const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (check, what, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${what}`);
};

const event = (text, type = 'message.received') => ({
  event: type,
  sequence: 1,
  timestamp: '2026-12-03T10:00:00.000Z',
  data: { from: '15555550100', user_id: 'US.TEST', contact_name: 'Maria', message_id: 'wamid.TEST', type: 'text', timestamp: '1792072800', text: { body: text } },
  account: { phone_number_id: '964283400112599', display_name: 'My Business', display_phone_number: '+1 555 161-7409' },
});

const post = async (obj, signWith = secret) => {
  const raw = JSON.stringify(obj);
  const signature = `sha256=${createHmac('sha256', signWith).update(raw).digest('hex')}`;
  return fetch(`http://127.0.0.1:${relayPort}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-ZapClaw-Signature': signature },
    body: raw,
  });
};

const zapPort = await listen(fakeZapclaw);
const tbPort = await listen(fakeTypebot);
let failed = false;
try {
  const run = docker(
    'run', '-d', '--name', name,
    '--add-host=host.docker.internal:host-gateway',
    '-p', `127.0.0.1:${relayPort}:8787`,
    '-v', `${join(here, 'redirect-fetch.mjs')}:/test/redirect-fetch.mjs:ro`,
    '-e', 'NODE_OPTIONS=--import=/test/redirect-fetch.mjs',
    '-e', `FAKE_ZAPCLAW_URL=http://host.docker.internal:${zapPort}`,
    '-e', `ZAPCLAW_API_KEY=${apiKey}`,
    '-e', `ZAPCLAW_SECRET=${secret}`,
    '-e', `TYPEBOT_PUBLIC_ID=${botId}`,
    '-e', `TYPEBOT_API=http://host.docker.internal:${tbPort}/api`,
    image,
  );
  assert.equal(run.status, 0, run.stderr);
  await waitFor(() => docker('inspect', '-f', '{{.State.Running}}', name).stdout.trim() === 'true', 'the container to run');
  // Any answer means the relay listens (a request without a signature gets 401).
  // An arm64 image run through emulation takes a few seconds to get there.
  const listenEnd = Date.now() + 30000;
  for (;;) {
    try {
      await fetch(`http://127.0.0.1:${relayPort}/`);
      break;
    } catch (err) {
      if (Date.now() > listenEnd) throw new Error(`Timed out waiting for the relay to listen: ${err.message}`);
      await sleep(200);
    }
  }

  // 1. A wrong signature is refused and nothing is sent.
  assert.equal((await post(event('Hi'), 'wrong-secret')).status, 401);

  // 2. The dashboard's test event and non text events get 200 and start nothing.
  assert.equal((await post(event('Hi', 'message.status'))).status, 200);
  await sleep(300);
  assert.equal(typebotCalls.length, 0);
  assert.equal(sends.length, 0);

  // 3. First message: the bot starts, Markdown is converted, choices become a numbered list.
  assert.equal((await post(event('Hi'))).status, 200);
  await waitFor(() => sends.length === 2, 'two replies to reach the fake ZapClaw');
  assert.equal(typebotCalls[0].url, `/api/v1/typebots/${botId}/startChat`);
  assert.deepEqual(typebotCalls[0].body.prefilledVariables, { name: 'Maria', phone: '15555550100' });
  assert.equal(sends[0].url, '/api/v1/send/text');
  assert.equal(sends[0].key, apiKey);
  assert.deepEqual(sends[0].body, { from: '+1 555 161-7409', to: '15555550100', text: 'Hello *Maria*, menu (https://example.com/menu)' });
  assert.equal(sends[1].body.text, '1. Yes\n2. No');

  // 4. Second message: the customer answers with the number of a choice, the session continues.
  assert.equal((await post(event('2'))).status, 200);
  await waitFor(() => sends.length === 3, 'the third reply');
  assert.equal(typebotCalls[1].url, '/api/v1/sessions/session-1/continueChat');
  assert.equal(typebotCalls[1].body.message.text, 'No');
  assert.equal(sends[2].body.text, 'You said No');

  // 5. The image health check turns healthy.
  await waitFor(() => docker('inspect', '-f', '{{.State.Health.Status}}', name).stdout.trim() === 'healthy', 'the health check', 60000);

  console.log('relay e2e: all checks passed');
  console.log(`  sends recorded by the fake ZapClaw: ${sends.length}`);
  for (const s of sends) console.log(`  POST ${s.url} to=${s.body.to} text=${JSON.stringify(s.body.text)}`);
} catch (err) {
  failed = true;
  console.error('relay e2e FAILED:', err.message);
  console.error(docker('logs', name).stdout, docker('logs', name).stderr);
} finally {
  docker('rm', '-f', name);
  fakeZapclaw.close();
  fakeTypebot.close();
}
process.exit(failed ? 1 : 0);
