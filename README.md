# Mercur Shopify product plugin

## Install

```ts
// medusa-config.ts
plugins: [
  {
    resolve: "@acme/mercur-shopify-product",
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

In Shopify, create `products/create`, `products/update`, `products/delete`
webhooks, format JSON, API version 2026-10, URL `https://<api>/hooks/shopify`.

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

Run `bunx medusa db:migrate` (new table `shopify_sync_log`, then a migration that adds the
`reconcile` log source).
