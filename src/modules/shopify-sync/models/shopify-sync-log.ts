import { model } from "@medusajs/framework/utils"
import { LOG_SOURCES, LOG_STATUSES } from "../../../lib/constants"

/** One row per webhook delivery / manual sync / batch run. Purged after the retention period. */
export const ShopifySyncLog = model
  .define("shopify_sync_log", {
    id: model.id({ prefix: "spslog" }).primaryKey(),
    source: model.enum([...LOG_SOURCES]),
    topic: model.text().nullable(),
    status: model.enum([...LOG_STATUSES]).default("received"),
    /** X-Shopify-Webhook-Id: unique per delivery, identical on Shopify redeliveries. */
    webhook_id: model.text().nullable(),
    /** Request path that was hit, e.g. /hooks/shopify. */
    url: model.text().nullable(),
    shop_domain: model.text().nullable(),
    shopify_product_id: model.text().nullable(),
    handle: model.text().nullable(),
    title: model.text().nullable(),
    message: model.text().nullable(),
    error: model.text().nullable(),
    attempts: model.number().default(0),
    /** Redeliveries of the same webhook id that were acknowledged and skipped. */
    duplicates: model.number().default(0),
    duration_ms: model.number().nullable(),
    metadata: model.json().nullable(),
  })
  .indexes([
    { on: ["webhook_id"], unique: true, where: "webhook_id IS NOT NULL" },
    { on: ["status"] },
    { on: ["shopify_product_id"] },
  ])
