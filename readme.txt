# Mercur Shopify Product Plugin

Syncs Shopify products into Mercur: **one master product, one offer per vendor**.
Pulls via the official `@shopify/shopify-api` SDK, listens for Shopify webhooks,
and exposes Sync / Pull / Prices actions in the Mercur admin dashboard.

---

## 1. Publish to yalc (local dev)

This plugin is developed in this folder and published to your local yalc store,
then linked into your Mercur backend.

```bash
# in this folder (mercur-shopify-product)
bun install
bun run build        # tsc + admin dashboard -> .medusa/server
bunx yalc publish    # publishes @xross-dev/mercur-shopify-product to the yalc store
```

`yalc publish` runs `prepublishOnly`, which rebuilds server + admin dashboard
before publishing — so the yalc copy is always the latest build.

To push updates to an already-linked backend after editing code:

```bash
bunx yalc push       # publish + update every linked installation
# or watch mode (rebuilds and republishes on change):
bun run dev          # medusa plugin:develop
```

## 2. Link into your Mercur backend

```bash
# in your Mercur backend folder
bun add @xross-dev/mercur-shopify-product@file:.yalc/@xross-dev/mercur-shopify-product
# or, if using yalc CLI directly:
# bunx yalc add @xross-dev/mercur-shopify-product
```

Add the plugin to `medusa-config.ts`:

```ts
plugins: [
  {
    resolve: "@xross-dev/mercur-shopify-product",
    options: {
      shopDomain: process.env.SHOPIFY_SHOP_DOMAIN,
      clientId: process.env.SHOPIFY_CLIENT_ID,
      clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
      // accessToken: process.env.SHOPIFY_ACCESS_TOKEN, // optional static fallback
      shippingProfileId: process.env.SHOPIFY_SHIPPING_PROFILE_ID,
      currencyCode: process.env.SHOPIFY_CURRENCY_CODE ?? "usd",
      // apiVersion: "2026-10", // optional, default
    },
  },
]
```

## 3. Environment variables

Copy `.env.example` values into your backend `.env`:

| Variable | Required | What it is |
|---|---|---|
| `SHOPIFY_SHOP_DOMAIN` | yes | Store host, e.g. `my-shop.myshopify.com` |
| `SHOPIFY_CLIENT_ID` + `SHOPIFY_CLIENT_SECRET` | yes (or static token) | App credentials — exchanged automatically for a ~24h token via client_credentials |
| `SHOPIFY_ACCESS_TOKEN` | no | Optional static `shpat_...` fallback; omit when using client credentials |
| `SHOPIFY_SHIPPING_PROFILE_ID` | yes | Existing Mercur shipping profile id (Admin → Settings → Shipping) |
| `SHOPIFY_CURRENCY_CODE` | yes | Shopify price currency, e.g. `usd` (offers are priced in it, no conversion) |
| `SHOPIFY_API_VERSION` | no | Defaults to `2026-10` |
| `SHOPIFY_RECONCILE_SCHEDULE` | no | Cron (server time) for the nightly reconcile job. Default `0 2 * * *` |
| `SHOPIFY_LOG_PURGE_SCHEDULE` | no | Cron (server time) for the daily log-purge job. Default `0 3 * * *` |
| `SHOPIFY_AUTO_RESUME_SCHEDULE` | no | Cron (server time) for the stuck-run auto-resume job. Default `*/5 * * * *` |

Auth: Client ID + Client Secret are exchanged automatically for a ~24h token via
`shopify.auth.clientCredentials()` and cached/refreshed by the plugin. Client Secret
also verifies webhook HMAC (set `SHOPIFY_WEBHOOK_SECRET` only if it differs).
A static `shpat_...` token works too, as a fallback. Nothing is written back to Shopify.

Getting credentials: Shopify admin -> Settings -> Apps and sales channels ->
Develop apps -> Create an app -> Admin API scopes: `read_products` ->
copy Client ID + Client Secret from API credentials.

## 4. Migrate and start

```bash
bunx medusa db:migrate   # creates the shopify_product_sync table
bunx medusa develop      # rebuilds admin panel (adds the Shopify Sync page)
```

## 5. Shopify webhooks

Shopify admin → Settings → Notifications → Webhooks → Create webhook (×3):

| Topic | URL |
|---|---|
| `products/create` | `https://<your-api>/hooks/shopify` |
| `products/update` | same |
| `products/delete` | same |

Format: **JSON**, API version `2026-10`. For local dev, expose the API with a
tunnel (ngrok/Cloudflare). Invalid HMAC signatures get `401`.

## 6. Use it (Mercur admin → Shopify Sync)

| Button | Effect |
|---|---|
| **Pull Products** | Downloads every Shopify product as a `pending` row. Nothing created yet. |
| **Sync Unsynced** | Syncs only `pending` / `failed` rows. |
| **Sync All** | Syncs everything; existing products are updated, never duplicated. |
| **Sync Prices Only** | Re-reads live Shopify prices and reprices the vendor offers. |
| **Retry** | Re-queues a `failed` row (error + attempts shown in the table). |
| **Preview** | Dry run of one row: product fields, variants and vendor offers that a sync would create / update / delete. Nothing is written; "Queue this sync" runs it. |
| **Product widget** | On a product's details page: Shopify sync status + "Sync from Shopify" (live) + "Preview diff". |
| **Nightly reconcile** | 02:00 (or `SHOPIFY_RECONCILE_SCHEDULE`): walks the Shopify catalog, queues new / changed products to catch missed webhooks. With `SHOPIFY_RECONCILE_DELETE=1` also queues products deleted in Shopify for deletion. |

### What gets created

- **One master product** per Shopify product (title, description, images,
  options/variants), tagged `metadata.shopify_product_id` / `shopify_variant_id`.
- **Variant weight and packed size** (length, width, height) from Shopify, saved in grams and
  centimetres. Read live at each sync, because product webhooks do not include them. A value that is
  empty in Shopify does not overwrite the one entered in Mercur. This one query uses Shopify API
  version 2027-01, the first with packed dimensions.
- **One offer per vendor/seller** on every variant, with the Shopify price,
  your configured shipping profile, backorders allowed. The existing offer is found by
  variant, never by SKU, so a changed SKU updates the same offer. Its SKU follows Shopify
  while it is still the one the sync gave it. An SKU changed by the vendor is kept. Offers from
  before 0.1.3 need one sync first.

### Flow

Webhook / dashboard button → row `queued` → event → `sync-shopify-product`
workflow. Failures mark the row `failed` (error + attempts) and the event is
retried; use Retry in the dashboard.

### Troubleshooting

- `Shipping profile ... does not exist` → fix `SHOPIFY_SHIPPING_PROFILE_ID`.
- `401` from Shopify on pull → wrong `SHOPIFY_CLIENT_ID`/`SHOPIFY_CLIENT_SECRET`, or app missing `read_products` scope (reinstall after scope change).
- `401 Invalid webhook signature` → `SHOPIFY_CLIENT_SECRET` (or `SHOPIFY_WEBHOOK_SECRET`) doesn't match the app secret.
- No offers created → at least one seller must exist in Mercur.

## Queue, idempotency and logs

- **Redis event bus required** (`@medusajs/medusa/event-bus-redis`). Leave the BullMQ worker
  concurrency at its default (1). The plugin also holds an in-process lock, so only one
  sync workflow runs at a time per process.
- Sync All / Sync Unsynced / Retry emit one event per `SHOPIFY_SYNC_BATCH_SIZE` products
  (default 20); products inside a batch run one after another. A failing product is marked
  `failed` with a readable error and the batch continues.
- Webhooks are idempotent on `X-Shopify-Webhook-Id`: a redelivery is acknowledged with 200,
  skipped, and counted on the original log row (`duplicates`). A delivery that failed to
  enqueue (status `error`) is processed again on redelivery.
- Admin -> Shopify Sync -> **Webhook & sync logs**: every delivery (topic, URL, shop,
  webhook id, product handle, status, duration, error), manual syncs, batches, pulls and
  price syncs. Rows older than `SHOPIFY_SYNC_LOG_RETENTION_DAYS` (30) are purged daily.
- **Manual Sync** button: paste 1-10 product handles or product URLs
  (`https://shop.com/products/<handle>`); each is fetched live and run through the full flow.

Run `bunx medusa db:migrate` (new table `shopify_sync_log`).
