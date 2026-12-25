import { model } from "@medusajs/framework/utils"
import { SYNC_ACTIONS, SYNC_STATUSES } from "../../../lib/constants"

export const ShopifyProductSync = model
  .define("shopify_product_sync", {
    id: model.id({ prefix: "spsync" }).primaryKey(),
    shopify_product_id: model.text(),
    product_id: model.text().nullable(),
    title: model.text(),
    handle: model.text().nullable(),
    status: model.enum([...SYNC_STATUSES]).default("pending"),
    pending_action: model.enum([...SYNC_ACTIONS]).default("sync"),
    /** Latest normalized Shopify product (see ShopifyProduct). */
    payload: model.json(),
    attempts: model.number().default(0),
    last_error: model.text().nullable(),
    synced_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["shopify_product_id"], unique: true },
    { on: ["status"] },
  ])
