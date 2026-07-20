# WhatsApp Gateway — LID inbound fix

Deploy to server path: `/opt/whatsapp-gateway/`

## 1. Run SQL in Supabase

Execute:

- `supabase/whatsapp_lid_mappings.sql`
- `supabase/whatsapp_conversations.sql` (if not already created)

## 2. Install on gateway server

```bash
cd /opt/whatsapp-gateway
cp /path/to/repo/whatsapp-gateway/server.js ./server.js
npm install
```

`.env` on gateway server:

```env
WHATSAPP_GATEWAY_TOKEN=...
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
PORT=3020
```

Production routing (do not change without updating Cloudflare):

- Local gateway: `http://127.0.0.1:3020`
- Cloudflare origin: `http://127.0.0.1:3020`
- Public URL: `https://voip.appsanad.com`

Restart:

```bash
pm2 restart whatsapp-gateway
```

## 3. Vercel env

```env
WHATSAPP_GATEWAY_URL=https://voip.appsanad.com
WHATSAPP_GATEWAY_TOKEN=same-as-gateway
SUPABASE_SERVICE_ROLE_KEY=...
NEXT_PUBLIC_APP_URL=https://your-app.vercel.app
```

## What changed

- After outbound `sendMessage`, gateway extracts LID from `wa_message_id` and saves mapping in `whatsapp_lid_mappings`.
- Inbound `message` handler resolves `@lid` to real phone before Supabase insert.
- Inbound rows use `customer_phone = 201050506451` (not LID digits).
- Popup polls `whatsapp_messages` + `whatsapp_conversations` with LID resolution.

## Logs to verify

- `WhatsApp LID mapping saved`
- `Inbound WhatsApp received`
- `Inbound LID resolved to customer phone`
- `Inbound message saved for popup`
