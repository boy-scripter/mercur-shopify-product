import { MedusaError } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { SHOPIFY_SYNC_MODULE, STEP_MAX_RETRIES } from "../../lib/constants"
import { loadProduct } from "../../lib/matching/existing-product"
import { matchVariant } from "../../lib/matching/variant-matchers"
import type { VariantMapping } from "../../lib/offer-plan"
import type { ShopifyProduct } from "../../lib/types"
import type { ShopifySyncModuleService } from "../../modules/shopify-sync"

export type { VariantMapping } from "../../lib/offer-plan"

/** After the master product is written: pair every Shopify variant with its Medusa variant. */
export const collectVariantMappingsStep = createStep(
  { name: "collect-shopify-variant-mappings", maxRetries: STEP_MAX_RETRIES },
  async (input: { product_id: string; shopify_product_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const row = await service.findByShopifyId(input.shopify_product_id)
    const product = await loadProduct(container, input.product_id)
    if (!row || !product) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product or sync row disappeared mid-sync")
    }

    const shopify = row.payload as unknown as ShopifyProduct
    const claimed = new Set<string>()
    const mappings: VariantMapping[] = shopify.variants.map((variant) => {
      const match = matchVariant(product.variants, variant, claimed)
      if (!match) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `Shopify variant ${variant.id} has no matching variant on product ${product.id}`
        )
      }
      return {
        variant_id: match.id,
        shopify_variant_id: variant.id,
        sku: variant.sku,
        title: variant.title,
        price: variant.price,
      }
    })
    return new StepResponse(mappings)
  }
)
