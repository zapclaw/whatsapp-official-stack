// relay.mjs: ZapClaw webhook in, Typebot Chat API, replies out through ZapClaw.
// Node.js 18 or newer, nothing to install. Start it with: node relay.mjs
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';

const ZAPCLAW_API_KEY = process.env.ZAPCLAW_API_KEY; // zc_live_...
const ZAPCLAW_SECRET = process.env.ZAPCLAW_SECRET; // the webhook signing secret
const TYPEBOT_PUBLIC_ID = process.env.TYPEBOT_PUBLIC_ID; // your published bot
const TYPEBOT_API = process.env.TYPEBOT_API || 'https://typebot.co/api';

const sessions = new Map(); // customer: { id, choices }. Use your database in production.
const queues = new Map(); // one message at a time per customer, in order

const isSigned = (raw, header = '') => {
  const hmac = createHmac('sha256', ZAPCLAW_SECRET).update(raw).digest('hex');
  const expected = Buffer.from(`sha256=${hmac}`);
  const given = Buffer.from(String(header));
  return given.length === expected.length && timingSafeEqual(given, expected);
};

const typebot = async (path, body) => {
  const res = await fetch(`${TYPEBOT_API}/v1/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, textBubbleContentFormat: 'markdown' }),
  });
  return res.ok ? res.json() : null;
};

const sendText = (from, to, text) =>
  fetch('https://api.zapclaw.app/api/v1/send/text', {
    method: 'POST',
    headers: { 'X-API-Key': ZAPCLAW_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, text }),
  });

const answer = async ({ data, account }) => {
  const customer = data.user_id || data.from;
  const from = account.display_phone_number || account.phone_number_id;
  const to = data.from || data.user_id;
  const session = sessions.get(customer);
  let reply = null;
  if (session) {
    // Typebot takes a button by its exact label, so accept its number or any letter case.
    const typed = data.text.body.trim();
    const choice = session.choices.find(
      (label, i) => typed === String(i + 1) || typed.toLowerCase() === label.toLowerCase()
    );
    reply = await typebot(`sessions/${session.id}/continueChat`, {
      message: { type: 'text', text: choice || typed },
    });
  }
  if (!reply) {
    // First message, or a session that expired (continueChat answers 404): start the bot.
    reply = await typebot(`typebots/${TYPEBOT_PUBLIC_ID}/startChat`, {
      prefilledVariables: { name: data.contact_name, phone: to },
    });
    if (!reply) return;
  }
  const choices =
    reply.input?.type === 'choice input'
      ? reply.input.items.map((item) => item.content).filter(Boolean)
      : [];
  if (reply.input) sessions.set(customer, { id: reply.sessionId || session.id, choices });
  else sessions.delete(customer); // the flow ended: the next message starts it again
  const texts = (reply.messages || [])
    .filter((m) => m.type === 'text')
    // Typebot writes standard Markdown; WhatsApp reads *bold*, ~strike~ and bare links.
    .map((m) => m.content.markdown
      .replace(/\*\*(.+?)\*\*/g, (_, t) => `*${t}*`)
      .replace(/~~(.+?)~~/g, (_, t) => `~${t}~`)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => `${label} (${url})`));
  if (choices.length) texts.push(choices.map((label, i) => `${i + 1}. ${label}`).join('\n'));
  for (const text of texts) if (text) await sendText(from, to, text);
};

createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const raw = Buffer.concat(chunks);
    if (!isSigned(raw, req.headers['x-zapclaw-signature'])) return res.writeHead(401).end();
    res.writeHead(200).end(); // answer ZapClaw now: it waits 10 seconds, a bot can take longer
    let event;
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }
    if (event.event !== 'message.received' || event.data?.type !== 'text') return;
    const key = event.data.user_id || event.data.from;
    const next = (queues.get(key) || Promise.resolve())
      .then(() => answer(event))
      .catch((err) => console.error(err));
    queues.set(key, next);
  });
}).listen(process.env.PORT || 8787);
