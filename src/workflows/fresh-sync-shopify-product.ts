import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { deleteOffersWorkflow } from "@mercurjs/core/workflows"
import { buildDeletionPlanStep } from "./steps/build-deletion-plan"
import { resetRowForCreateStep } from "./steps/mark-row"
import { syncShopifyProductWorkflow } from "./sync-shopify-product"

/**
 * Fresh sync: delete the master product and its offers, then recreate it from
 * the stored Shopify payload so every option, value and variant starts clean
 * (no stale option values, no leftover variants). The deletes and the recreate
 * share one workflow, so if the recreate fails everything rolls back.
 */
export const freshSyncShopifyProductWorkflow = createWorkflow(
  "fresh-sync-shopify-product",
  (input: { shopify_product_id: string }) => {
    const plan = buildDeletionPlanStep({ shopify_product_id: input.shopify_product_id })

    // 1. Remove everything the old sync created.
    const deletedOffers = when(
      "fresh-sync-delete-offers",
      { plan },
      ({ plan }) => plan.offer_ids.length > 0
    ).then(() =>
      deleteOffersWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({ ids: plan.offer_ids })),
      })
    )

    const deletedProduct = when(
      "fresh-sync-delete-product",
      { plan },
      ({ plan }) => !!plan.product_id
    ).then(() =>
      deleteProductsWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({ ids: [plan.product_id!] })),
      })
    )

    // 2. Drop the tracked product id (runs after both deletes), then recreate.
    const reset = resetRowForCreateStep(
      transform({ plan, deletedOffers, deletedProduct }, ({ plan }) => ({ row_id: plan.row_id }))
    )

    const synced = syncShopifyProductWorkflow.runAsStep({
      input: transform({ plan, reset }, ({ plan }) => ({
        shopify_product_id: plan.shopify_product_id,
      })),
    })

    return new WorkflowResponse({ product_id: synced.product_id })
  }
)
