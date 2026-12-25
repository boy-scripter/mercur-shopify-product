import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import {
  createWorkflow,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { deleteOffersWorkflow } from "@mercurjs/core/workflows"
import { buildDeletionPlanStep } from "./steps/build-deletion-plan"
import { markDeletedStep } from "./steps/mark-row"

/** products/delete: remove the synced offers, unpublish the master product, mark the row deleted. */
export const deleteShopifyProductWorkflow = createWorkflow(
  "delete-shopify-product",
  (input: { shopify_product_id: string }) => {
    const plan = buildDeletionPlanStep({ shopify_product_id: input.shopify_product_id })

    when("delete-offers", { plan }, ({ plan }) => plan.offer_ids.length > 0).then(() =>
      deleteOffersWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({ ids: plan.offer_ids })),
      })
    )

    when("unpublish-product", { plan }, ({ plan }) => !!plan.product_id).then(() =>
      updateProductsWorkflow.runAsStep({
        input: transform({ plan }, ({ plan }) => ({
          selector: { id: plan.product_id! },
          update: { status: "draft" as const },
        })),
      })
    )

    markDeletedStep(transform({ plan }, ({ plan }) => ({ row_id: plan.row_id })))

    return new WorkflowResponse({ done: true })
  }
)
