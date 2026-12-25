import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { SHOPIFY_SYNC_MODULE, STEP_MAX_RETRIES } from "../../lib/constants"
import type { ShopifySyncModuleService } from "../../modules/shopify-sync"

export const markSyncedStep = createStep(
  { name: "mark-shopify-row-synced", maxRetries: STEP_MAX_RETRIES },
  async (input: { row_id: string; product_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    await service.markSynced(input.row_id, input.product_id)
    return new StepResponse(undefined)
  }
)

export const markDeletedStep = createStep(
  { name: "mark-shopify-row-deleted", maxRetries: STEP_MAX_RETRIES },
  async (input: { row_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    await service.markDeleted(input.row_id)
    return new StepResponse(undefined)
  }
)

/** Fresh sync: the old master product is gone, so untrack it before the recreate. */
export const resetRowForCreateStep = createStep(
  { name: "reset-shopify-row-for-create", maxRetries: STEP_MAX_RETRIES },
  async (input: { row_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    await service.resetForCreate(input.row_id)
    return new StepResponse(undefined)
  }
)
