# Mercur Shopify product plugin

## Install

```ts
// medusa-config.ts
plugins: [
  {
    resolve: "@xross-dev/mercur-shopify-product",
    options: {
      shopDomain: process.env.SHOPIFY_SHOP_DOMAIN,       // my-shop.myshopify.com
      clientId: process.env.SHOPIFY_CLIENT_ID,           // Shopify app Client ID
      clientSecret: process.env.SHOPIFY_CLIENT_SECRET,   // Client Secret (auto token exchange + webhook HMAC)
      // accessToken: process.env.SHOPIFY_ACCESS_TOKEN,   // optional static shpat_... fallback
      shippingProfileId: process.env.SHOPIFY_SHIPPING_PROFILE_ID,
      currencyCode: "usd",
      // apiVersion: "2026-10" (default)
    },
  },
]
```

Then `bunx medusa db:migrate` and rebuild the admin panel.

Auth: with `clientId` + `clientSecret` the plugin exchanges them for a ~24h
Admin API token via `shopify.auth.clientCredentials()` and caches/refreshes it
automatically. Set `accessToken` instead only if you prefer a static token.

## Shopify webhooks

The plugin creates the `products/create`, `products/update` and `products/delete` webhooks
itself: within a minute of server start, and again on every "Check webhooks" run (hourly),
because Shopify removes a webhook after repeated failed deliveries. It needs the public https
URL of this API: set it in Admin -> Shopify Sync -> **Settings**, or with
`SHOPIFY_WEBHOOK_BASE_URL` (option `webhookBaseUrl`; falls back to `MEDUSA_BACKEND_URL` /
`MERCUR_BACKEND_URL`). Without one, nothing is created.

To skip the check at server start, set the plugin option `runOnBoot: false` (or
`SHOPIFY_RUN_ON_BOOT=false`). The hourly check and "Run now" still work.

- Webhooks of the same app with another URL are listed in Settings, never changed automatically.
- Webhooks created by hand in the Shopify admin are not visible to the plugin. Delete them, or
  every product change arrives twice.
- The payload version of these webhooks is the one set on the Shopify app (use 2026-10).

## Settings (no redeploy)

Admin -> Shopify Sync -> **Settings**: job times, time zone, on/off and "Run now", batch size, log
retention, stuck/auto-resume limits and reconcile deletes. Changes apply on the next minute.
The `SHOPIFY_*` env values and plugin options for these are only the defaults: after the first
save, the saved settings win. Credentials, currency and shipping profile stay in the config.

## Flow

- Webhook / Sync buttons -> row `queued` -> event -> `sync-shopify-product` workflow.
- Failures mark the row `failed` (error + attempts) and the event is retried; use Retry in the dashboard.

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
- **Preview diff** (per row): shows what a sync would create / update / delete before it runs —
  product fields, variants, and vendor-offer counts. Nothing is written; the modal offers a
  "Queue this sync" button.
- **Product-page widget**: on any product's details page the plugin shows its Shopify sync status
  with "Sync from Shopify" (live fetch + full flow) and "Preview diff".
- **Nightly reconcile** (`reconcile-shopify-products`, default 02:00, override with
  `SHOPIFY_RECONCILE_SCHEDULE`): walks the whole Shopify catalog and queues products that are
  missing from the sync table (missed `products/create`) or whose payload changed (missed
  `products/update`). Products gone from Shopify are only queued for deletion when
  `SHOPIFY_RECONCILE_DELETE=1` (option `reconcileDeletes`); otherwise they are counted in the
  reconcile log row. Appears as log source `reconcile`.

Run `bunx medusa db:migrate` after every plugin update.
