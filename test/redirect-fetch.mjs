// Test only. Preloaded into the relay container with --import, so that relay.mjs
// stays exactly as published while its calls to https://api.zapclaw.app reach the
// fake ZapClaw of the test instead of the real API.
const real = globalThis.fetch;
const from = 'https://api.zapclaw.app';
const to = process.env.FAKE_ZAPCLAW_URL;
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  if (to && url.startsWith(from)) return real(to + url.slice(from.length), init);
  return real(input, init);
};
