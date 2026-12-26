# Stack de la API oficial de WhatsApp: Chatwoot, n8n y Typebot

[English](README.md) · [Português](README.pt-BR.md) · **Español**

Un proyecto de Docker Compose que ejecuta **Chatwoot** (bandeja compartida), **n8n** (automatización) y **Typebot** (chatbots) sobre la **API oficial de WhatsApp (Cloud API)**, con el mismo número funcionando todavía en la **app WhatsApp Business** de tu teléfono gracias a Coexistence de WhatsApp. [ZapClaw][home] es la pasarela del medio: conecta el número a la API oficial de Meta, así que no necesitas una app de Meta propia y no hay nada no oficial detrás de tus bots.

**[Empieza gratis][register]** · [Guía de Chatwoot][cw-page] · [Guía de n8n][n8n-page] · [Guía de Typebot][tb-page] · [Precios][pricing]

```
                    App WhatsApp Business (tu teléfono, el mismo número)
                                          |
                              Cloud API oficial de Meta
                                          |
                                      ZapClaw
        destino Chatwoot ---------------- | ---------- webhook nativo (endpoint propio)
                    |                                          |
                 Chatwoot                         n8n (por defecto)  o  el relay de Typebot
        (responde por ZapClaw con                    |                       |
         WHATSAPP_CLOUD_BASE_URL)            responde con la API      API de chat de Typebot,
                                             REST de ZapClaw          responde por ZapClaw
```

## Qué incluye

| Servicio | Qué es | Imagen |
|---|---|---|
| `chatwoot-web`, `chatwoot-sidekiq` | Chatwoot y su proceso en segundo plano | `chatwoot/chatwoot:v4.20.3` |
| `chatwoot-db`, `chatwoot-redis` | PostgreSQL con pgvector, Redis | `pgvector/pgvector:0.8.7-pg16`, `redis:7.4.12-alpine` |
| `n8n`, `n8n-runner`, `n8n-db` | n8n, el ejecutor de los nodos Code y su propio PostgreSQL | `docker.n8n.io/n8nio/n8n:3.4.3`, `n8nio/runners:3.4.3`, `postgres:16.16-alpine` |
| `typebot-builder`, `typebot-viewer` | El editor de Typebot y la app donde las personas hablan con tus bots | `baptistearno/typebot-builder:3.19.1`, `baptistearno/typebot-viewer:3.19.1` |
| `typebot-db`, `typebot-redis` | PostgreSQL, Redis | `postgres:16.16-alpine`, `redis:7.4.12-alpine` |
| `typebot-relay` (opcional) | Une el webhook de ZapClaw con la API de chat de Typebot ([el código](relay/relay.mjs)) | `ghcr.io/zapclaw/typebot-relay:1.0.1` |

Cada imagen está fijada a una etiqueta de versión, cada volumen tiene nombre y nada se publica en internet: los servicios web escuchan en `127.0.0.1` y tu proxy inverso pone el HTTPS delante.

Úsalo para conversaciones de negocio: personas que dieron su consentimiento, respuestas dentro de la ventana de 24 horas de atención al cliente y plantillas aprobadas para iniciar una conversación fuera de ella. No sirve para envíos masivos a personas que no los pidieron.

## Qué recibe cada servicio

Un cliente de ZapClaw tiene un destino **Chatwoot** y un **webhook nativo** (endpoint propio), y cada uno acepta una URL. Eso define las conexiones.

| Ajuste de ZapClaw | Va a | Por qué |
|---|---|---|
| Destino Chatwoot | Chatwoot | ZapClaw envía el payload de la propia Meta, que el canal WhatsApp Cloud de Chatwoot lee tal cual. Chatwoot responde por ZapClaw gracias a `WHATSAPP_CLOUD_BASE_URL`. |
| Webhook nativo | **n8n, por defecto** | Mira abajo. |

**Por qué n8n es el valor por defecto del webhook nativo.** El relay responde con el bot a cada texto que llega. Activarlo mientras tu equipo atiende en Chatwoot haría que el bot hable encima de tus personas en cada mensaje. n8n te deja decidir por mensaje (una palabra clave, un horario, un contacto nuevo) y pasa la conversación a Typebot solo cuando tú quieras. El relay es opcional y queda detrás del perfil `typebot-relay` de Compose hasta que lo inicies.

**Typebot en lugar de n8n.** Pon la dirección del relay en el webhook nativo (paso 5) y n8n deja de recibir eventos de entrada. n8n todavía puede enviar mensajes con la API REST de ZapClaw.

**Los dos a la vez.** El webhook nativo acepta una sola URL, así que elige una de estas opciones:

- Un segundo cliente de ZapClaw (las agencias gestionan varios clientes en una cuenta) con otro número: el webhook de un cliente va a n8n y el del otro al relay.
- n8n recibe el evento y lo reenvía. n8n llama a la API de chat de Typebot por su cuenta, como describe la [guía de Typebot para apps de mensajería][tb-msg], o reenvía la solicitud original al relay con la cabecera `X-ZapClaw-Signature` intacta. El relay verifica la firma sobre los bytes exactos del cuerpo, así que n8n debe reenviar esos bytes sin cambios (la opción *Raw Body* del nodo Webhook los conserva). Este reenvío no se probó en este repositorio.

## Antes de empezar

- Un servidor con Docker Engine y Docker Compose 2.24 o más nuevo, y espacio para todo: Chatwoot es la parte pesada (Rails y Sidekiq). Ejecuta `docker stats` después del primer arranque para dimensionar la máquina.
- Cuatro nombres de host públicos que apunten al servidor (cinco con el relay), por ejemplo `chatwoot.example.com`, `n8n.example.com`, `typebot.example.com` y `bot.example.com`. El builder y el viewer de Typebot necesitan nombres de host distintos. ZapClaw solo entrega webhooks en direcciones HTTPS públicas.
- Un proxy inverso que traes tú (Caddy, Traefik, Nginx o el proxy de tu plataforma). Mira [Proxy inverso](#proxy-inverso).
- Un número de la app WhatsApp Business que cumpla los [requisitos de Coexistence][req]. No necesitas un identificador fiscal de empresa para conectar.
- Un servidor SMTP o un inicio de sesión OAuth para Typebot, que no tiene otra forma de entrar.

## 1. Inicia el stack

```sh
git clone https://github.com/zapclaw/whatsapp-official-stack.git
cd whatsapp-official-stack
sh scripts/init-env.sh        # crea el .env y rellena todos los secretos con openssl
```

Abre el `.env` y define los cuatro nombres de host y `TYPEBOT_ADMIN_EMAIL`. Cada variable está explicada en [`.env.example`](.env.example), con el comando que genera cada secreto. Guarda una copia de `N8N_ENCRYPTION_KEY`: sin ella n8n no puede leer las credenciales guardadas.

Para el inicio de sesión de Typebot, copia el ejemplo y completa el servidor de correo o el proveedor OAuth, borrando las líneas que no uses (Typebot no arranca con un valor vacío):

```sh
cp extra/typebot.env.example extra/typebot.env
```

Arranca y espera los health checks:

```sh
docker compose up -d
docker compose ps
```

El primer arranque tarda unos minutos: Chatwoot prepara su base de datos y el builder de Typebot migra la suya. Después pon tu proxy inverso delante de los cinco puertos y abre los nombres de host por HTTPS.

## 2. ZapClaw: la cuenta, el número y las claves

1. **[Crea una cuenta en ZapClaw][register]** (prueba gratis de 2,000 mensajes enviados y recibidos, una sola vez, sin tarjeta y sin plazo) y conecta tu número con Embedded Signup, desde el panel. El número sigue en la app WhatsApp Business.
2. En **API Keys**, crea una clave para cada integración (Chatwoot, n8n, el relay) para poder revocar una sin afectar a las demás. La clave se muestra una sola vez: cópiala al crearla. Una sola clave también puede servir a todas las herramientas del stack, porque pertenecen a la misma cuenta; si tu plan limita las claves activas, usa una clave para todas.
3. La página **Webhook** tiene el destino Chatwoot, el webhook nativo y el botón *Enviar evento de prueba*. Los pasos 3 a 5 completan los dos.

Qué es cada ajuste de ZapClaw:

| Ajuste | Qué es | Dónde va |
|---|---|---|
| Clave de API (`zc_live_...`) | Autoriza llamadas a `https://api.zapclaw.app`, enviada como `X-API-Key` | El inbox de Chatwoot, la credencial de n8n, `ZAPCLAW_API_KEY` del relay |
| URL de Chatwoot | La dirección base de tu Chatwoot. ZapClaw añade `/webhooks/whatsapp/<phone_number_id>` por sí mismo | `https://CHATWOOT_HOST` |
| Secreto de firma de Chatwoot | Firma lo que ZapClaw envía a Chatwoot (`X-Hub-Signature-256`). Aparte del secreto nativo | El `app_secret` del inbox |
| URL del webhook (nativo) | Adónde ZapClaw envía sus eventos en JSON | La URL del webhook de n8n o la dirección del relay |
| Secreto de firma del webhook (nativo) | Firma cada evento (`X-ZapClaw-Signature`, HMAC-SHA256 del cuerpo sin procesar) | Lo verifica n8n, o `ZAPCLAW_WEBHOOK_SECRET` del relay |
| Eventos | Qué eventos recibe el webhook nativo: `message.received`, `message.status`, `message.echo` | Elige lo que necesite tu flujo |

## 3. Chatwoot

El compose ya define `WHATSAPP_CLOUD_BASE_URL=https://api.zapclaw.app` en `chatwoot-web` **y** en `chatwoot-sidekiq`. Las respuestas las envía Sidekiq, así que un worker sin la variable seguiría llamando a Meta. Comprueba los dos:

```sh
docker compose exec chatwoot-web printenv WHATSAPP_CLOUD_BASE_URL
docker compose exec chatwoot-sidekiq printenv WHATSAPP_CLOUD_BASE_URL
```

1. Abre `https://CHATWOOT_HOST/installation/onboarding` y crea la cuenta de administrador.
2. En ZapClaw, **Webhook**, sección Chatwoot: pon la URL `https://CHATWOOT_HOST` y guarda. ZapClaw muestra el secreto de firma de Chatwoot y, para cada número conectado, el comando del paso 4 con tus valores ya puestos.
3. En Chatwoot, copia tu *Access Token* en *Profile Settings*. El ID de la cuenta es el número que sigue a `/app/accounts/` en la barra de direcciones.
4. Crea el inbox con la API de Chatwoot, una vez por número:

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

   `phone_number` es tu número de WhatsApp en formato E.164. El `app_secret` activa la verificación de firma de Chatwoot: un inbox sin él acepta solicitudes sin firma. `source: manual_setup_v2` evita que Chatwoot intente registrar el número en Meta. No uses *Inboxes, Add Inbox, WhatsApp, WhatsApp Cloud*: desde Chatwoot 4.18 esa pantalla comprueba la clave en `graph.facebook.com`, que rechaza una clave de ZapClaw.
5. Añade a tus agentes en la pestaña *Collaborators* del inbox. Un inbox creado con la API empieza sin ninguno.
6. Pulsa **Enviar evento de prueba** en la sección Chatwoot de ZapClaw y envía un mensaje de WhatsApp al número desde otro teléfono. Aparece en Chatwoot, y tus respuestas salen por ZapClaw.

¿Chatwoot responde 401 a ZapClaw? Mira [la guía del 401][cw401]. La referencia completa de Chatwoot está en la [documentación de ZapClaw][docs-chatwoot] (en inglés); la versión independiente de esta parte es [zapclaw/chatwoot-zapclaw][cw-repo].

## 4. n8n

1. Abre `https://N8N_HOST` y crea la cuenta de propietario.
2. **Credenciales.** Con el nodo de ZapClaw (paso 3), las credenciales son las del propio nodo: *ZapClaw API* (tu clave de API de ZapClaw) para el nodo de acción de ZapClaw y *ZapClaw Webhook Signing Secret* (el secreto de firma del webhook nativo) para el ZapClaw Trigger. Una credencial *Header Auth* llamada `ZapClaw`, con el nombre `X-API-Key` y tu clave de API como valor, solo sirve para el camino sin el nodo (un nodo *Webhook* más *HTTP Request*).
3. **Instala el nodo de ZapClaw.** En n8n, *Settings, Community nodes, Install*, escribe `n8n-nodes-zapclaw`. n8n 3 oculta los nodos de la comunidad que aún no verificó, así que el stack define `N8N_UNVERIFIED_PACKAGES_ENABLED=true` y aparece el botón Install; no incluye el nodo en ninguna imagen. Sin el nodo, el mismo flujo funciona con un nodo *Webhook* y un nodo *HTTP Request*, como en la [guía de n8n][n8n-page], que trae un flujo para importar.
4. **Disparador.** Crea un flujo que empiece con el disparador de ZapClaw (o un nodo *Webhook* en POST) y copia la URL de **producción**, con la forma `https://N8N_HOST/webhook/<ruta>`. Publica el flujo: la URL de prueba solo funciona mientras el editor escucha.
5. En ZapClaw, **Webhook**, sección nativa: pega esa URL, elige los eventos, guarda y conserva el secreto de firma. Un nodo *Webhook* común no verifica la firma, así que verifica `X-ZapClaw-Signature` tú mismo, como describe [la documentación][docs-sig]; el nodo de ZapClaw lo hace por ti.
6. Pulsa **Enviar evento de prueba** y escribe al número desde otro teléfono. La ejecución aparece en la pestaña *Executions* de n8n.

El stack define `N8N_WEBHOOK_URL`, `N8N_EDITOR_BASE_URL` y `N8N_PROXY_HOPS=1`, así que n8n muestra la URL pública correcta del webhook detrás de tu proxy.

## 5. Typebot y el relay

Typebot no tiene contraseña. Inicia sesión por correo: un código de acceso válido por 5 minutos más un enlace. Nada funciona hasta que `typebot-builder` (y `typebot-viewer`) tengan `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` y `NEXT_PUBLIC_SMTP_FROM` (por ejemplo `Typebot <typebot@example.com>`) y se reinicien con ellas (con Docker Compose van en `extra/typebot.env`; en Easypanel, en el entorno de cada servicio, y luego despliega). Un servidor SMTP sin credenciales simplemente deja fuera `SMTP_USERNAME` y `SMTP_PASSWORD`. No definas `SMTP_AUTH_DISABLED=true` pensando en "SMTP sin autenticación": apaga por completo el inicio de sesión por correo de Typebot.

Para una prueba rápida sin proveedor SMTP, usa Mailpit: ejecuta la imagen `axllent/mailpit:v1.29` junto a Typebot, sin dominio público (en Easypanel, un servicio App llamado `mailpit`). En `typebot-builder` y `typebot-viewer` define `SMTP_HOST` con el host de Mailpit (en Easypanel, `$(PROJECT_NAME)_mailpit`), `SMTP_PORT=1025` y `NEXT_PUBLIC_SMTP_FROM`, sin `SMTP_USERNAME` ni `SMTP_PASSWORD`, y reinicia ambos. Pide el código en la página de inicio de sesión de Typebot y ejecuta esto dentro del contenedor de Mailpit (en Easypanel, la Console del servicio, Sh):

```sh
wget -qO- http://localhost:8025/view/latest.txt | grep -oE '^[0-9]{4,8}'
```

Imprime el código de 6 dígitos; escríbelo en la página de inicio de sesión dentro de 5 minutos. Para producción, reemplaza Mailpit por un servidor SMTP real y quítalo.

1. Abre `https://TYPEBOT_BUILDER_HOST`, inicia sesión (con el servidor de correo o el proveedor OAuth de `extra/typebot.env`) y arma un bot, o importa el ejemplo: *Create a typebot*, *Import a file*, elige [`extra/typebot-example-bot.json`](extra/typebot-example-bot.json). Empieza el flujo con texto: burbujas de texto, entradas de texto y bloques Buttons.
2. **Publica** el bot y copia su ID público en la pestaña *Share*: es la parte que sigue a la dirección del viewer (por ejemplo `stack-test-bot-abc1234`).
3. En el `.env`, define:
   - `ZAPCLAW_API_KEY`: una clave de API de ZapClaw creada para el relay.
   - `ZAPCLAW_WEBHOOK_SECRET`: el secreto de firma del webhook **nativo**.
   - `TYPEBOT_PUBLIC_ID`: el ID público del paso 2.
   - `TYPEBOT_API` se queda en su valor por defecto, `http://typebot-viewer:3000/api`, que llega al viewer de este stack por la red de Docker. Para un Typebot en otro lugar, usa la dirección de su viewer seguida de `/api`.
4. Inicia el relay: `docker compose --profile typebot-relay up -d`. La imagen `ghcr.io/zapclaw/typebot-relay:1.0.1` está publicada y es pública (linux/amd64 y linux/arm64); su código está en [`relay/`](relay/).
5. Dale al relay un nombre de host HTTPS público con tu proxy (puerto `8787`) y pega esa dirección en **Webhook**, sección nativa, de ZapClaw. Esto sustituye a n8n como consumidor nativo; mira [Qué recibe cada servicio](#qué-recibe-cada-servicio) para usar los dos.
6. Pulsa **Enviar evento de prueba** (el relay responde 200 y no inicia nada) y escribe a tu número desde otro teléfono: el bot responde.

Crea variables llamadas `name` y `phone` en el bot y el relay las completa con el nombre y el número de WhatsApp del contacto en el primer mensaje. El relay guarda las sesiones en memoria, así que reiniciarlo reinicia todas las conversaciones. Los bloques Webhook de Typebot no hacen falta para nada de esto (necesitarían `WEBHOOK_RELAY_SECRET` y PartyKit, que este stack no ejecuta). El relay responde solo mensajes de texto: un bloque Buttons de Typebot llega a WhatsApp como una lista numerada, y la persona puede responder con el número o con la etiqueta. Más sobre el relay: [la guía de Typebot][tb-page].

## Proxy inverso

Sirve cualquier proxy que reenvíe un nombre de host público a estos puertos de loopback:

| Nombre de host | Puerto | Notas |
|---|---|---|
| `CHATWOOT_HOST` | `3000` | |
| `N8N_HOST` | `5678` | Debe pasar el upgrade a WebSocket (Caddy y Traefik lo hacen por defecto) |
| `TYPEBOT_BUILDER_HOST` | `8080` | |
| `TYPEBOT_VIEWER_HOST` | `8081` | Desactiva el buffer de respuestas para que lleguen en flujo |
| nombre de host del relay | `8787` | Solo con el relay |

Un Caddyfile:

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

Si el proxy corre en otra máquina, define `BIND_ADDRESS=0.0.0.0` en el `.env` y cierra los puertos con un firewall para que solo esa máquina llegue a ellos.

## Easypanel

Easypanel tiene su propio proxy, así que el archivo Compose no se usa allí. [`easypanel/`](easypanel/README.md) trae lo que se puede importar hoy:

```sh
node easypanel/make-schema.mjs > schema.json
```

En Easypanel, abre el proyecto, luego *Templates, Custom, Create from Schema* (en la interfaz en portugués: *Modelos, Personalizado, Criar a partir do Esquema*) y pega el JSON. Crea Chatwoot, Sidekiq, n8n y su ejecutor, el builder y el viewer de Typebot, sus bases de datos y el relay, con secretos nuevos y `WHATSAPP_CLOUD_BASE_URL` definido. El mismo stack en el formato del catálogo de plantillas de Easypanel está en `easypanel/catalog`. La importación se probó en Easypanel 2.38.1 el 2026-12-08 (doce servicios, los servicios de aplicación desplegados): [detalles](easypanel/README.md#testing-in-a-real-easypanel).

## Actualizaciones y copias de seguridad

- Cambia la etiqueta de una imagen a propósito, lee antes las notas de versión del producto y ejecuta `docker compose pull && docker compose up -d`. Cada producto migra su base de datos al iniciar, y una migración no se deshace sin una copia de seguridad.
- Respalda los volúmenes con nombre: `chatwoot-db-data`, `n8n-db-data`, `typebot-db-data`, `chatwoot-storage` y `n8n-data` (guarda la copia de la clave de cifrado de n8n), además de tu `.env`.
- Compose antepone el nombre del proyecto a los volúmenes, `whatsapp-official-stack`.

## Comprobaciones de este repositorio

```sh
node test/check-stack.mjs                                  # renderiza el compose y revisa versiones fijas, puertos, health checks y variables
docker build -t ghcr.io/zapclaw/typebot-relay:1.0.1 relay
node test/e2e-relay.mjs                                    # entra un webhook firmado, la respuesta llega a un ZapClaw falso, con un Typebot falso
```

## ¿Algo no funciona?

Lee [`SECURITY.md`](SECURITY.md) antes de abrir un issue: los issues son públicos, así que nunca pegues una clave de API, un secreto de firma, tu `.env` ni un teléfono real. Las dudas sobre cuenta, plan y número van al [soporte de ZapClaw](https://app.zapclaw.app/support/new).

## Licencia

MIT. Mira [LICENSE](LICENSE).

Este repositorio lo mantiene ZapClaw y no está afiliado ni respaldado por Chatwoot, n8n, Typebot, Easypanel ni Meta. Esos nombres identifican el software al que se destina esta configuración. WhatsApp es una marca de Meta Platforms, Inc.

[home]: https://zapclaw.app/es/?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[register]: https://app.zapclaw.app/register?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[pricing]: https://zapclaw.app/es/pricing.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[req]: https://zapclaw.app/es/coexistence-requirements.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[cw-page]: https://zapclaw.app/es/chatwoot-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[cw401]: https://zapclaw.app/es/chatwoot-whatsapp-webhook-401.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[n8n-page]: https://zapclaw.app/es/n8n-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[tb-page]: https://zapclaw.app/es/typebot-whatsapp-official-api.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack
[docs-chatwoot]: https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack#chatwoot
[docs-sig]: https://zapclaw.app/docs.html?utm_source=github&utm_medium=referral&utm_campaign=whatsapp-official-stack#webhook-signature
[cw-repo]: https://github.com/zapclaw/chatwoot-zapclaw
[tb-msg]: https://docs.typebot.com/guides/external-messaging-apps
