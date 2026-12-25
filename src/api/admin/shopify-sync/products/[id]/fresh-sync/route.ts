import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../lib/constants"
import { formatError } from "../../../../../../lib/errors"
import { runExclusive } from "../../../../../../lib/queue"
import { ShopifyClient } from "../../../../../../lib/shopify/client"
import { createLog, updateLog } from "../../../../../../lib/sync-log"
import type { ShopifySyncModuleService } from "../../../../../../modules/shopify-sync"
import { freshSyncShopifyProductWorkflow } from "../../../../../../workflows"

const Body = z.object({
  source: z.enum(["live", "stored"]).default("live"),
})

/**
 * Fresh sync: delete the master product + its vendor offers, then recreate it
 * so every option, value and variant starts clean. `source: "live"` fetches
 * the current Shopify product first; `"stored"` recreates from the last stored
 * payload. Used by the sync-options popup. Runs inside this request.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Invalid source: use "live" or "stored"')
  }
  const { source } = parsed.data

  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const row = await service.retrieveShopifyProductSync(req.params.id)

  if (row.status === "deleted") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Deleted products cannot be re-synced; import them again with Pull Products"
    )
  }

  const started = Date.now()
  const log = await createLog(req.scope, {
    source: "manual",
    status: "processing",
    url: req.originalUrl,
    shop_domain: service.getOptions().shopDomain,
    handle: row.handle ?? null,
    title: row.title ?? null,
    message: `Fresh sync (${source}) of "${row.title ?? row.shopify_product_id}"`,
    attempts: 1,
  })

  try {
    // Grab the current Shopify state first so the recreate uses live data.
    let shopifyProductId = row.shopify_product_id
    if (source === "live" && row.handle) {
      const client = new ShopifyClient(service.getOptions())
      const product = await client.getProductByHandle(row.handle)
      if (!product) {
        throw new Error(`No product with handle "${row.handle}" on Shopify anymore.`)
      }
      await service.upsertFromManual(product)
      shopifyProductId = product.id
    }

    const { result } = await runExclusive(() =>
      freshSyncShopifyProductWorkflow(req.scope).run({
        input: { shopify_product_id: shopifyProductId },
      })
    )

    await updateLog(req.scope, log?.id, {
      status: "success",
      shopify_product_id: shopifyProductId,
      message: result?.product_id
        ? `Fresh sync done (${source}): recreated as product ${result.product_id}`
        : "Fresh sync done",
      duration_ms: Date.now() - started,
    })
    res.json({ ok: true, product_id: result?.product_id })
  } catch (error) {
    const message = formatError(error)
    await service.markFailed(row.shopify_product_id, error)
    await updateLog(req.scope, log?.id, {
      status: "failed",
      message: "Fresh sync failed",
      error: message,
      duration_ms: Date.now() - started,
    })
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
  }
}
