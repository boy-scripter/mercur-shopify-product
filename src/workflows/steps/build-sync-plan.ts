import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { SHOPIFY_SYNC_MODULE, STEP_MAX_RETRIES } from "../../lib/constants"
import { findExistingProduct } from "../../lib/matching/product-matchers"
import { buildSyncPlan } from "../../lib/product-mapper"
import { ShopifyClient } from "../../lib/shopify/client"
import { withMeasurements } from "../../lib/shopify/measurements"
import type { ShopifyProduct } from "../../lib/types"
import type { ShopifySyncModuleService } from "../../modules/shopify-sync"

/** Loads the stored Shopify payload, finds the master product and decides create vs update. */
export const buildSyncPlanStep = createStep(
  { name: "build-shopify-sync-plan", maxRetries: STEP_MAX_RETRIES },
  async (input: { shopify_product_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)

    const row = await service.findByShopifyId(input.shopify_product_id)
    if (!row) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `No sync row for Shopify product ${input.shopify_product_id}`
      )
    }

    const options = service.getOptions()
    const shopify = await withMeasurements(
      new ShopifyClient(options),
      row.payload as unknown as ShopifyProduct
    )
    const existing = await findExistingProduct({
      container,
      shopify,
      trackedProductId: row.product_id,
    })

    return new StepResponse(
      buildSyncPlan({ rowId: row.id, shopify, existing, options })
    )
  }
)
