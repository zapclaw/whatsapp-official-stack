# Typebot relay: ZapClaw webhook in, Typebot Chat API, replies out through ZapClaw.
# relay.mjs is the code published at
# https://zapclaw.app/typebot-whatsapp-official-api.html, unchanged.
FROM node:26-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f
LABEL org.opencontainers.image.title="typebot-relay" \
      org.opencontainers.image.description="Relay between ZapClaw's WhatsApp webhook and Typebot's Chat API" \
      org.opencontainers.image.source="https://github.com/zapclaw/whatsapp-official-stack" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787
COPY --chown=node:node relay.mjs ./
USER node
EXPOSE 8787
# The relay has no health route of its own. A request without a valid signature
# gets 401, so any HTTP answer proves the server is up and reading requests.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "-e", "require('node:http').get({host:'127.0.0.1',port:process.env.PORT||8787},r=>{r.resume();process.exit(r.statusCode===401?0:1)}).on('error',()=>process.exit(1))"]
CMD ["node", "relay.mjs"]
