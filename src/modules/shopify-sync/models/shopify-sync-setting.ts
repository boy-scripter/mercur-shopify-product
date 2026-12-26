import { model } from "@medusajs/framework/utils"

/** Key/value store: `settings` (edited in the admin) and `job:<key>` (last run of each job). */
export const ShopifySyncSetting = model
  .define("shopify_sync_setting", {
    id: model.id({ prefix: "spsset" }).primaryKey(),
    key: model.text(),
    value: model.json(),
  })
  .indexes([{ on: ["key"], unique: true }])
