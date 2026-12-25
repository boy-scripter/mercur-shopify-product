import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  SHOPIFY_SYNC_MODULE,
  STEP_MAX_RETRIES,
  VARIANT_METADATA_KEY,
} from "../../lib/constants"
import { queryAll } from "../../lib/query"
import type { ShopifySyncModuleService } from "../../modules/shopify-sync"

export type DeletionPlan = {
  row_id: string
  shopify_product_id: string
  product_id: string | null
  offer_ids: string[]
}

/** Only offers created by the sync (they carry shopify_variant_id) are removed. */
export const buildDeletionPlanStep = createStep(
  { name: "build-shopify-deletion-plan", maxRetries: STEP_MAX_RETRIES },
  async (input: { shopify_product_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const row = await service.findByShopifyId(input.shopify_product_id)
    if (!row) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `No sync row for Shopify product ${input.shopify_product_id}`
      )
    }

    let offerIds: string[] = []
    if (row.product_id) {
      const offers = await queryAll<{ id: string; metadata: Record<string, unknown> | null }>(
        container,
        "offer",
        ["id", "metadata"],
        { product_id: row.product_id }
      )
      offerIds = offers.filter((o) => o.metadata?.[VARIANT_METADATA_KEY]).map((o) => o.id)
    }

    const plan: DeletionPlan = {
      row_id: row.id,
      shopify_product_id: input.shopify_product_id,
      product_id: row.product_id,
      offer_ids: offerIds,
    }
    return new StepResponse(plan)
  }
)
