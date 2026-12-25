import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { deleteOffersWorkflow } from "@mercurjs/core/workflows"
import { buildDeletionPlanStep } from "./steps/build-deletion-plan"
import { markDeletedStep } from "./steps/mark-row"

/**
 * Hard delete (admin "Delete with master product"): removes the vendor offers
 * and the master product, then marks the row deleted. The row is only marked
 * after both deletes succeed, so a failure never leaves a stale tracked id.
 */
export const hardDeleteShopifyProductWorkflow = createWorkflow(
  "hard-delete-shopify-product",
  (input: { shopify_product_id: string }) => {
    const plan = buildDeletionPlanStep({ shopify_product_id: input.shopify_product_id })

    const deletedOffers = when(
      "hard-delete-offers",
      { plan },
      ({ plan }) => plan.offer_ids.length > 0
    ).then(() =>
      deleteOffersWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({ ids: plan.offer_ids })),
      })
    )

    const deletedProduct = when(
      "hard-delete-product",
      { plan },
      ({ plan }) => !!plan.product_id
    ).then(() =>
      deleteProductsWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({ ids: [plan.product_id!] })),
      })
    )

    markDeletedStep(
      transform({ plan, deletedOffers, deletedProduct }, ({ plan }) => ({ row_id: plan.row_id }))
    )

    return new WorkflowResponse({ done: true })
  }
)
