import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { updateOffersWorkflow } from "@mercurjs/core/workflows"
import { SYNC_ACTOR } from "../lib/constants"
import { buildPriceUpdatesStep, PriceSyncInput } from "./steps/build-price-updates"

/** Prices only: runs once per Shopify product, so a failure never blocks the whole catalog. */
export const syncShopifyPricesWorkflow = createWorkflow(
  "sync-shopify-prices",
  (input: PriceSyncInput) => {
    const updates = buildPriceUpdatesStep(input)

    when("update-offer-prices", { updates }, ({ updates }) => updates.length > 0).then(() =>
      updateOffersWorkflow.runAsStep({
        input: transform({ updates }, ({ updates }) => ({
          offers: updates,
          updated_by: SYNC_ACTOR,
        })),
      })
    )

    return new WorkflowResponse({ updated: transform({ updates }, ({ updates }) => updates.length) })
  }
)
