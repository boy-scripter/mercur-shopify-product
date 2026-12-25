import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../lib/constants"
import { formatError } from "../../../../../../lib/errors"
import { runExclusive } from "../../../../../../lib/queue"
import { createLog, updateLog } from "../../../../../../lib/sync-log"
import type { ShopifySyncModuleService } from "../../../../../../modules/shopify-sync"
import {
  deleteShopifyProductWorkflow,
  hardDeleteShopifyProductWorkflow,
} from "../../../../../../workflows"

const Body = z.object({
  mode: z.enum(["hard", "soft"]).default("soft"),
})

/**
 * Delete a sync row. `mode: "hard"` also deletes the master product (offers
 * are removed either way); `mode: "soft"` keeps it but unpublishes it. Used
 * by the products table and the product-page widget.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = Body.safeParse(req.body)
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      'Choose a mode: "hard" (delete the master product too) or "soft" (unpublish only)'
    )
  }
  const { mode } = parsed.data

  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const row = await service.retrieveShopifyProductSync(req.params.id)

  if (row.status === "deleted") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This sync row is already deleted")
  }

  const started = Date.now()
  const log = await createLog(req.scope, {
    source: "manual",
    status: "processing",
    url: req.originalUrl,
    shop_domain: service.getOptions().shopDomain,
    handle: row.handle ?? null,
    title: row.title ?? null,
    message:
      mode === "hard"
        ? `Delete (master product too) of "${row.title ?? row.shopify_product_id}"`
        : `Delete (unpublish only) of "${row.title ?? row.shopify_product_id}"`,
    attempts: 1,
  })

  try {
    const workflow = mode === "hard" ? hardDeleteShopifyProductWorkflow : deleteShopifyProductWorkflow
    await runExclusive(() =>
      workflow(req.scope).run({ input: { shopify_product_id: row.shopify_product_id } })
    )

    await updateLog(req.scope, log?.id, {
      status: "success",
      message: mode === "hard" ? "Deleted with master product" : "Deleted (master product kept, unpublished)",
      duration_ms: Date.now() - started,
    })
    res.json({ deleted: true })
  } catch (error) {
    const message = formatError(error)
    await updateLog(req.scope, log?.id, {
      status: "failed",
      message: "Delete failed",
      error: message,
      duration_ms: Date.now() - started,
    })
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
  }
}
