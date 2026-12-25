import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"
import { MAX_MANUAL_HANDLES, SHOPIFY_SYNC_MODULE } from "../../../../lib/constants"
import { formatError } from "../../../../lib/errors"
import { runExclusive } from "../../../../lib/queue"
import { ShopifyClient } from "../../../../lib/shopify/client"
import { parseHandle } from "../../../../lib/shopify/handle"
import { createLog, updateLog } from "../../../../lib/sync-log"
import type { ShopifySyncModuleService } from "../../../../modules/shopify-sync"
import { syncShopifyProductWorkflow } from "../../../../workflows"

const Body = z.object({
  handles: z.array(z.string()).min(1).max(MAX_MANUAL_HANDLES),
})

type Result = {
  input: string
  handle: string | null
  ok: boolean
  title?: string
  product_id?: string
  error?: string
}

/**
 * Manual sync of specific products, identified by the handle in their URL.
 * Full flow, run inside this request so the result is shown right away:
 * live fetch from Shopify -> store payload -> master product -> vendor offers.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Enter between 1 and ${MAX_MANUAL_HANDLES} product handles or URLs`
    )
  }

  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const client = new ShopifyClient(service.getOptions())
  const seen = new Set<string>()
  const results: Result[] = []

  for (const input of parsed.data.handles) {
    const handle = parseHandle(input)
    if (!handle) {
      results.push({
        input,
        handle: null,
        ok: false,
        error: "Could not read a product handle. Use the handle or a URL like https://shop.com/products/<handle>",
      })
      continue
    }
    if (seen.has(handle)) continue
    seen.add(handle)

    const started = Date.now()
    const log = await createLog(req.scope, {
      source: "manual",
      status: "processing",
      url: req.originalUrl,
      shop_domain: service.getOptions().shopDomain,
      handle,
      message: `Manual sync of "${handle}"`,
      attempts: 1,
    })

    let shopifyProductId: string | undefined
    try {
      const product = await client.getProductByHandle(handle)
      if (!product) {
        throw new Error(
          `No product with handle "${handle}" on Shopify. Check the handle in the product URL (a renamed product may redirect from its old handle).`
        )
      }
      shopifyProductId = product.id
      await service.upsertFromManual(product)

      const { result } = await runExclusive(() =>
        syncShopifyProductWorkflow(req.scope).run({ input: { shopify_product_id: product.id } })
      )

      const deletedNote =
        result && (result.variants_deleted || result.variants_skipped)
          ? `; variants deleted ${result.variants_deleted}, skipped (in carts/orders) ${result.variants_skipped}`
          : ""
      await updateLog(req.scope, log?.id, {
        status: "success",
        shopify_product_id: product.id,
        title: product.title,
        message: `Synced to product ${result?.product_id}${deletedNote}`,
        duration_ms: Date.now() - started,
      })
      results.push({
        input,
        handle,
        ok: true,
        title: product.title,
        product_id: result?.product_id,
      })
    } catch (error) {
      const message = formatError(error)
      if (shopifyProductId) await service.markFailed(shopifyProductId, error)
      await updateLog(req.scope, log?.id, {
        status: "failed",
        shopify_product_id: shopifyProductId ?? null,
        message: "Manual sync failed",
        error: message,
        duration_ms: Date.now() - started,
      })
      results.push({ input, handle, ok: false, error: message })
    }
  }

  res.json({ results })
}
